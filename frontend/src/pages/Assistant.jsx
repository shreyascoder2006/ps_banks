import { Mic, MicOff, Send, Sparkles, User, Volume2, VolumeX } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { client } from '../api/client';
import { SourceTag, Spinner } from '../components/Badge';
import Card from '../components/Card';
import PageHeader from '../components/PageHeader';
import { useToast } from '../components/Toast';
import VoiceMeter from '../components/VoiceMeter';
import { canSpeak, guessLang, speak, stopSpeaking } from '../lib/speech';
import { useVoiceInput } from '../lib/useVoiceInput';

const SUGGESTIONS = [
  'What is the RBI zero-liability rule?',
  'Which customers are at critical churn risk?',
  'How does RFM segmentation work here?',
];

const VOICE_LANGS = [
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'Hindi' },
];

export default function Assistant() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [voiceLang, setVoiceLang] = useState('en-IN');
  const [voiceReply, setVoiceReply] = useState(true);
  const scrollRef = useRef(null);
  const toast = useToast();
  const voice = useVoiceInput({
    onResult: (text) => send(text, { spoken: true }),
    onError: (err) => toast(err.message, err.severity),
  });

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  // Spoken questions get spoken answers (when "Voice reply" is on).
  const send = async (text, { spoken = false } = {}) => {
    const q = (text ?? input).trim();
    if (!q) return;
    const userMsg = { role: 'user', content: q };
    const history = [...messages, userMsg];
    setMessages(history);
    setInput('');
    setBusy(true);
    setFailed(false);
    try {
      const res = await client.post('/assistant/query', { query: q, history: messages });
      setMessages([...history, { role: 'assistant', content: res.data.answer, meta: res.data }]);
      if (spoken && voiceReply) speak(res.data.answer, guessLang(res.data.answer, voiceLang));
    } catch {
      setMessages(messages);
      setInput(q);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Policy Help"
        subtitle="Ask about RBI policy or find customer retention, forecast, and complaints information."
        action={canSpeak() && (
          <button
            type="button"
            onClick={() => { if (voiceReply) stopSpeaking(); setVoiceReply((v) => !v); }}
            aria-pressed={voiceReply}
            className={`btn-ghost px-3 py-1.5 text-xs flex items-center gap-1.5 ${voiceReply ? 'text-accent' : 'text-gray-500'}`}
          >
            {voiceReply ? <Volume2 size={13} /> : <VolumeX size={13} />} Voice reply {voiceReply ? 'on' : 'off'}
          </button>
        )}
      />

      <Card noPad className="flex min-h-[400px] max-h-[68dvh] flex-col">
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
          {messages.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center py-10">
              <p className="text-gray-400 text-sm mb-4">Ask about RBI policy, churn risk, segments, forecasts, or complaints.</p>
              <div className="flex flex-col gap-2 w-full max-w-sm">
                {SUGGESTIONS.map((s) => (
                  <button key={s} onClick={() => send(s)} className="btn-ghost text-left px-3 py-2 text-xs text-gray-300">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) => (
            <div key={i} className={`flex gap-2.5 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
              <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${m.role === 'user' ? 'bg-white/10' : 'bg-accent/15'}`}>
                {m.role === 'user' ? <User size={13} className="text-gray-300" /> : <Sparkles size={13} className="text-accent" />}
              </div>
              <div className={`max-w-[86%] break-words sm:max-w-[75%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                m.role === 'user'
                  ? 'bg-accent/[0.12] text-white rounded-tr-sm'
                  : 'bg-white/[0.04] text-gray-200 rounded-tl-sm border border-white/[0.05]'
              }`}>
                {m.content}
                {m.meta && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-2 border-t border-white/[0.06]">
                    <span className="badge bg-white/[0.06] text-gray-400">{m.meta.intent}</span>
                    <span className="badge bg-white/[0.06] text-gray-400">{Math.round(m.meta.confidence * 100)}% intent match</span>
                    <SourceTag source={m.meta.source} />
                    {canSpeak() && (
                      <button type="button" onClick={() => speak(m.content, guessLang(m.content, voiceLang))} className="ml-auto text-gray-500 hover:text-accent" aria-label="Read answer aloud">
                        <Volume2 size={13} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}

          {busy && (
            <div className="flex gap-2.5">
              <div className="w-7 h-7 rounded-full bg-accent/15 flex items-center justify-center shrink-0">
                <Sparkles size={13} className="text-accent" />
              </div>
              <div className="px-4 py-2.5 rounded-2xl rounded-tl-sm bg-white/[0.04] border border-white/[0.05] flex items-center gap-2">
                <Spinner size={13} />
                <span className="text-gray-500 text-xs">Preparing a response…</span>
              </div>
            </div>
          )}
        </div>

        {failed && <p className="px-4 py-2 text-sm text-risk-critical" role="alert">No response was received. Try sending the question again.</p>}
        <VoiceMeter voice={voice} className="mx-4 mt-3" />
        <form
          onSubmit={(e) => { e.preventDefault(); send(); }}
          className="flex flex-wrap gap-2 p-4 border-t border-white/[0.06] sm:flex-nowrap"
        >
          <input
            className="input-field py-2.5 min-w-0 flex-1 basis-full sm:basis-auto"
            aria-label="Ask a policy question" placeholder="Ask a question about RBI policy…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          {voice.support.available && (
            <>
              <select
                className="input-field w-auto py-2 text-xs"
                aria-label="Voice language"
                value={voiceLang}
                disabled={voice.active}
                onChange={(e) => setVoiceLang(e.target.value)}
              >
                {VOICE_LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
              <button
                type="button"
                onClick={() => voice.toggle(voiceLang, 'assistant')}
                disabled={busy || (voice.active && voice.state !== 'listening')}
                aria-pressed={voice.active}
                aria-label={voice.active ? 'Stop and send voice question' : 'Ask by voice'}
                title={voice.active ? 'Stop & send' : 'Ask by voice'}
                data-mic="assistant"
                className={`px-3 flex items-center justify-center rounded-md border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${voice.active ? 'border-risk-critical/40 bg-risk-critical/15 text-risk-critical' : 'border-gray-600/70 bg-surface text-gray-300 hover:border-accent/50 hover:text-accent'}`}
              >
                {voice.state === 'transcribing' ? <Spinner size={14} className="text-risk-critical" /> : voice.active ? <MicOff size={15} /> : <Mic size={15} />}
              </button>
            </>
          )}
          <button type="submit" disabled={busy || !input.trim()} className="btn-primary px-4 flex items-center gap-1.5 text-sm">
            <Send size={14} /> Send
          </button>
        </form>
      </Card>
    </div>
  );
}
