import { Square, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Spinner } from './Badge';

const BARS = 12;

/**
 * Live status for a voice capture from useVoiceInput(): a level meter that moves
 * with the microphone input, a timer, what the recogniser has heard so far, and
 * Stop & send / Cancel. Renders nothing while idle.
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

  if (!voice.active) return null;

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
      : "Your browser's recogniser returned nothing, so the recording is being transcribed on the server.";
  } else if (voice.heard) {
    label = 'Hearing you. Pause to send, or tap Stop & send.';
  } else {
    label = 'Listening. Start speaking.';
    if (inPhase > 4000) hint = 'Nothing heard yet. If the meter stays flat, your microphone may be muted.';
  }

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
          {hint && <div className="text-xs text-gray-400">{hint}</div>}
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
      {showInterim && voice.interim && (
        <p className="mt-2 border-t border-surface-edge pt-2 text-sm italic text-gray-300" data-voice-interim>{voice.interim}…</p>
      )}
    </div>
  );
}
