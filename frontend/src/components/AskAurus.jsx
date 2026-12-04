import { ArrowUpRight, Calculator, Mic, MicOff, RotateCcw, Send, X } from 'lucide-react';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { client } from '../api/client';
import { guessLang, speak, stopSpeaking } from '../lib/speech';
import { useVoiceInput } from '../lib/useVoiceInput';
import { RiskBadge, Spinner } from './Badge';
import LogoMark from './LogoMark';
import VoiceMeter from './VoiceMeter';

/*
 * Ask Aurus: the chatbot on every console page (POST /chat). Same pipeline as WhatsApp:
 * rules and calculators first, written answers from the knowledge base, live data for staff,
 * and the local model only for the rest. Every answer says where it came from.
 * Open it from anywhere with: window.dispatchEvent(new CustomEvent('aurus:ask', { detail: { text } }))
 */

const LANGS = [
  { code: 'en-IN', label: 'EN' },
  { code: 'hi-IN', label: 'हि' },
  { code: 'mr-IN', label: 'म' },
];

const KIND_LABEL = {
  faq: 'Knowledge base',
  calculator: 'Calculator',
  'ask-slot': 'Calculator',
  'staff-data': 'Live Aurus data',
  procedure: 'Branch procedure',
  privacy: 'Privacy rule',
  greeting: 'Aurus',
  thanks: 'Aurus',
  help: 'Aurus',
  cancel: 'Aurus',
  'ai-general': 'AI answer',
  fallback: 'Fallback',
  error: 'Not answered',
};

const sessionId = (() => {
  try {
    const saved = sessionStorage.getItem('aurus-chat-session');
    if (saved) return saved;
    const id = Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem('aurus-chat-session', id);
    return id;
  } catch {
    return Math.random().toString(36).slice(2, 10);
  }
})();

const RISK_FILL = { critical: 'bg-risk-critical', high: 'bg-risk-high', medium: 'bg-risk-medium', low: 'bg-risk-low' };

const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** Replies use WhatsApp-style *bold*; render that and line breaks, nothing else. */
function RichText({ text }) {
  return String(text || '').split('\n').map((line, i) => (
    <React.Fragment key={i}>
      {i > 0 && <br />}
      {line.replace(/\*\*(.+?)\*\*/g, '*$1*').split(/\*([^*\n]+)\*/g).map((part, j) => (j % 2 ? <strong key={j} className="font-bold text-white">{part}</strong> : part))}
    </React.Fragment>
  ));
}

