/*
 * Voice input and output shared by every voice surface in the app.
 *
 * Why this is more than `new SpeechRecognition()`:
 * the browser recogniser (Chrome/Edge send audio to Google's speech service)
 * fails *silently* in many setups (Brave, Electron/IDE webviews, privacy flags,
 * networks that block Google): it fires audiostart/end with no result and no
 * error, so callers only ever saw an empty string ("Didn't catch that").
 *
 * startVoiceCapture() therefore runs three things on the same microphone:
 *   1. getUserMedia: permission/device problems surface at once with a specific code;
 *   2. an AudioContext level meter: drives the live meter, tells "mic is sending
 *      silence" apart from "nobody spoke", and auto-stops after the speaker pauses;
 *   3. SpeechRecognition (continuous, interim results) AND a MediaRecorder recording.
 * If the recogniser produced words they are used directly. If it came back empty
 * or failed while speech was clearly heard, the recording is transcribed by the
 * server (POST /assistant/transcribe: Groq / Gemini / offline Whisper).
 *
 * The result promise resolves { text, source } with non-empty text, or { cancelled: true }.
 * It never resolves an empty string: every failure rejects with a VoiceError whose
 * `code` says what actually went wrong (see VOICE_MESSAGES).
 */
import { client } from '../api/client';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

// Levels are RMS of float PCM (full scale 1.0). With the browser's auto gain on,
// normal speech sits around 0.03-0.3 and a quiet room around 0.001-0.01.
const SILENT_PEAK_RMS = 0.0025; // the loudest frame stayed below this: the mic is sending silence
const MIN_SPEECH_RMS = 0.012; // floor for the adaptive speech threshold
const MIN_VOICED_MS = 200; // this much speech-level audio counts as "the user spoke"
const END_SILENCE_MS = 1600; // auto-stop after the speaker pauses this long
const NO_SPEECH_MS = 9000; // give up if nothing is said for this long
const MAX_CAPTURE_MS = 45000; // one turn is never longer than this
const FRAME_MS = 50;
const RECORDER_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/wav'];
// Recogniser errors after which it will not work again in this capture.
const FATAL_RECOGNITION_ERRORS = new Set(['network', 'not-allowed', 'service-not-allowed', 'language-not-supported', 'audio-capture', 'bad-grammar']);

export const VOICE_MESSAGES = {
  unsupported: "Voice input isn't supported in this browser. Use Chrome or Edge, or type instead.",
  'insecure-context': 'The microphone only works on https:// or http://localhost pages. Open the app at http://localhost:5173.',
  'not-allowed': 'Microphone access is blocked. Allow it from the icon at the left of the address bar, then try again.',
  'no-microphone': 'No microphone was found. Connect one, or choose an input device in your system sound settings.',
  'audio-capture': "The microphone couldn't be started. Another app (Zoom, Teams, a recorder) may be using it. Close it and try again.",
  'mic-silent': 'Your microphone is sending silence. It is probably muted, or the wrong input device is selected in your system sound settings.',
  'no-speech': 'No speech was heard. Speak after the mic turns red, a little closer to the microphone.',
  'stopped-early': 'Stopped before any speech was heard.',
  'no-words': 'Speech was heard, but no words could be made out. Try again a little more slowly.',
  'stt-unavailable': "Your browser's speech recognition returned nothing, and the server has no speech-to-text engine. Type instead, or see the backend README.",
  'transcribe-failed': "Your browser's speech recognition returned nothing, and the server couldn't transcribe the recording either. Try again, or type instead.",
  aborted: 'Voice input was cancelled.',
  'voice-failed': 'Voice input stopped unexpectedly. Try again, or type instead.',
};

// Problems the user caused on purpose or can shrug off: shown as info, not as errors.
const INFO_CODES = new Set(['stopped-early', 'aborted']);

export class VoiceError extends Error {
  constructor(code, message, detail) {
    super(message || VOICE_MESSAGES[code] || VOICE_MESSAGES['transcribe-failed']);
    this.name = 'VoiceError';
    this.code = code;
    this.severity = INFO_CODES.has(code) ? 'info' : 'error';
    this.detail = detail;
  }
}

// Anything that isn't a VoiceError is a bug or an unexpected browser failure: say so,
// rather than blaming speech recognition or the server.
export const toVoiceError = (err) => {
  if (err instanceof VoiceError) return err;
  const why = String(err?.message || err || 'unknown error');
  return new VoiceError('voice-failed', `Voice input stopped unexpectedly (${why.slice(0, 120)}). Try again, or type instead.`, why);
};

