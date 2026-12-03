import { useCallback, useEffect, useRef, useState } from 'react';
import { getPreferredMic, listMicrophones, setPreferredMic, startVoiceCapture, toVoiceError, voiceSupport } from './speech';

/**
 * React state around startVoiceCapture(), shared by every mic button.
 *
 *   const voice = useVoiceInput({ onResult: (text, meta) => ... });
 *   voice.toggle('hi-IN', 'customer');  // start, or stop & send if this mic is already live
 *   <VoiceMeter voice={voice} />         // live meter, microphone picker, and errors with Try again
 *
 * state: 'idle' | 'starting' (waiting for the mic / permission) | 'listening' | 'transcribing'
 * error: the last VoiceError (shown by VoiceMeter); onError(err, meta) is optional.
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
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [devices, setDevices] = useState([]);
  const [device, setDeviceInUse] = useState(null); // {label, deviceId} of the live capture
  const [preferredDevice, setPreferredDevice] = useState(() => (typeof window === 'undefined' ? '' : getPreferredMic()));
  const captureRef = useRef(null);
  const lastRequest = useRef(null);
  const restartWith = useRef(null);
  const levelSubscribers = useRef(new Set());
  const callbacks = useRef({ onResult, onError });
  callbacks.current = { onResult, onError };

  const refreshDevices = useCallback(async () => {
    const mics = await listMicrophones();
    setDevices(mics.filter((m) => m.deviceId !== 'communications'));
  }, []);

  useEffect(() => {
    refreshDevices();
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    media?.addEventListener?.('devicechange', refreshDevices);
    return () => {
      media?.removeEventListener?.('devicechange', refreshDevices);
      captureRef.current?.cancel();
    };
  }, [refreshDevices]);

  // Informational messages ("Stopped before any speech was heard") clear themselves.
  useEffect(() => {
    if (error?.severity !== 'info') return undefined;
    const id = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(id);
  }, [error]);

  const start = useCallback((captureLang, id = 'default') => {
    if (captureRef.current) return;
    lastRequest.current = { lang: captureLang, id };
    setActiveId(id);
    setLang(captureLang);
    setInterim('');
    setHeard(false);
    setError(null);
    setNotice(null);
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
      onNotice: (n) => { if (isCurrent()) setNotice(n); },
      onDevice: (d) => {
        if (!isCurrent()) return;
        setDeviceInUse(d);
        setPreferredDevice(getPreferredMic());
        refreshDevices(); // labels become readable once permission is granted
      },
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
        setError(e);
        callbacks.current.onError?.(e, { id, lang: captureLang });
      })
      .finally(() => {
        if (captureRef.current !== capture) return;
        captureRef.current = null;
        setState('idle');
        setActiveId(null);
        setInterim('');
        setHeard(false);
        setStartedAt(0);
        setNotice(null);
        setPreferredDevice(getPreferredMic());
        levelSubscribers.current.forEach((fn) => fn(0));
        const again = restartWith.current;
        restartWith.current = null;
        if (again) setTimeout(() => start(again.lang, again.id), 0);
      });
  }, [refreshDevices]);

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

  /** Listen again with the same language and button as last time. */
  const retry = useCallback(() => {
    const last = lastRequest.current;
    if (last && !captureRef.current) start(last.lang, last.id);
  }, [start]);

  /** Choose the microphone ('' = system default). A live capture restarts on it. */
  const setDevice = useCallback((deviceId) => {
    setPreferredMic(deviceId, { manual: true });
    setPreferredDevice(deviceId);
    setError(null);
    if (captureRef.current && lastRequest.current) {
      restartWith.current = lastRequest.current;
      captureRef.current.cancel();
    }
  }, []);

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
    error,
    notice,
    devices,
    device,
    preferredDevice,
    start,
    stop,
    cancel,
    toggle,
    retry,
    setDevice,
    dismissError: () => setError(null),
    subscribeLevel,
    support: voiceSupport(),
  };
}
