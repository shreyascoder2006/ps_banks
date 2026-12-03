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
 *   2. an AudioContext level meter: drives the live meter, auto-stops after the
 *      speaker pauses, and spots a microphone that delivers no audio at all;
 *   3. SpeechRecognition (continuous, interim results) AND a MediaRecorder recording.
 * If the recogniser produced words they are used directly. If it came back empty,
 * the recording is transcribed by the server (POST /assistant/transcribe:
 * Groq / Gemini / offline Whisper).
 *
 * A microphone that delivers pure digital silence (muted, blocked for desktop apps,
 * a virtual/disconnected default device, or held by the browser's own speech
 * service) is recovered from automatically: the recogniser is released; if that
 * doesn't bring sound back the other microphones are tried, then the same microphone
 * is reopened in other capture modes (some laptop microphone arrays only deliver
 * sound with voice processing on, or through the Windows "communications" device).
 * Whatever works is used and remembered. When nothing works, the recording is still
 * sent to the server to confirm the silence, and the error lists what to check.
 * A microphone the operating system reports as muted (Windows recording-device mute,
 * usually set by the laptop's mic-mute key) can't be unmuted from a web page: the user
 * is told how to unmute it, and listening resumes by itself as soon as they do.
 *
 * The result promise resolves { text, source } with non-empty text, or { cancelled: true }.
 * It never resolves an empty string: every failure rejects with a VoiceError whose
 * `code` says what actually went wrong (see VOICE_MESSAGES).
 */
import { client } from '../api/client';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

// Levels are RMS of float PCM (full scale 1.0). Capture is raw (no noise suppression),
// so a working microphone always shows some noise; a dead one delivers exact zeros.
const DEAD_SAMPLE = 1e-5; // a frame whose loudest sample stays below this is digital silence
const DEAD_AFTER_MS = 2500; // input that is digitally silent this long is treated as a dead microphone
const QUIET_PEAK_RMS = 0.01; // loudest frame below this: the microphone level is very low
const MIN_SPEECH_RMS = 0.004; // floor for the adaptive speech threshold
const MIN_VOICED_MS = 200; // this much speech-level audio counts as "the user spoke"
const END_SILENCE_MS = 1600; // auto-stop after the speaker pauses this long
const NO_SPEECH_MS = 9000; // give up if nothing is said for this long
const MAX_CAPTURE_MS = 45000; // one turn is never longer than this
const EARLY_STOP_MS = 2500; // a manual stop this soon with nothing heard is "stopped early"
const PROBE_MS = 800; // how long each alternative microphone is listened to
const MIN_UPLOAD_BYTES = 256; // the server rejects anything smaller as empty
const MUTED_DETECT_MS = 400; // a microphone the system reports muted is handled this soon
const MUTED_WAIT_MS = 45000; // how long to wait for the user to unmute it
const FRAME_MS = 50;
const RECORDER_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/wav'];
// Recogniser errors after which it will not work again in this capture.
const FATAL_RECOGNITION_ERRORS = new Set(['network', 'not-allowed', 'service-not-allowed', 'language-not-supported', 'audio-capture', 'bad-grammar']);

// Per-browser preferences (localStorage; harmless if unavailable).
const PREF_DEVICE = 'aurus.voice.deviceId';
const PREF_DEVICE_MANUAL = 'aurus.voice.deviceManual';
const PREF_RECOGNIZER = 'aurus.voice.recognizer';
const PREF_MODE = 'aurus.voice.mode';
const readPref = (key) => { try { return window.localStorage.getItem(key) || ''; } catch { return ''; } };
const writePref = (key, value) => {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch { /* storage blocked: preference just isn't remembered */ }
};

export const getPreferredMic = () => readPref(PREF_DEVICE);

// Ways of opening the same microphone. 'raw' is the default: browser noise suppression
// can squash a quiet voice and hides whether the microphone works at all, and auto gain
// lifts quiet microphones. The others are only used when 'raw' delivers digital
// silence and they don't (DSP-backed laptop microphone arrays, some drivers).
const CAPTURE_MODES = {
  raw: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  voice: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, // as in a video call
  stereo: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } },
};
const MODE_LABELS = { raw: 'raw audio', voice: 'voice processing', stereo: 'stereo', communications: 'the communications device' };
const preferredMode = () => (CAPTURE_MODES[readPref(PREF_MODE)] ? readPref(PREF_MODE) : 'raw');
/** Remember a microphone ('' = system default). `manual` marks a choice the user made themselves. */
export function setPreferredMic(deviceId, { manual = false } = {}) {
  writePref(PREF_DEVICE, deviceId);
  writePref(PREF_DEVICE_MANUAL, deviceId && manual ? '1' : '');
}