function CalculatorCard({ card }) {
  const { kind, inputs } = card;
  const years = inputs.months % 12 === 0 ? `${inputs.months / 12} yr` : `${inputs.months} mo`;
  const rows = kind === 'emi'
    ? [['Monthly EMI', inr(card.emi), true], ['Total interest', inr(card.totalInterest)], ['Total repaid', inr(card.totalPayment)]]
    : [['At maturity', inr(card.maturity), true], ['Interest earned', inr(card.interest)], ...(kind === 'rd' ? [['You deposit', inr(card.deposited)]] : [])];
  const share = kind === 'emi' && card.totalPayment ? Math.round((card.totalInterest / card.totalPayment) * 100) : null;
  return (
    <div className="mt-2.5 rounded-2xl border border-accent/25 bg-accent/[0.06] p-3.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
        <Calculator size={12} aria-hidden="true" /> {kind.toUpperCase()} · {inr(inputs.amount)}{kind === 'rd' ? '/mo' : ''} · {inputs.rate}% · {years}
      </p>
      <dl className="mt-2 grid gap-1">
        {rows.map(([label, value, lead]) => (
          <div key={label} className="flex items-baseline justify-between gap-3">
            <dt className="text-xs text-gray-400">{label}</dt>
            <dd className={lead ? 'text-xl font-extrabold tracking-tight text-white' : 'text-sm font-semibold text-gray-300'}>{value}</dd>
          </div>
        ))}
      </dl>
      {share !== null && (
        <div className="mt-2.5" aria-hidden="true">
          <div className="flex h-1.5 overflow-hidden rounded-full bg-white/10">
            <span className="bg-accent" style={{ width: `${100 - share}%` }} />
            <span className="bg-risk-high" style={{ width: `${share}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-gray-500">Principal {100 - share}% · interest {share}%</p>
        </div>
      )}
    </div>
  );
}

function BranchCard({ card }) {
  const total = card.customers || 1;
  return (
    <div className="mt-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
      <p className="text-sm font-bold">{card.branch}</p>
      <div className="mt-2 flex h-2 overflow-hidden rounded-full" aria-hidden="true">
        {Object.entries(RISK_FILL).map(([lvl, fill]) => (
          <span key={lvl} className={fill} style={{ width: `${((card.byRiskLevel?.[lvl] || 0) / total) * 100}%` }} />
        ))}
      </div>
      <p className="mt-1.5 text-[11px] text-gray-400">
        {['critical', 'high', 'medium', 'low'].map((lvl) => `${(card.byRiskLevel?.[lvl] || 0).toLocaleString('en-IN')} ${lvl}`).join(' · ')}
      </p>
    </div>
  );
}

function CustomerCard({ card, onNavigate }) {
  return (
    <Link to={`/customers/${card.customerId}`} onClick={onNavigate} className="group mt-2.5 block rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 transition-colors hover:border-accent/40">
      <span className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold">{card.surname} <span className="font-normal text-gray-500">{card.accountNo}</span></span>
        <ArrowUpRight size={15} className="text-gray-500 transition-colors group-hover:text-accent" aria-hidden="true" />
      </span>
      <span className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-gray-400">
        <RiskBadge level={card.level}>{card.risk}/100 {card.level}</RiskBadge>
        {card.branch}
      </span>
      {card.drivers?.length > 0 && <span className="mt-1.5 block text-xs text-gray-400">Why: {card.drivers.join('; ')}</span>}
    </Link>
  );
}

function SourceLine({ meta }) {
  const label = meta.kind === 'faq' && meta.topic ? `Knowledge base · ${meta.topic}` : KIND_LABEL[meta.kind] || meta.source || 'Aurus';
  const ai = meta.kind === 'ai-general';
  const model = ai ? meta.model || meta.provider : null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[11px] leading-snug text-gray-500">
      <span className={`badge px-2 py-0 text-[10px] ${ai ? 'bg-risk-high/12 text-risk-high' : meta.kind === 'fallback' || meta.kind === 'error' ? 'bg-white/[0.06] text-gray-400' : 'bg-accent/12 text-accent'}`}>
        {label}{model ? ` · ${model}` : ''}
      </span>
      {meta.citation && <span className="min-w-0">{meta.citation}</span>}
      {meta.note && <span className="w-full text-gray-500">{meta.note}</span>}
    </div>
  );
}

export default function AskAurus() {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState('staff');
  const [lang, setLang] = useState('en-IN');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [status, setStatus] = useState(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const launcherRef = useRef(null);
  const openerRef = useRef(null);

  // Remember what opened the panel so closing it puts focus back there
  // (the top-bar button on wide screens, the round launcher on phones).
  const openPanel = useCallback(() => {
    if (!openerRef.current) openerRef.current = document.activeElement;
    setOpen(true);
  }, []);
  const closePanel = useCallback(() => {
    setOpen(false);
    const opener = openerRef.current;
    openerRef.current = null;
    // After the re-render, when the round launcher is visible again.
    requestAnimationFrame(() => {
      const visible = (el) => Boolean(el?.isConnected && el.getClientRects().length);
      (visible(opener) ? opener : visible(launcherRef.current) ? launcherRef.current : document.querySelector('[data-ask-trigger]'))?.focus?.();
    });
  }, []);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('aurus:ask-state', { detail: { open } }));
  }, [open]);
  const titleId = useId();

  const send = useCallback(async (text, { spoken = false } = {}) => {
    const q = String(text ?? '').trim();
    if (!q || busy) return;
    setMessages((m) => [...m, { role: 'user', text: q }]);
    setInput('');
    setBusy(true);
    setSlow(false);
    const slowTimer = setTimeout(() => setSlow(true), 1500);
    try {
      const res = await client.post('/chat', { message: q, role, session_id: `${sessionId}-${role}`, lang: spoken ? lang : undefined }, { invalidate: false, timeout: 200000 });
      setMessages((m) => [...m, { role: 'bot', text: res.data.reply, meta: res.data }]);
      if (spoken) speak(res.data.reply.replace(/\*/g, ''), res.data.lang || guessLang(res.data.reply, lang));
    } catch (err) {
      const offline = !err.response;
      setMessages((m) => [...m, {
        role: 'bot',
        text: offline ? "I couldn't reach the Aurus server. Check that the backend is running, then try again." : 'Something went wrong answering that. Please try again.',
        meta: { kind: 'error' },
        retry: q,
      }]);
    } finally {
      clearTimeout(slowTimer);
      setBusy(false);
      setSlow(false);
    }
  }, [busy, lang, role]);

  const voice = useVoiceInput({ onResult: (text) => send(text, { spoken: true }) });

  // Open from anywhere (top bar button, page buttons), optionally with a question.
  useEffect(() => {
    const onAsk = (event) => {
      if (event.detail?.toggle && open) { closePanel(); return; }
      openPanel();
      if (event.detail?.role) setRole(event.detail.role);
      if (event.detail?.text) setTimeout(() => send(event.detail.text), 50);
    };
    window.addEventListener('aurus:ask', onAsk);
    return () => window.removeEventListener('aurus:ask', onAsk);
  }, [send, open, openPanel, closePanel]);

  useEffect(() => {
    if (!open) return undefined;
    inputRef.current?.focus();
    let alive = true;
    client.get('/chat/status', { cache: false }).then((r) => { if (alive) setStatus(r.data); }).catch(() => { if (alive) setStatus({ offline: true }); });
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      closePanel();
    };
    document.addEventListener('keydown', onKey);
    return () => { alive = false; document.removeEventListener('keydown', onKey); };
  }, [open, closePanel]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  const reset = async () => {
    stopSpeaking();
    setMessages([]);
    client.post('/chat/reset', { session_id: `${sessionId}-${role}` }, { invalidate: false }).catch(() => {});
    inputRef.current?.focus();
  };

  const switchRole = (next) => {
    if (next === role) return;
    setRole(next);
    setMessages([]);
  };

  const ollama = status?.ollama;
  const modelLine = status?.offline ? 'Server not reachable'
    : !status ? 'Checking the model…'
      : status.provider === 'ollama' ? `Local model · ${ollama?.model || 'Ollama'}`
        : status.provider ? `Cloud model · ${status.provider}`
          : 'Model off · written answers only';
  const modelOk = Boolean(status?.provider);
  const lastBot = [...messages].reverse().find((m) => m.role === 'bot');
  const suggestions = lastBot?.meta?.suggestions?.length ? lastBot.meta.suggestions : status?.suggestions?.[role] || [];

  return (
    <>
      {/* Phones: a round launcher (the top bar has no room). Wider screens open it from the top bar. */}
      <button
        ref={launcherRef}
        type="button"
        onClick={() => (open ? closePanel() : openPanel())}
        aria-expanded={open}
        aria-controls="ask-aurus-panel"
        aria-label="Ask Aurus"
        className="ask-launcher"
        hidden={open}
      >
        <LogoMark className="size-7" />
      </button>

      <section id="ask-aurus-panel" role="dialog" aria-modal="false" aria-labelledby={titleId} hidden={!open} className="ask-panel">
        <header className="flex items-start gap-3 border-b border-white/[0.08] px-4 pb-3 pt-4">
          <LogoMark className="mt-0.5 size-8 shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-extrabold tracking-tight">Ask Aurus</h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-gray-400">
              <span className={`size-1.5 rounded-full ${modelOk ? 'bg-accent' : 'bg-risk-high'}`} aria-hidden="true" />
              {modelLine}
            </p>
          </div>
          <button type="button" className="icon-button size-9" onClick={reset} aria-label="Start a new conversation" title="New conversation"><RotateCcw size={15} aria-hidden="true" /></button>
          <button type="button" className="icon-button size-9" onClick={closePanel} aria-label="Close Ask Aurus"><X size={16} aria-hidden="true" /></button>
        </header>

        <div className="flex items-center justify-between gap-2 px-4 py-2.5">
          <div className="seg" role="group" aria-label="Answer as">
            {[['staff', 'Staff'], ['customer', 'Customer']].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={role === value} onClick={() => switchRole(value)}>{label}</button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Voice language">
            {LANGS.map((l) => (
              <button key={l.code} type="button" aria-pressed={lang === l.code} onClick={() => setLang(l.code)} disabled={voice.active} title={`Speak in ${l.code === 'en-IN' ? 'English' : l.code === 'hi-IN' ? 'Hindi' : 'Marathi'}`}>{l.label}</button>
            ))}
          </div>
        </div>

        <div ref={listRef} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pb-2" aria-live="polite" aria-busy={busy}>
          {messages.length === 0 && (
            <div className="pb-2 pt-3">
              <p className="text-[1.35rem] font-extrabold leading-tight tracking-[-0.02em]">
                {role === 'staff' ? 'Ask about customers, risk, branches, policy or anything else.' : 'Ask what a customer would ask: accounts, cards, loans, UPI, fraud.'}
              </p>
              <p className="mt-2 text-sm text-gray-400">
                Written answers come from the bank knowledge base, sums from the calculator{role === 'staff' ? ', customer facts from live Aurus data' : ''}. Anything else goes to the local model and is labelled as AI.
              </p>
            </div>
          )}
          <ol className="grid gap-3">
            {messages.map((m, i) => (
              <li key={i} data-from={m.role} className={m.role === 'user' ? 'flex justify-end' : ''}>
                {m.role === 'user' ? (
                  <p className="max-w-[85%] rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-sm font-medium text-accent-ink">{m.text}</p>
                ) : (
                  <div className="max-w-[94%]">
                    <div className="rounded-2xl rounded-bl-md border border-white/[0.07] bg-white/[0.04] px-3.5 py-2.5 text-sm leading-relaxed text-gray-300">
                      <RichText text={m.text} />
                      {m.retry && <button type="button" className="btn-ghost control mt-2.5" onClick={() => send(m.retry)}>Try again</button>}
                    </div>
                    {m.meta?.card?.type === 'calculator' && <CalculatorCard card={m.meta.card} />}
                    {m.meta?.card?.type === 'branch' && <BranchCard card={m.meta.card} />}
                    {m.meta?.card?.type === 'customer' && <CustomerCard card={m.meta.card} onNavigate={() => setOpen(window.innerWidth >= 640)} />}
                    {m.meta && <SourceLine meta={m.meta} />}
                  </div>
                )}
              </li>
            ))}
            {busy && (
              <li className="flex items-center gap-2 px-1 text-xs text-gray-400" role="status">
                <span className="typing" aria-hidden="true"><i /><i /><i /></span>
                {slow ? 'Thinking with the model…' : 'Aurus is answering…'}
              </li>
            )}
          </ol>
        </div>

        {suggestions.length > 0 && !busy && (
          <div className="flex gap-1.5 overflow-x-auto px-4 pb-2 scroll-thin" aria-label="Suggested questions">
            {suggestions.slice(0, 4).map((s) => (
              <button key={s} type="button" className="btn-chip shrink-0 border border-white/10 bg-white/[0.04] text-gray-300 hover:border-accent/40 hover:text-white" onClick={() => send(s)}>{s}</button>
            ))}
          </div>
        )}

        <VoiceMeter voice={voice} className="mx-4 mb-2" />
        <form className="flex items-end gap-2 border-t border-white/[0.08] p-3" onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <label className="sr-only" htmlFor="ask-aurus-input">Message Ask Aurus</label>
          <textarea
            id="ask-aurus-input"
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }}
            placeholder={role === 'staff' ? 'Who should I call first?' : 'EMI for 5 lakh at 9% for 5 years'}
            className="input-field max-h-32 min-h-11 flex-1 resize-none py-2.5 leading-snug"
          />
          {voice.support.available && (
            <button
              type="button"
              onClick={() => voice.toggle(lang, 'ask-aurus')}
              disabled={busy || (voice.active && voice.state !== 'listening')}
              aria-pressed={voice.active}
              aria-label={voice.active ? 'Stop and send' : 'Ask by voice'}
              title={voice.active ? 'Stop and send' : 'Ask by voice'}
              className={`icon-button size-11 ${voice.active ? 'border-risk-critical/50 bg-risk-critical/15 text-risk-critical hover:text-risk-critical' : ''}`}
            >
              {voice.state === 'transcribing' ? <Spinner size={15} className="text-risk-critical" /> : voice.active ? <MicOff size={16} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
            </button>
          )}
          <button type="submit" disabled={busy || !input.trim()} className="btn-primary inline-flex size-11 shrink-0 items-center justify-center" aria-label="Send">
            <Send size={16} aria-hidden="true" />
          </button>
        </form>
      </section>
    </>
  );
}
