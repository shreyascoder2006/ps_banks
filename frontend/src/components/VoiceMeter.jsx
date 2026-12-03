import { AlertTriangle, Info, Mic, RotateCcw, Square, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { DEVICE_ERROR_CODES, describeDiagnostics } from '../lib/speech';
import { Spinner } from './Badge';

const BARS = 12;

/** Microphone chooser. Hidden until the browser can name more than one microphone. */
function MicPicker({ voice, force = false }) {
  const mics = voice.devices.filter((d) => d.deviceId !== 'default');
  if (mics.length < 2 && !(force && mics.length)) return null;
  const known = mics.some((d) => d.deviceId === voice.preferredDevice);
  return (
    <label className="flex min-w-0 items-center gap-1.5 text-xs text-gray-400">
      <Mic size={12} aria-hidden="true" className="shrink-0" />
      <span className="sr-only">Microphone</span>
      <select
        className="input-field min-h-0 w-auto max-w-[16rem] truncate py-1 text-xs"
        value={known ? voice.preferredDevice : ''}
        onChange={(e) => voice.setDevice(e.target.value)}
        data-voice-device
      >
        <option value="">System default microphone</option>
        {mics.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}
      </select>
    </label>
  );
}

function VoiceError({ voice, className }) {
  const err = voice.error;
  const info = err.severity === 'info';
  const details = describeDiagnostics(err.detail);
  const deviceProblem = DEVICE_ERROR_CODES.has(err.code);
  return (
    <div
      role={info ? 'status' : 'alert'}
      data-voice-error={err.code}
      className={`rounded-md border px-3 py-2.5 ${info ? 'border-surface-edge bg-surface-raised' : 'border-risk-critical/30 bg-risk-critical/[0.06]'} ${className}`}
    >
      <div className="flex items-start gap-2.5">
        {info
          ? <Info size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          : <AlertTriangle size={15} className="mt-0.5 shrink-0 text-risk-critical" aria-hidden="true" />}
        <div className="min-w-0 flex-1">
          <p className="text-sm text-gray-200">{err.message}</p>
          {err.steps?.length > 0 && !info && (
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-xs text-gray-300 marker:text-gray-500" data-voice-steps>
              {err.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
          )}
          {details && !info && <p className="mt-1.5 break-words text-xs text-gray-500" data-voice-details>{details}</p>}
        </div>
        <button type="button" onClick={voice.dismissError} className="text-gray-500 hover:text-white" aria-label="Dismiss voice message">
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      {!info && (
        <div className="mt-2 flex flex-wrap items-center gap-2 pl-[25px]">
          {deviceProblem && <MicPicker voice={voice} force />}
          <button type="button" onClick={voice.retry} className="btn-ghost flex items-center gap-1.5 px-2.5 py-1 text-xs" data-voice-retry>
            <RotateCcw size={12} aria-hidden="true" /> Try again
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Live status for a voice capture from useVoiceInput(): a level meter that moves
 * with the microphone input, a timer, what the recogniser has heard so far,
 * Stop & send / Cancel, and the microphone in use. After a failure it shows the
 * reason, what to check, what the microphone delivered, a microphone chooser and Try again.
 */
export default function VoiceMeter({ voice, showInterim = true, className = '' }) {
  const barRefs = useRef([]);
  const history = useRef(Array(BARS).fill(0));
  const [now, setNow] = useState(Date.now());
  const [phaseStarted, setPhaseStarted] = useState(Date.now());

  // Draw levels straight into the DOM: they change 20 times a second and must not re-render the page.
  useEffect(() => voice.subscribeLevel((level) => {
    history.current = [...history.current.slice(1), level];
    history.current.forEach((v, i) => {
      const el = barRefs.current[i];
      if (el) el.style.transform = `scaleY(${0.12 + 0.88 * v})`;
    });
  }), [voice.subscribeLevel]);

  useEffect(() => {
    setPhaseStarted(Date.now());
  }, [voice.state]);

  useEffect(() => {
    if (!voice.active) return undefined;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [voice.active]);

  if (!voice.active) return voice.error ? <VoiceError voice={voice} className={className} /> : null;

  const listening = voice.state === 'listening';
  const transcribing = voice.state === 'transcribing';
  const inPhase = now - phaseStarted;
  const seconds = voice.startedAt ? Math.max(0, Math.floor((now - voice.startedAt) / 1000)) : 0;
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  let label;
  let hint = null;
  if (voice.state === 'starting') {
    label = 'Starting the microphone…';
    if (inPhase > 1500) hint = 'If the browser asks, allow microphone access.';
  } else if (transcribing) {
    label = 'Transcribing audio…';
    hint = inPhase > 6000
      ? 'Still working. The first transcription can take a minute while the offline speech model loads.'
      : 'Turning the recording into text on the server.';
  } else if (voice.heard) {
    label = 'Hearing you. Pause to send, or tap Stop & send.';
  } else {
    label = 'Listening. Start speaking.';
    if (inPhase > 4000) hint = 'Nothing heard yet. Speak a little louder or closer, or choose another microphone.';
  }
  const muted = listening && voice.notice?.kind === 'muted';
  if (muted) label = 'Microphone muted. Waiting…';
  if (listening && voice.notice) hint = voice.notice.message;

  return (
    <div className={`rounded-md border border-surface-edge bg-surface-raised px-3 py-2.5 ${className}`} data-voice-state={voice.state}>
      <div className="flex items-center gap-3">
        <span className={`size-2.5 shrink-0 rounded-full ${transcribing ? 'bg-accent' : 'bg-risk-critical motion-safe:animate-pulse'}`} aria-hidden="true" />
        <div className="flex h-7 items-center gap-[3px]" aria-hidden="true" data-voice-meter>
          {Array.from({ length: BARS }, (_, i) => (
            <span
              key={i}
              ref={(el) => { barRefs.current[i] = el; }}
              className={`h-7 w-[3px] origin-center rounded-full transition-transform duration-75 ${voice.heard ? 'bg-accent' : 'bg-gray-500'}`}
              style={{ transform: 'scaleY(0.12)' }}
            />
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm text-white" role="status" aria-live="polite">
            {transcribing && <Spinner size={13} />}
            <span className="truncate">{label}</span>
          </div>
          {hint && <div className={`text-xs ${muted ? 'text-risk-high' : voice.notice && listening ? 'text-accent' : 'text-gray-400'}`} data-voice-notice={voice.notice?.kind}>{hint}</div>}
        </div>
        {listening && <span className="font-mono text-xs tabular-nums text-gray-400">{clock}</span>}
        {listening && (
          <button type="button" onClick={voice.stop} className="btn-primary flex items-center gap-1.5 px-3 py-1.5 text-xs" data-voice-stop>
            <Square size={11} fill="currentColor" aria-hidden="true" /> Stop &amp; send
          </button>
        )}
        <button type="button" onClick={voice.cancel} className="btn-ghost p-1.5" aria-label="Cancel voice input" title="Cancel">
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      {listening && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-[22px]">
          <MicPicker voice={voice} />
          {voice.devices.filter((d) => d.deviceId !== 'default').length < 2 && voice.device?.label && (
            <span className="truncate text-xs text-gray-500">Mic: {voice.device.label}</span>
          )}
        </div>
      )}
      {showInterim && voice.interim && (
        <p className="mt-2 border-t border-surface-edge pt-2 text-sm italic text-gray-300" data-voice-interim>{voice.interim}…</p>
      )}
    </div>
  );
}