const isEmbeddedBrowser = () => typeof navigator !== 'undefined' && /Electron\//.test(navigator.userAgent);

export const VOICE_MESSAGES = {
  unsupported: "Voice input isn't supported in this browser. Use Chrome or Edge, or type instead.",
  'insecure-context': 'The microphone only works on https:// or http://localhost pages. Open the app at http://localhost:5173.',
  'not-allowed': 'Microphone access is blocked. Allow it from the icon at the left of the address bar, then try again.',
  'no-microphone': 'No microphone was found. Connect one, or choose an input device in your system sound settings.',
  'audio-capture': "The microphone couldn't be started. Another app (Zoom, Teams, a recorder) may be using it. Close it and try again.",
  'mic-silent': 'Your microphone is delivering no sound at all.',
  'mic-quiet': 'Your microphone is picking up very little sound, and no words could be made out. Speak closer to it, or raise its input volume in your system sound settings.',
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
// Problems where choosing another microphone may help.
export const DEVICE_ERROR_CODES = new Set(['mic-silent', 'mic-quiet', 'no-microphone', 'audio-capture', 'no-speech']);

export class VoiceError extends Error {
  /** `steps`: things for the user to check, in order (shown as a list under the message). */
  constructor(code, message, detail, { steps } = {}) {
    super(message || VOICE_MESSAGES[code] || VOICE_MESSAGES['transcribe-failed']);
    this.name = 'VoiceError';
    this.code = code;
    this.severity = INFO_CODES.has(code) ? 'info' : 'error';
    this.detail = detail;
    this.steps = steps || [];
  }
}

// Anything that isn't a VoiceError is a bug or an unexpected browser failure: say so,
// rather than blaming speech recognition or the server.
export const toVoiceError = (err) => {
  if (err instanceof VoiceError) return err;
  const why = String(err?.message || err || 'unknown error');
  return new VoiceError('voice-failed', `Voice input stopped unexpectedly (${why.slice(0, 120)}). Try again, or type instead.`, why);
};

const dbfs = (rms) => (rms > 0 ? `${Math.round(20 * Math.log10(rms))} dBFS` : 'no signal');

/** One line describing what the capture saw, for the error panel and bug reports. */
export function describeDiagnostics(diag) {
  if (!diag || typeof diag !== 'object' || !('events' in diag)) return '';
  const parts = [`Mic: ${diag.device || 'default'}`];
  if (diag.format) parts.push(diag.format);
  if (diag.trackMuted) parts.push('muted by the system');
  if (diag.switchedFrom) parts.push(`switched from ${diag.switchedFrom}`);
  if (diag.mode && diag.mode !== 'raw') parts.push(`mode: ${MODE_LABELS[diag.mode]}`);
  if (diag.levelMonitor) parts.push(`loudest ${dbfs(diag.peakRms)}`);
  if (diag.modesTried?.length) parts.push(`also tried ${diag.modesTried.join(', ')}`);
  parts.push(`speech service: ${diag.recognizerUsed ? (diag.recognitionError || diag.recognizerEvents.join('/') || 'no events') : 'not used'}`);
  if (diag.recognizerConflict) parts.push('it was holding the mic');
  if (diag.serverCheck) parts.push(`server check: ${diag.serverCheck}`);
  if (diag.embedded) parts.push('embedded browser');
  return parts.join(' · ');
}

function micSilentMessage(diag) {
  const name = diag?.device ? `“${diag.device}”` : 'Your microphone';
  const tried = diag?.probed?.length ? ` The other microphones (${diag.probed.join(', ')}) were silent too.` : '';
  if (diag?.embedded) {
    return `${name} is delivering no sound. This page is open in an embedded (Electron/IDE) browser, which often gets no microphone audio: open http://localhost:5173 in Chrome or Edge.${tried}`;
  }
  if (diag?.trackMuted) {
    const also = diag.recognizerUsed ? ' (your browser’s own speech recognition heard nothing either)' : '';
    return `${systemName()} has ${name} muted, so no sound reaches the browser${also}.${tried} A web page can’t unmute it: unmute it like this, then tap Try again:`;
  }
  const alsoBrowser = diag?.recognizerUsed ? ' Your browser’s own speech recognition heard nothing from it either, so' : ' So';
  return `${name} is delivering no sound at all.${tried}${alsoBrowser} the sound is being cut off before it reaches the browser, usually by a mute key or a setting in the system. Check these, then tap Try again:`;
}

const platform = () => {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/Windows/.test(ua)) return 'windows';
  if (/Mac OS X|Macintosh/.test(ua) && !/Mobile/.test(ua)) return 'mac';
  if (/Android|iPhone|iPad/.test(ua)) return 'mobile';
  return 'other';
};