export function voiceSupport() {
  if (typeof window === 'undefined') return { available: false };
  const microphone = !!navigator.mediaDevices?.getUserMedia;
  const recorder = typeof window.MediaRecorder !== 'undefined';
  return {
    secure: window.isSecureContext !== false,
    recognition: !!Recognition,
    microphone,
    recorder,
    // Speech can be captured if the browser recogniser exists, or if we can record for the server.
    available: !!Recognition || (microphone && recorder),
  };
}

function pickRecorderType() {
  const MR = window.MediaRecorder;
  if (!MR?.isTypeSupported) return '';
  return RECORDER_TYPES.find((t) => MR.isTypeSupported(t)) || '';
}

function micErrorCode(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return 'not-allowed';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'no-microphone';
    default:
      return 'audio-capture'; // NotReadableError, AbortError, TrackStartError: device busy or failing
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Final and interim text from a SpeechRecognitionResultList, without repeats. */
function collectResults(results) {
  const finals = [];
  let interim = '';
  for (let i = 0; i < results.length; i += 1) {
    const text = results[i][0]?.transcript || '';
    if (results[i].isFinal) finals.push(text.trim());
    else interim += text;
  }
  // Android Chrome re-sends a growing phrase as several final results
  // ("open", "open a", "open a savings account"): keep only the longest.
  const kept = finals.filter((t, i) => t && !(finals[i + 1] && finals[i + 1].toLowerCase().startsWith(t.toLowerCase())));
  return { final: kept.join(' ').trim(), interim: interim.trim() };
}

/** Send one recorded utterance to the backend fallback. Resolves {text, source, ...}. */
export async function transcribeAudio(blob, lang, { signal } = {}) {
  const type = blob.type || '';
  const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : type.includes('wav') ? 'wav' : 'webm';
  const form = new FormData();
  form.append('file', blob, `speech.${ext}`);
  form.append('lang', lang || 'auto');
  try {
    // invalidate: false - transcribing changes nothing on the server, so keep the GET cache.
    // The long timeout covers the first request, when the offline model may still be loading.
    const res = await client.post('/assistant/transcribe', form, { timeout: 180_000, signal, invalidate: false });
    if (!res.data?.text?.trim()) throw new VoiceError('no-words');
    return res.data;
  } catch (err) {
    if (err instanceof VoiceError) throw err;
    if (err?.name === 'CanceledError') throw new VoiceError('aborted');
    const detail = err?.response?.data?.detail;
    const serverCode = typeof detail === 'object' ? detail?.code : undefined;
    if (serverCode === 'silent-audio') throw new VoiceError('mic-silent', undefined, detail);
    if (serverCode === 'no-speech') throw new VoiceError('no-words', undefined, detail);
    if (serverCode === 'stt-unavailable') throw new VoiceError('stt-unavailable', undefined, detail);
    if (!err?.response) {
      throw new VoiceError('transcribe-failed', "Your browser's speech recognition returned nothing, and the server couldn't be reached to transcribe the recording. Is the backend running?", String(err?.message || err));
    }
    throw new VoiceError('transcribe-failed', undefined, detail || err.message);
  }
}

let activeCapture = null; // only one microphone capture at a time across the whole app

/**
 * Start capturing one spoken turn.
 *
 * Options: lang ('hi-IN'...), onInterim(text), onLevel(0..1), onState('starting'|'listening'|'transcribing'),
 * onHeard() (first time speech is detected), endSilenceMs, noSpeechMs, maxMs.
 * Returns { stop(), cancel(), result: Promise<{text, source, diagnostics} | {cancelled: true}> }.
 * stop() finishes and transcribes what was said so far; cancel() discards it.
 */
export function startVoiceCapture(options = {}) {
  const {
    lang = 'en-IN',
    onInterim = () => {},
    onLevel = () => {},
    onState = () => {},
    onHeard = () => {},
    endSilenceMs = END_SILENCE_MS,
    noSpeechMs = NO_SPEECH_MS,
    maxMs = MAX_CAPTURE_MS,
  } = options;

  activeCapture?.cancel();

  const diag = {
    lang,
    recognition: !!Recognition,
    recorderType: null,
    events: [],
    recognitionError: null,
    peakRms: 0,
    voicedMs: 0,
    levelMonitor: false,
    trackMuted: false,
  };
  const note = (event) => diag.events.length < 60 && diag.events.push(event);

  let resolveResult;
  let rejectResult;
  const result = new Promise((res, rej) => { resolveResult = res; rejectResult = rej; });

  let stream = null;
  let monitor = null;
  let recorder = null;
  let chunks = [];
  let rec = null;
  let recStarts = 0;
  let recEnded = Promise.resolve();
  let recRunning = false;
  let recDeadAt = 0; // when the recogniser stopped for good on its own
  let committedText = ''; // final text from recogniser sessions that already ended
  let sessionFinal = '';
  let sessionInterim = '';
  let lastResultAt = 0;
  let recognizerHeardSpeech = false;
  let heard = false;
  let startedAt = 0;
  let lastVoiceAt = 0;
  let timer = null;
  let stopRequested = null; // 'manual' | 'cancel' | null, set before setup finished
  let finishing = false;
  let abortTranscription = null;

  const markHeard = () => {
    if (heard) return;
    heard = true;
    onHeard();
  };

  const recognizedText = () => [committedText, sessionFinal].filter(Boolean).join(' ').trim() || sessionInterim;

  // --- recogniser ---------------------------------------------------------
  const startRecognizer = () => {
    if (!Recognition || recStarts >= 4) return;
    recStarts += 1;
    rec = new Recognition();
    rec.lang = lang;
    rec.continuous = true; // don't give up after the first short pause or a slow mic start
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    sessionFinal = '';
    sessionInterim = '';
    let endRecognizer;
    recEnded = new Promise((r) => { endRecognizer = r; });
    rec.onaudiostart = () => note('audiostart');
    rec.onsoundstart = () => note('soundstart');
    rec.onspeechstart = () => { note('speechstart'); recognizerHeardSpeech = true; };
    rec.onnomatch = () => note('nomatch');
    rec.onresult = (e) => {
      const { final, interim } = collectResults(e.results);
      sessionFinal = final;
      sessionInterim = interim;
      lastResultAt = Date.now();
      recognizerHeardSpeech = true;
      markHeard();
      onInterim([committedText, final, interim].filter(Boolean).join(' '));
    };
    rec.onerror = (e) => {
      note(`error:${e.error}`);
      if (e.error !== 'no-speech' && e.error !== 'aborted') diag.recognitionError = e.error;
    };
    rec.onend = () => {
      note('end');
      recRunning = false;
      // Keep what this session produced. Unfinalised interim words still count
      // (the last transcript is better than nothing when the session dies mid-phrase).
      committedText = [committedText, sessionFinal || sessionInterim].filter(Boolean).join(' ').trim();
      sessionFinal = '';
      sessionInterim = '';
      endRecognizer();
      if (finishing) return;
      // It ended by itself. Restart it if it can still work; otherwise keep recording
      // (when we can) and let the server transcribe.
      if (!FATAL_RECOGNITION_ERRORS.has(diag.recognitionError) && recStarts < 4) {
        try { startRecognizer(); return; } catch { /* fall through */ }
      }
      recDeadAt = Date.now();
      if (!recorder) finish('recognizer-ended');
    };
    try {
      rec.start();
      recRunning = true;
    } catch (err) {
      note(`start-failed:${err?.name}`);
      diag.recognitionError = diag.recognitionError || 'start-failed';
      recRunning = false;
      recDeadAt = Date.now();
      endRecognizer();
    }
  };

  // --- level meter --------------------------------------------------------
  const startMonitor = () => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx || !stream) return null;
    try {
      const ctx = new Ctx();
      ctx.resume?.().catch(() => {});
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      let floor = null;
      return {
        sample() {
          // A suspended context returns zeros: don't let that pass for a silent mic.
          if (ctx.state !== 'running') return null;
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);
          if (floor === null) floor = Math.min(rms, 0.02);
          const threshold = Math.min(0.08, Math.max(MIN_SPEECH_RMS, floor * 3));
          const speaking = rms > threshold;
          if (!speaking) floor = floor * 0.95 + rms * 0.05;
          return { rms, speaking };
        },
        stop() {
          try { source.disconnect(); } catch { /* already disconnected */ }
          ctx.close().catch(() => {});
        },
      };
    } catch {
      return null;
    }
  };

  const tick = () => {
    const now = Date.now();
    const frame = monitor?.sample();
    if (frame) {
      diag.levelMonitor = true;
      diag.peakRms = Math.max(diag.peakRms, frame.rms);
      onLevel(Math.min(1, Math.sqrt(frame.rms / 0.2)));
      if (frame.speaking) {
        diag.voicedMs += FRAME_MS;
        lastVoiceAt = now;
        if (diag.voicedMs >= MIN_VOICED_MS) markHeard();
      }
    }
    const elapsed = now - startedAt;
    if (elapsed >= maxMs) return finish('max-length');
    if (heard) {
      // The speaker paused: no speech-level audio and no new recogniser words for a while.
      const lastActivity = Math.max(lastVoiceAt, lastResultAt);
      if (lastActivity && now - lastActivity >= endSilenceMs) return finish('auto');
    } else if (elapsed >= noSpeechMs) {
      return finish('no-speech-timeout');
    }
    return undefined;
  };

  // --- teardown -----------------------------------------------------------
  const release = () => {
    clearInterval(timer);
    timer = null;
    monitor?.stop();
    monitor = null;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    if (activeCapture === controller) activeCapture = null;
  };

  const stopRecorder = () => new Promise((resolve) => {
    if (!recorder || recorder.state === 'inactive') return resolve();
    recorder.addEventListener('stop', () => resolve(), { once: true });
    try { recorder.stop(); } catch { resolve(); }
    setTimeout(resolve, 1500); // never hang on a recorder that doesn't fire 'stop'
    return undefined;
  });

  async function finish(reason) {
    if (finishing) return;
    finishing = true;
    note(`finish:${reason}`);
    clearInterval(timer);
    timer = null;
    const cancelled = reason === 'cancel';
    try {
      if (rec && recRunning) {
        try { cancelled ? rec.abort() : rec.stop(); } catch { /* already stopped */ }
        // Chrome delivers the last final result after stop(): wait for it briefly.
        await Promise.race([recEnded, sleep(1500)]);
      }
      await stopRecorder();
      const audio = chunks.length ? new Blob(chunks, { type: recorder?.mimeType || diag.recorderType || 'audio/webm' }) : null;
      chunks = [];
      release();
      if (cancelled) return resolveResult({ cancelled: true, diagnostics: diag });

      const text = recognizedText();
      const spokeAfterRecognizerDied = recDeadAt && lastVoiceAt > recDeadAt + 400;
      if (text && !spokeAfterRecognizerDied) {
        return resolveResult({ text, source: 'browser', diagnostics: diag });
      }

      // Nothing usable from the recogniser. Explain why, or ask the server.
      if (diag.levelMonitor && (diag.peakRms < SILENT_PEAK_RMS || (diag.trackMuted && !heard))) {
        throw new VoiceError('mic-silent', undefined, diag);
      }
      const spoke = heard || recognizerHeardSpeech;
      if (!spoke && diag.levelMonitor) {
        throw new VoiceError(reason === 'manual' ? 'stopped-early' : 'no-speech', undefined, diag);
      }
      if (!audio || audio.size < 1000) {
        if (diag.recognitionError === 'not-allowed' || diag.recognitionError === 'service-not-allowed') throw new VoiceError('not-allowed', undefined, diag);
        if (diag.recognitionError === 'audio-capture') throw new VoiceError('audio-capture', undefined, diag);
        if (!recorder && diag.recognitionError) {
          throw new VoiceError('transcribe-failed', `Your browser's speech service failed (${diag.recognitionError}) and this browser can't record audio for the server fallback. Type instead.`, diag);
        }
        throw new VoiceError(reason === 'manual' ? 'stopped-early' : 'no-speech', undefined, diag);
      }

      onState('transcribing');
      const controllerAbort = new AbortController();
      abortTranscription = () => controllerAbort.abort();
      const server = await transcribeAudio(audio, lang, { signal: controllerAbort.signal });
      return resolveResult({ text: server.text.trim(), source: `server:${server.source}`, server, diagnostics: { ...diag, audioBytes: audio.size } });
    } catch (err) {
      release();
      if (err instanceof VoiceError && err.code === 'aborted') return resolveResult({ cancelled: true, diagnostics: diag });
      return rejectResult(toVoiceError(err));
    }
  }

  const controller = {
    result,
    diagnostics: diag,
    stop() {
      if (!startedAt) { stopRequested = stopRequested || 'manual'; return; }
      finish('manual');
    },
    cancel() {
      abortTranscription?.();
      if (!startedAt) { stopRequested = 'cancel'; return; }
      finish('cancel');
    },
  };
  activeCapture = controller;

  // --- setup --------------------------------------------------------------
  (async () => {
    onState('starting');
    stopSpeaking(); // don't transcribe our own text-to-speech
    const support = voiceSupport();
    if (!support.available) {
      throw new VoiceError(support.secure ? 'unsupported' : 'insecure-context');
    }
    if (support.microphone) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch (err) {
        throw new VoiceError(micErrorCode(err), undefined, `${err?.name}: ${err?.message}`);
      }
      const track = stream.getAudioTracks()[0];
      diag.device = track?.label || null;
      diag.trackMuted = !!track?.muted;
      track?.addEventListener('mute', () => { diag.trackMuted = true; note('track-muted'); });
      track?.addEventListener('ended', () => {
        note('track-ended');
        if (!finishing) {
          finishing = true;
          release();
          try { rec?.abort(); } catch { /* not running */ }
          rejectResult(new VoiceError('audio-capture', 'The microphone was disconnected while recording.', diag));
        }
      });
    } else if (!support.secure) {
      throw new VoiceError('insecure-context');
    }
    if (stopRequested === 'cancel') { release(); resolveResult({ cancelled: true, diagnostics: diag }); return; }

    monitor = startMonitor();
    if (stream && support.recorder) {
      try {
        const type = pickRecorderType();
        recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
        diag.recorderType = recorder.mimeType || type || 'default';
        recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
        recorder.start(250);
      } catch (err) {
        note(`recorder-failed:${err?.name}`);
        recorder = null;
      }
    }
    startRecognizer();
    if (!recorder && !recRunning) {
      throw new VoiceError(diag.recognitionError === 'start-failed' ? 'audio-capture' : 'unsupported', undefined, diag);
    }
    startedAt = Date.now();
    onState('listening');
    timer = setInterval(tick, FRAME_MS);
    if (stopRequested) finish(stopRequested);
  })().catch((err) => {
    finishing = true;
    release();
    try { rec?.abort(); } catch { /* not running */ }
    rejectResult(toVoiceError(err));
  });

  return controller;
}

