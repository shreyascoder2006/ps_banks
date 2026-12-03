import { useCallback, useEffect, useRef, useState } from 'react';
import { startVoiceCapture, toVoiceError, voiceSupport } from './speech';

/**
 * React state around startVoiceCapture(), shared by every mic button.
 *
 *   const voice = useVoiceInput({
 *     onResult: (text, meta) => ...,   // non-empty transcript; meta.source is 'browser' or 'server:<engine>'
 *     onError: (voiceError, meta) => toast(voiceError.message, voiceError.severity),
 *   });
 *   voice.toggle('hi-IN', 'customer');  // start, or stop & send if this mic is already live
 *   <VoiceMeter voice={voice} />
 *
 * state: 'idle' | 'starting' (waiting for the mic / permission) | 'listening' | 'transcribing'
 * The audio level is not React state (it changes 20 times a second); components that
 * draw it subscribe with voice.subscribeLevel(fn).
 */
export function useVoiceInput({ onResult, onError } = {}) {
  const [state, setState] = useState('idle');
  const [activeId, setActiveId] = useState(null);
  const [lang, setLang] = useState(null);
  const [interim, setInterim] = useState('');
  const [heard, setHeard] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const captureRef = useRef(null);
  const levelSubscribers = useRef(new Set());
  const callbacks = useRef({ onResult, onError });
  callbacks.current = { onResult, onError };

  useEffect(() => () => captureRef.current?.cancel(), []);

  const reset = () => {
    setState('idle');
    setActiveId(null);
    setInterim('');
    setHeard(false);
    setStartedAt(0);
    levelSubscribers.current.forEach((fn) => fn(0));
  };

  const start = useCallback((captureLang, id = 'default') => {
    if (captureRef.current) return;
    setActiveId(id);
    setLang(captureLang);
    setInterim('');
    setHeard(false);
    setState('starting');
    // startVoiceCapture() reports its first state synchronously, before it returns,
    // so `capture` must already exist (null) when the callbacks run.
    let capture = null;
    const isCurrent = () => capture === null || captureRef.current === capture;
    capture = startVoiceCapture({
      lang: captureLang,
      onInterim: (text) => { if (isCurrent()) setInterim(text); },
      onHeard: () => { if (isCurrent()) setHeard(true); },
      onLevel: (level) => levelSubscribers.current.forEach((fn) => fn(level)),
      onState: (next) => {
        if (!isCurrent()) return;
        setState(next);
        if (next === 'listening') setStartedAt(Date.now());
      },
    });
    captureRef.current = capture;
    capture.result
      .then((r) => {
        if (!r.cancelled && r.text) callbacks.current.onResult?.(r.text, { id, lang: captureLang, source: r.source, diagnostics: r.diagnostics });
      })
      .catch((err) => {
        const e = toVoiceError(err);
        if (import.meta.env.DEV) console.info('[voice]', e.code, e.detail ?? '');
        callbacks.current.onError?.(e, { id, lang: captureLang });
      })
      .finally(() => {
        if (captureRef.current === capture) {
          captureRef.current = null;
          reset();
        }
      });
  }, []);

  const stop = useCallback(() => captureRef.current?.stop(), []);
  const cancel = useCallback(() => captureRef.current?.cancel(), []);

  /** Start listening on `id`, or stop & send if that mic is the live one. */
  const toggle = useCallback((captureLang, id = 'default') => {
    if (captureRef.current) {
      if (activeId === id) captureRef.current.stop();
      return;
    }
    start(captureLang, id);
  }, [activeId, start]);

  const subscribeLevel = useCallback((fn) => {
    levelSubscribers.current.add(fn);
    return () => levelSubscribers.current.delete(fn);
  }, []);

  return {
    state,
    active: state !== 'idle',
    activeId,
    lang,
    interim,
    heard,
    startedAt,
    start,
    stop,
    cancel,
    toggle,
    subscribeLevel,
    support: voiceSupport(),
  };
}