const systemName = () => ({ windows: 'Windows', mac: 'macOS' })[platform()] || 'Your system';

const MUTE_KEY = 'Press the microphone-mute key: on many laptops F4 or Fn+F4 (Lenovo, HP, Dell), marked with a crossed-out microphone and a small light. The light should go off.';
const mmsysStep = (name) => `Or unmute it in Windows: press Win+R, type mmsys.cpl and press Enter › Recording tab › double-click ${name} › Levels tab › click the crossed-out speaker icon beside the slider so it is no longer crossed out, set the level to about 80, then OK.`;

/** Live hint while waiting for a muted microphone to be unmuted. */
function mutedNotice(diag) {
  const name = diag?.device ? `“${diag.device}”` : 'the microphone';
  if (platform() === 'windows') {
    return `Windows has ${name} muted. Press the mic-mute key (often F4 or Fn+F4), or press Win+R › mmsys.cpl › Recording › your microphone › Levels and click the crossed-out speaker icon. Listening continues by itself once it’s unmuted.`;
  }
  return `${systemName()} has ${name} muted. Unmute it (the mic-mute key or switch, or the input device in your sound settings). Listening continues by itself once it’s unmuted.`;
}

/** What to check when a microphone delivers digital silence, most likely cause first. */
function micSilentSteps(diag) {
  const name = diag?.device ? `“${diag.device}”` : 'your microphone';
  const steps = [];
  if (diag?.embedded) steps.push('Open http://localhost:5173 in Chrome or Edge: embedded browsers often get no microphone audio.');
  const os = platform();
  if (diag?.trackMuted) {
    if (os === 'windows') {
      steps.push(MUTE_KEY, mmsysStep(name));
      steps.push('If it mutes itself again, check your laptop’s audio app (for example Lenovo Vantage, Dell Optimizer, HP Audio Control): it can keep the microphone muted.');
    } else if (os === 'mac') {
      steps.push(`System Settings › Sound › Input: select ${name} and raise the input volume above zero.`, 'Check for a mute key or switch on the keyboard, microphone or headset.');
    } else {
      steps.push(`Unmute ${name} in your system sound settings (input device), or with the mute key or switch on the keyboard, microphone or headset.`);
    }
    steps.push('Or plug in a headset or USB microphone and choose it below.');
    return steps;
  }
  if (os === 'windows') {
    steps.push('Microphone-mute key: many laptops have one (often F4 or Fn+F4) with a small light. If the light is on, press it so it goes off.');
    steps.push(mmsysStep(name).replace('Or unmute it in Windows', 'Check it isn’t muted in Windows'));
    steps.push(`Windows Settings › System › Sound › Input: select ${name}, set its volume above 50, and use “Test your microphone”. If that bar doesn’t move either, the microphone is muted or off in Windows or its driver.`);
    steps.push('On the same page, set “Audio enhancements” to Off, then reload this page.');
    steps.push('Laptop audio apps (for example Lenovo Vantage, Dell Optimizer, HP Audio Control, Realtek or Dolby Audio) can mute or switch off the microphone: check their microphone settings.');
    steps.push('Close other apps that may be using the microphone (Teams, Zoom, WhatsApp, Discord) and end any calls.');
    steps.push('Windows Settings › Privacy & security › Microphone: “Microphone access”, “Let apps access your microphone” and “Let desktop apps access your microphone” should all be On.');
  } else if (os === 'mac') {
    steps.push('System Settings › Privacy & Security › Microphone: allow your browser, then restart the browser.');
    steps.push(`System Settings › Sound › Input: select ${name}; the input level should move when you speak.`);
    steps.push('Close other apps that may be using the microphone (Teams, Zoom, FaceTime) and end any calls.');
  } else if (os === 'mobile') {
    steps.push('Allow microphone access for the browser in the phone’s settings, and end any call that is using the microphone.');
  } else {
    steps.push(`Your system sound settings: select ${name} as the input, unmute it and raise its volume; the input level should move when you speak.`);
    steps.push('Close other apps that may be using the microphone and end any calls.');
  }
  steps.push('If you have a headset or USB microphone, plug it in and choose it below.');
  return steps;
}

const micSilentError = (diag) => new VoiceError('mic-silent', micSilentMessage(diag), diag, { steps: micSilentSteps(diag) });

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