/**
 * One-shot helper: listen for a single turn and resolve its text.
 * Never resolves an empty string; rejects with a VoiceError (`code`, `message`) instead.
 */
export async function listen(lang = 'en-IN', options = {}) {
  const capture = startVoiceCapture({ ...options, lang });
  options.onController?.(capture);
  const r = await capture.result;
  if (r.cancelled) throw new VoiceError('aborted');
  return r.text;
}

// --- text to speech -------------------------------------------------------

let voicesReady = null;
function loadVoices() {
  if (!('speechSynthesis' in window)) return Promise.resolve([]);
  const now = window.speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  // Chrome fills the list asynchronously on first use.
  voicesReady = voicesReady || new Promise((resolve) => {
    const done = () => resolve(window.speechSynthesis.getVoices());
    window.speechSynthesis.addEventListener?.('voiceschanged', done, { once: true });
    setTimeout(done, 1200);
  });
  return voicesReady;
}

export function canSpeak() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel();
}

/** Split long text so Chrome doesn't cut speech off after ~15 seconds. */
function chunkForSpeech(text, max = 220) {
  const sentences = text.replace(/\s+/g, ' ').match(/[^.!?।]+[.!?।]*\s*/g) || [text];
  const out = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + s).length > max && cur) { out.push(cur.trim()); cur = ''; }
    if (s.length > max) {
      for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max).trim());
    } else {
      cur += s;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

/** Speak text in a language. Resolves when finished (or immediately if TTS is unavailable). */
export async function speak(text, lang = 'en-IN', { rate = 0.95 } = {}) {
  if (!canSpeak() || !text?.trim()) return;
  const clean = text.replace(/\*\*|`|#+\s/g, '');
  window.speechSynthesis.cancel();
  const voices = await loadVoices();
  const base = lang.split('-')[0];
  const voice = voices.find((v) => v.lang === lang) || voices.find((v) => v.lang?.replace('_', '-').startsWith(base));
  const parts = chunkForSpeech(clean);
  await new Promise((resolve) => {
    parts.forEach((part, i) => {
      const u = new SpeechSynthesisUtterance(part);
      u.lang = lang;
      if (voice) u.voice = voice;
      u.rate = rate;
      if (i === parts.length - 1) { u.onend = resolve; u.onerror = resolve; }
      window.speechSynthesis.speak(u);
    });
  });
}

const SCRIPTS = [
  [/[ঀ-৿]/, 'bn-IN'], [/[਀-੿]/, 'pa-IN'], [/[઀-૿]/, 'gu-IN'], [/[஀-௿]/, 'ta-IN'],
  [/[ఀ-౿]/, 'te-IN'], [/[ಀ-೿]/, 'kn-IN'], [/[ഀ-ൿ]/, 'ml-IN'],
];

/** Best TTS language for a piece of text, from its script. */
export function guessLang(text, fallback = 'en-IN') {
  if (!text) return fallback;
  if (/[ऀ-ॿ]/.test(text)) return fallback === 'mr-IN' ? 'mr-IN' : 'hi-IN';
  const hit = SCRIPTS.find(([re]) => re.test(text));
  return hit ? hit[1] : 'en-IN';
}