/** Audio inputs. Labels are only filled in once microphone permission has been granted. */
export async function listMicrophones() {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return [];
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all
      .filter((d) => d.kind === 'audioinput' && d.deviceId)
      .map((d, i) => ({ deviceId: d.deviceId, groupId: d.groupId, label: d.label || `Microphone ${i + 1}` }));
  } catch {
    return [];
  }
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

const audioConstraints = (deviceId, mode) => ({
  ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
  ...CAPTURE_MODES[mode],
});

async function openMicrophone(deviceId, mode) {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(deviceId, mode) });
  } catch (err) {
    if (deviceId && (err?.name === 'OverconstrainedError' || err?.name === 'NotFoundError')) {
      setPreferredMic(''); // the remembered microphone is gone: fall back to the system default
      return navigator.mediaDevices.getUserMedia({ audio: audioConstraints('', mode) });
    }
    throw err;
  }
}

/** Level meter on a stream. sample() returns {rms, peak, speaking}, or null while audio isn't running. */
function createLevelMonitor(stream) {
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
        // A suspended context returns zeros: never let that pass for a dead microphone.
        if (ctx.state !== 'running') return null;
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        let peak = 0;
        for (let i = 0; i < buf.length; i += 1) {
          const v = buf[i];
          sum += v * v;
          if (v > peak) peak = v;
          else if (-v > peak) peak = -v;
        }
        const rms = Math.sqrt(sum / buf.length);
        if (floor === null) floor = Math.min(rms, 0.02);
        const threshold = Math.min(0.08, Math.max(MIN_SPEECH_RMS, floor * 3));
        const speaking = rms > threshold;
        if (!speaking) floor = floor * 0.95 + rms * 0.05;
        return { rms, peak, speaking };
      },
      stop() {
        try { source.disconnect(); } catch { /* already disconnected */ }
        ctx.close().catch(() => {});
      },
    };
  } catch {
    return null;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Open a microphone and listen briefly. Resolves the open stream if it delivers any sound, else null. */
async function probeMicrophone(deviceId, mode = 'raw') {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(deviceId, mode) });
  } catch {
    return null;
  }
  const monitor = createLevelMonitor(stream);
  let alive = false;
  const end = Date.now() + PROBE_MS;
  while (!alive && Date.now() < end) {
    // eslint-disable-next-line no-await-in-loop
    await sleep(FRAME_MS);
    const frame = monitor?.sample();
    if (frame && frame.peak > DEAD_SAMPLE) alive = true;
  }
  monitor?.stop();
  if (alive) return stream;
  stream.getTracks().forEach((t) => t.stop());
  return null;
}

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
    if (serverCode === 'silent-audio') throw new VoiceError('mic-silent', undefined, detail, { steps: micSilentSteps(null) });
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
 * onHeard() (first time speech is detected), onDevice({label, deviceId}) (microphone in use),
 * onNotice({kind, message}) (recovery progress), endSilenceMs, noSpeechMs, maxMs.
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
    onDevice = () => {},
    onNotice = () => {},
    endSilenceMs = END_SILENCE_MS,
    noSpeechMs = NO_SPEECH_MS,
    maxMs = MAX_CAPTURE_MS,
  } = options;

  activeCapture?.cancel();

  const diag = {
    lang,
    embedded: isEmbeddedBrowser(),
    recognizerUsed: false,
    recognizerEvents: [],
    recognitionError: null,
    recognizerConflict: false,
    recorderType: null,
    device: null,
    deviceId: null,
    format: null,
    mode: null,
    trackMuted: false,
    switchedFrom: null,
    probed: [],
    modesTried: [],
    serverCheck: null,
    peakRms: 0,
    voicedMs: 0,
    levelMonitor: false,
    events: [],
  };
  const note = (event) => diag.events.length < 80 && diag.events.push(event);

  let resolveResult;
  let rejectResult;
  const result = new Promise((res, rej) => { resolveResult = res; rejectResult = rej; });

  let support = null;
  let stream = null;
  let monitor = null;
  let recorder = null;
  let chunks = [];
  let streamStartedAt = 0;
  let lastAliveAt = 0; // last frame with any sound at all on the current microphone
  let recovery = 'none'; // 'none' | 'running' | 'muted' (waiting for the user to unmute) | 'done'
  let mutedSince = 0;
  let rec = null;
  let recStarts = 0;
  let recEnded = Promise.resolve();
  let recRunning = false;
  let recSuspended = false; // we stopped the recogniser on purpose (dead or busy microphone)
  let recDeadAt = 0; // when the recogniser stopped for good
  let recHeardSound = false;
  let committedText = ''; // final text from recogniser sessions that already ended
  let sessionFinal = '';
  let sessionInterim = '';
  let lastResultAt = 0;
  let heard = false;
  let startedAt = 0;
  let listenFrom = 0; // start of the current listening window (reset after a recovery)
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
    if (!Recognition || recStarts >= 4 || recSuspended) return;
    recStarts += 1;
    diag.recognizerUsed = true;
    rec = new Recognition();
    rec.lang = lang;
    rec.continuous = true; // don't give up after the first short pause or a slow mic start
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    sessionFinal = '';
    sessionInterim = '';
    let endRecognizer;
    recEnded = new Promise((r) => { endRecognizer = r; });
    const event = (name) => {
      note(name);
      if (diag.recognizerEvents.length < 12) diag.recognizerEvents.push(name);
    };
    rec.onaudiostart = () => event('audiostart');
    rec.onsoundstart = () => { event('soundstart'); recHeardSound = true; };
    rec.onspeechstart = () => { event('speechstart'); recHeardSound = true; };
    rec.onnomatch = () => event('nomatch');
    rec.onresult = (e) => {
      const { final, interim } = collectResults(e.results);
      sessionFinal = final;
      sessionInterim = interim;
      lastResultAt = Date.now();
      recHeardSound = true;
      markHeard();
      onInterim([committedText, final, interim].filter(Boolean).join(' '));
    };
    rec.onerror = (e) => {
      event(`error:${e.error}`);
      if (e.error !== 'no-speech' && e.error !== 'aborted') diag.recognitionError = e.error;
    };
    rec.onend = () => {
      event('end');
      recRunning = false;
      // Keep what this session produced. Unfinalised interim words still count
      // (the last transcript is better than nothing when the session dies mid-phrase).
      committedText = [committedText, sessionFinal || sessionInterim].filter(Boolean).join(' ').trim();
      sessionFinal = '';
      sessionInterim = '';
      endRecognizer();
      if (finishing || recSuspended) return;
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
      event(`start-failed:${err?.name}`);
      diag.recognitionError = diag.recognitionError || 'start-failed';
      recRunning = false;
      recDeadAt = Date.now();
      endRecognizer();
    }
  };

  const suspendRecognizer = () => {
    if (recSuspended) return;
    recSuspended = true;
    recDeadAt = Date.now();
    if (rec && recRunning) {
      try { rec.abort(); } catch { /* not running */ }
    }
  };

  // --- microphone stream, meter and recorder --------------------------------
  const onTrackEnded = () => {
    note('track-ended');
    if (finishing) return;
    finishing = true;
    release();
    try { rec?.abort(); } catch { /* not running */ }
    rejectResult(new VoiceError('audio-capture', 'The microphone was disconnected while recording.', diag));
  };

  /** (Re)start recording the current stream from now on, discarding anything recorded before. */
  const startRecorder = () => {
    if (recorder && recorder.state !== 'inactive') {
      recorder.ondataavailable = null;
      try { recorder.stop(); } catch { /* already stopped */ }
    }
    recorder = null;
    chunks = [];
    if (!support.recorder || !stream) return;
    const current = stream;
    try {
      const type = pickRecorderType();
      const r = new MediaRecorder(current, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
      diag.recorderType = r.mimeType || type || 'default';
      r.ondataavailable = (e) => { if (e.data?.size && stream === current && recorder === r) chunks.push(e.data); };
      r.start(250);
      recorder = r;
    } catch (err) {
      note(`recorder-failed:${err?.name}`);
    }
  };

  const onTrackMute = (e) => { diag.trackMuted = e.type === 'mute'; note(e.type); };

  const attachStream = (next, mode) => {
    if (stream && stream !== next) {
      stream.getAudioTracks().forEach((t) => {
        t.removeEventListener('ended', onTrackEnded);
        t.removeEventListener('mute', onTrackMute);
        t.removeEventListener('unmute', onTrackMute);
      });
      stream.getTracks().forEach((t) => t.stop());
    }
    monitor?.stop();
    if (recorder && recorder.state !== 'inactive') {
      recorder.ondataavailable = null; // audio from the previous microphone is discarded
      try { recorder.stop(); } catch { /* already stopped */ }
    }
    stream = next;
    chunks = [];
    const track = next.getAudioTracks()[0];
    const settings = track?.getSettings?.() || {};
    diag.device = track?.label || null;
    diag.deviceId = settings.deviceId || null;
    diag.groupId = settings.groupId || null;
    diag.mode = mode;
    diag.trackMuted = !!track?.muted;
    diag.format = [settings.channelCount && `${settings.channelCount} ch`, settings.sampleRate && `${settings.sampleRate / 1000} kHz`].filter(Boolean).join(' ') || null;
    track?.addEventListener('ended', onTrackEnded);
    track?.addEventListener('mute', onTrackMute);
    track?.addEventListener('unmute', onTrackMute);
    onDevice({ label: diag.device, deviceId: diag.deviceId });

    monitor = createLevelMonitor(next);
    startRecorder();
    streamStartedAt = Date.now();
    lastAliveAt = 0;
    lastVoiceAt = 0;
    diag.voicedMs = 0;
  };

  /** Switch to another microphone that delivers sound (not when the user picked this one). */
  async function tryOtherMicrophones() {
    if (readPref(PREF_DEVICE_MANUAL)) return false;
    const others = (await listMicrophones()).filter((m) => m.deviceId !== 'default' && m.deviceId !== 'communications'
      && m.deviceId !== diag.deviceId && !(diag.groupId && m.groupId === diag.groupId));
    for (const mic of others) {
      if (finishing) return false;
      diag.probed.push(mic.label);
      // eslint-disable-next-line no-await-in-loop
      const live = await probeMicrophone(mic.deviceId);
      if (finishing) { live?.getTracks().forEach((t) => t.stop()); return false; }
      if (live) {
        diag.probed.pop();
        diag.switchedFrom = diag.device || 'default microphone';
        suspendRecognizer(); // it can only listen to the silent default microphone
        setPreferredMic(mic.deviceId); // before attachStream, which reports the device to the UI
        attachStream(live, 'raw');
        writePref(PREF_MODE, '');
        recovery = 'done';
        listenFrom = Date.now();
        onNotice({ kind: 'switched', message: `“${diag.switchedFrom}” was silent, so switched to “${mic.label}”. Please say that again.` });
        return true;
      }
    }
    return false;
  }

  /** The muted microphone has been unmuted: start this turn afresh. */
  const resumeAfterUnmute = () => {
    note('unmuted');
    recovery = 'done';
    startRecorder(); // drop the silence recorded while it was muted
    listenFrom = Date.now();
    lastVoiceAt = 0;
    diag.voicedMs = 0;
    if (recSuspended && Recognition && readPref(PREF_RECOGNIZER) !== 'off') {
      recSuspended = false;
      recDeadAt = 0;
      recStarts = 0;
      startRecognizer();
    }
    onNotice({ kind: 'unmuted', message: 'Microphone unmuted. Go ahead and speak.' });
  };

  // The microphone has delivered nothing but digital zeros. Recover if we can.
  async function recoverDeadMicrophone() {
    recovery = 'running';
    note('dead-input');

    // Muted by the operating system (Windows recording-device mute, usually the laptop's
    // mic-mute key). Every capture mode of this microphone is muted too, and a web page
    // can't unmute it: say how to, and carry on listening the moment it's unmuted.
    if (diag.trackMuted) {
      note('system-muted');
      onNotice({ kind: 'muted', message: mutedNotice(diag) });
      if (await tryOtherMicrophones()) return; // a headset or USB microphone may not be muted
      if (finishing) return;
      suspendRecognizer(); // restarted fresh once the microphone is unmuted
      recovery = 'muted';
      mutedSince = Date.now();
      return;
    }

    onNotice({ kind: 'checking', message: `No sound is coming from ${diag.device ? `“${diag.device}”` : 'the microphone'}. Checking…` });

    // 1. On some systems the browser's speech service and the recording can't share the
    //    default microphone. Release the recogniser and see whether sound comes back.
    const onDefaultDevice = !getPreferredMic() || diag.deviceId === 'default';
    if (rec && recRunning && onDefaultDevice) {
      const releasedAt = Date.now();
      suspendRecognizer();
      await sleep(900);
      if (finishing) return;
      if (lastAliveAt > releasedAt) {
        diag.recognizerConflict = true;
        writePref(PREF_RECOGNIZER, 'off'); // record-and-transcribe from now on in this browser
        startRecorder(); // the user is asked to repeat: don't send the cut-off start
        recovery = 'done';
        listenFrom = Date.now();
        onNotice({ kind: 'recovered', message: 'The browser’s speech service was holding the microphone. Fixed: please say that again.' });
        return;
      }
    }

    // 2. Try the other microphones (not when the user picked this one themselves).
    if (await tryOtherMicrophones()) return;
    if (finishing) return;

    // 3. The same microphone, opened differently. Some laptop microphone arrays (DSP-backed
    //    ones such as Intel Smart Sound) deliver silence in one mode and sound in another,
    //    or only through the Windows "communications" device.
    const sameMic = diag.deviceId || getPreferredMic();
    const variants = Object.keys(CAPTURE_MODES).filter((m) => m !== diag.mode).map((mode) => ({ deviceId: sameMic, mode, label: MODE_LABELS[mode] }));
    if (diag.deviceId !== 'communications' && (await listMicrophones()).some((m) => m.deviceId === 'communications')) {
      variants.push({ deviceId: 'communications', mode: diag.mode, label: MODE_LABELS.communications });
    }
    for (const v of variants) {
      if (finishing) return;
      diag.modesTried.push(v.label);
      // eslint-disable-next-line no-await-in-loop
      const live = await probeMicrophone(v.deviceId, v.mode);
      if (finishing) { live?.getTracks().forEach((t) => t.stop()); return; }
      if (live) {
        diag.modesTried.pop();
        const silentIn = MODE_LABELS[diag.mode];
        suspendRecognizer(); // it listens the normal way, which is silent
        if (v.deviceId !== sameMic) setPreferredMic(v.deviceId, { manual: !!readPref(PREF_DEVICE_MANUAL) });
        writePref(PREF_MODE, v.mode === 'raw' ? '' : v.mode);
        attachStream(live, v.mode);
        recovery = 'done';
        listenFrom = Date.now();
        onNotice({ kind: 'reopened', message: `The microphone was silent with ${silentIn} but works with ${v.label}. Switched (and remembered): please say that again.` });
        return;
      }
    }

    // 4. Nothing delivers sound: say so now rather than after the no-speech timeout.
    recovery = 'done';
    finish('dead-input');
  }

  const tick = () => {
    const now = Date.now();
    const frame = monitor?.sample();
    if (frame) {
      diag.levelMonitor = true;
      if (frame.peak > DEAD_SAMPLE) lastAliveAt = now;
      diag.peakRms = Math.max(diag.peakRms, frame.rms);
      onLevel(Math.min(1, Math.sqrt(frame.rms / 0.2)));
      if (frame.speaking) {
        diag.voicedMs += FRAME_MS;
        lastVoiceAt = now;
        if (diag.voicedMs >= MIN_VOICED_MS) markHeard();
      }
      // Digital silence since this microphone opened, and the speech service hasn't heard anything
      // either. A microphone the system reports as muted is handled at once.
      const deadAfter = diag.trackMuted ? MUTED_DETECT_MS : DEAD_AFTER_MS;
      if (!lastAliveAt && recovery === 'none' && !recHeardSound && now - streamStartedAt >= deadAfter) {
        recoverDeadMicrophone().catch((err) => { note(`recovery-failed:${err?.message}`); recovery = 'done'; finish('dead-input'); });
      }
    }
    if (recovery === 'muted') {
      // Unmuted: the system says so, or sound simply starts arriving.
      if (!diag.trackMuted || lastAliveAt > mutedSince) resumeAfterUnmute();
      else if (now - mutedSince >= MUTED_WAIT_MS) return finish('still-muted');
      return undefined;
    }
    if (now - listenFrom >= maxMs) return finish('max-length');
    if (recovery === 'running') return undefined; // don't time out while switching microphones
    if (heard) {
      // The speaker paused: no speech-level audio and no new recogniser words for a while.
      const lastActivity = Math.max(lastVoiceAt, lastResultAt);
      if (lastActivity && now - lastActivity >= endSilenceMs) return finish('auto');
    } else if (now - listenFrom >= noSpeechMs) {
      return finish('no-speech-timeout');
    }
    return undefined;
  };

  // --- teardown -----------------------------------------------------------
  function release() {
    clearInterval(timer);
    timer = null;
    monitor?.stop();
    monitor = null;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    if (activeCapture === controller) activeCapture = null;
  }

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

      const sendToServer = () => {
        onState('transcribing');
        const controllerAbort = new AbortController();
        abortTranscription = () => controllerAbort.abort();
        return transcribeAudio(audio, lang, { signal: controllerAbort.signal });
      };
      const serverResult = (server) => resolveResult({ text: server.text.trim(), source: `server:${server.source}`, server, diagnostics: { ...diag, audioBytes: audio.size } });

      // Nothing usable from the recogniser. Explain why, or ask the server.
      if (diag.levelMonitor && !lastAliveAt && !recHeardSound) {
        // The level meter saw only digital silence. Have the server check the recording
        // itself before blaming the microphone: it also catches a meter that is wrong.
        if (!audio || audio.size < MIN_UPLOAD_BYTES) throw micSilentError(diag);
        let server;
        try {
          server = await sendToServer();
        } catch (err) {
          if (err instanceof VoiceError && err.code === 'aborted') throw err;
          if (err instanceof VoiceError && err.code === 'no-words') {
            diag.serverCheck = 'the recording has sound but no speech';
            throw new VoiceError('no-speech', undefined, diag);
          }
          diag.serverCheck = err instanceof VoiceError && err.code === 'mic-silent' ? 'recording is silent' : `not confirmed (${err?.code || 'error'})`;
          throw micSilentError(diag);
        }
        diag.serverCheck = 'recording has speech';
        return serverResult(server);
      }
      const spoke = heard || recHeardSound;
      if (!spoke && diag.levelMonitor && reason === 'manual' && Date.now() - listenFrom < EARLY_STOP_MS) {
        throw new VoiceError('stopped-early', undefined, diag);
      }
      if (!audio || audio.size < 1000) {
        if (diag.recognitionError === 'not-allowed' || diag.recognitionError === 'service-not-allowed') throw new VoiceError('not-allowed', undefined, diag);
        if (diag.recognitionError === 'audio-capture') throw new VoiceError('audio-capture', undefined, diag);
        if (!recorder && diag.recognitionError) {
          throw new VoiceError('transcribe-failed', `Your browser's speech service failed (${diag.recognitionError}) and this browser can't record audio for the server fallback. Type instead.`, diag);
        }
        throw new VoiceError(reason === 'manual' ? 'stopped-early' : 'no-speech', undefined, diag);
      }

      // The recording has sound in it (perhaps quiet): let the server decide whether it holds words.
      try {
        return serverResult(await sendToServer());
      } catch (err) {
        if (err instanceof VoiceError && err.code === 'no-words') {
          if (diag.levelMonitor && diag.peakRms < QUIET_PEAK_RMS) throw new VoiceError('mic-quiet', undefined, diag);
          if (!spoke) throw new VoiceError('no-speech', undefined, diag);
          throw new VoiceError('no-words', undefined, diag);
        }
        if (err instanceof VoiceError && err.code === 'mic-silent') throw micSilentError(diag);
        throw err;
      }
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
    support = voiceSupport();
    if (!support.available) {
      throw new VoiceError(support.secure ? 'unsupported' : 'insecure-context');
    }
    let opened = null;
    const mode = preferredMode();
    if (support.microphone) {
      try {
        opened = await openMicrophone(getPreferredMic(), mode);
      } catch (err) {
        throw new VoiceError(micErrorCode(err), undefined, `${err?.name}: ${err?.message}`);
      }
    } else if (!support.secure) {
      throw new VoiceError('insecure-context');
    }
    if (stopRequested === 'cancel') {
      opened?.getTracks().forEach((t) => t.stop());
      resolveResult({ cancelled: true, diagnostics: diag });
      return;
    }
    if (opened) attachStream(opened, mode);
    // A browser where the speech service and the recording fought over the microphone
    // before records only, and the server transcribes.
    if (!(stream && readPref(PREF_RECOGNIZER) === 'off')) startRecognizer();
    if (!recorder && !recRunning) {
      throw new VoiceError(diag.recognitionError === 'start-failed' ? 'audio-capture' : 'unsupported', undefined, diag);
    }
    startedAt = Date.now();
    listenFrom = startedAt;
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

// Languages that browsers rarely have a voice for, and the voice that reads the same
// script best (Chrome and Windows ship Hindi voices but no Marathi one).
const VOICE_FALLBACK = { mr: 'hi', ne: 'hi', kok: 'hi', mai: 'hi', sa: 'hi' };

/** The installed voice for a language, or the closest one that can read its script. */
export function pickVoice(voices, lang) {
  const forLang = (code) => {
    const base = code.split('-')[0];
    return voices.find((v) => v.lang === code) || voices.find((v) => v.lang?.replace('_', '-').startsWith(base));
  };
  const alt = VOICE_FALLBACK[lang.split('-')[0]];
  return forLang(lang) || (alt ? forLang(`${alt}-IN`) : undefined);
}

/** Speak text in a language. Resolves when finished (or immediately if TTS is unavailable). */
export async function speak(text, lang = 'en-IN', { rate = 0.95 } = {}) {
  if (!canSpeak() || !text?.trim()) return;
  const clean = text.replace(/\*\*|`|#+\s/g, '');
  window.speechSynthesis.cancel();
  const voices = await loadVoices();
  const voice = pickVoice(voices, lang);
  const parts = chunkForSpeech(clean);
  await new Promise((resolve) => {
    parts.forEach((part, i) => {
      const u = new SpeechSynthesisUtterance(part);
      u.lang = voice?.lang || lang;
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
