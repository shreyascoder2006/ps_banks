import { CheckCheck, Link2, Mic, Phone, QrCode, RefreshCw, RotateCcw, SendHorizontal, Smartphone, Terminal } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { client } from '../api/client';
import Card from '../components/Card';
import LogoMark from '../components/LogoMark';
import PageHeader from '../components/PageHeader';
import { useInterval, useNow } from '../lib/hooks';
import { useRealtime } from '../lib/realtime';

/*
 * WhatsApp Bot: the same Ask Aurus pipeline on WhatsApp.
 *   - Phone preview: type as a customer or staff member and see exactly what WhatsApp would show
 *     (POST /whatsapp/simulate, no phone or bridge needed).
 *   - Connection: is the bridge running, is a number linked, and linking by pairing code or QR.
 *   - Live log: real and preview messages, numbers masked.
 */

const PROMPTS = {
  customer: ['hi', 'My debit card is stolen', 'EMI for 20 lakh at 8.5% for 20 years', 'मुझे होम लोन चाहिए', 'Someone asked for my OTP'],
  staff: ['Who should I call first?', 'Critical customers in Pune', 'Open complaints', 'How accurate is the risk model?'],
};

const time = (d = new Date()) => d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

/** WhatsApp formatting: *bold*, _italic_, line breaks. */
function WaText({ text }) {
  return String(text || '').split('\n').map((line, i) => (
    <React.Fragment key={i}>
      {i > 0 && <br />}
      {line.split(/(\*[^*\n]+\*|_[^_\n]+_)/g).map((part, j) => {
        if (/^\*[^*]+\*$/.test(part)) return <strong key={j}>{part.slice(1, -1)}</strong>;
        if (/^_[^_]+_$/.test(part)) return <em key={j} className="text-[#8696a0]">{part.slice(1, -1)}</em>;
        return part;
      })}
    </React.Fragment>
  ));
}

function PhonePreview({ live = false }) {
  const [role, setRole] = useState('customer');
  const [thread, setThread] = useState({ customer: [], staff: [] });
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const scroller = useRef(null);
  const messages = thread[role];

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  const send = async (text) => {
    const q = String(text || '').trim();
    if (!q || busy) return;
    setInput('');
    setThread((t) => ({ ...t, [role]: [...t[role], { from: 'me', text: q, at: time() }] }));
    setBusy(true);
    try {
      const res = await client.post('/whatsapp/simulate', { text: q, role }, { timeout: 200000 });
      setThread((t) => ({ ...t, [role]: [...t[role], { from: 'bot', text: res.data.reply, at: time(), kind: res.data.result?.kind }] }));
    } catch (err) {
      const msg = err.response ? 'The preview could not answer that. Try again.' : "Can't reach the Aurus server. Is the backend running?";
      setThread((t) => ({ ...t, [role]: [...t[role], { from: 'bot', text: `_${msg}_`, at: time(), kind: 'error' }] }));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setThread((t) => ({ ...t, [role]: [] }));
    client.post('/whatsapp/simulate/reset', { role }).catch(() => {});
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex w-full max-w-[380px] items-center justify-between gap-2">
        <div className="seg" role="group" aria-label="Message as">
          {[['customer', 'As a customer'], ['staff', 'As staff']].map(([value, label]) => (
            <button key={value} type="button" aria-pressed={role === value} onClick={() => setRole(value)}>{label}</button>
          ))}
        </div>
        <button type="button" className="btn-ghost control" onClick={reset} disabled={!messages.length || busy}>
          <RotateCcw size={14} aria-hidden="true" /> Clear
        </button>
      </div>

      <div className="phone" aria-label={`WhatsApp preview, messaging as ${role}`}>
        <div className="phone-screen">
          <div className="phone-status" aria-hidden="true"><span>{time()}</span><span className="phone-island" /><span>5G</span></div>
          <div className="flex items-center gap-2.5 bg-[#1f2c34] px-3 py-2.5">
            <span className="grid size-9 place-items-center rounded-full bg-[#101502]"><LogoMark className="size-6" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold text-[#e9edef]">Aurus Bank Assistant</span>
              <span className="block text-xs text-[#8696a0]">{busy ? 'typing…' : `${live ? 'online' : 'preview'}${role === 'staff' ? ' · staff number' : ''}`}</span>
            </span>
            <Phone size={17} className="text-[#aebac1]" aria-hidden="true" />
          </div>

          <div ref={scroller} className="phone-chat scroll-thin" aria-live="polite">
            <p className="mx-auto my-2 w-fit rounded-md bg-[#182229] px-2.5 py-1 text-[11px] text-[#8696a0]">Preview · nothing is sent to WhatsApp</p>
            {messages.length === 0 && (
              <p className="mx-auto mt-6 max-w-[240px] text-center text-[13px] leading-relaxed text-[#8696a0]">
                Send a message to see exactly what a {role === 'staff' ? 'staff member' : 'customer'} gets back on WhatsApp.
              </p>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`wa-bubble ${m.from === 'me' ? 'wa-out' : 'wa-in'}`}>
                <WaText text={m.text} />
                <span className="wa-meta">{m.at}{m.from === 'me' && <CheckCheck size={14} className="text-[#53bdeb]" aria-label="read" />}</span>
              </div>
            ))}
            {busy && <div className="wa-bubble wa-in w-16" role="status" aria-label="Aurus is typing"><span className="typing"><i /><i /><i /></span></div>}
          </div>

          <form className="flex items-center gap-2 bg-[#0b141a] px-2 pb-3 pt-2" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <label htmlFor="wa-input" className="sr-only">Message</label>
            <input id="wa-input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Message" autoComplete="off"
              className="min-h-11 min-w-0 flex-1 rounded-full bg-[#1f2c34] px-4 text-[15px] text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60" />
            <button type="submit" disabled={busy || !input.trim()} aria-label="Send" className="grid size-11 shrink-0 place-items-center rounded-full bg-[#00a884] text-[#0b141a] transition-transform hover:scale-105 active:scale-95 disabled:opacity-50">
              <SendHorizontal size={18} aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>

      <div className="flex max-w-[420px] flex-wrap justify-center gap-1.5" aria-label="Try a message">
        {PROMPTS[role].map((p) => (
          <button key={p} type="button" onClick={() => send(p)} disabled={busy} className="btn-chip border border-white/10 bg-white/[0.04] text-gray-300 hover:border-accent/40 hover:text-white disabled:opacity-50">{p}</button>
        ))}
      </div>
    </div>
  );
}

const left = (ms) => {
  const sec = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

/** The bridge's login QR, refreshed while it is on screen (WhatsApp rotates it every minute). */
function LoginQr() {
  const [svg, setSvg] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await client.get('/whatsapp/qr', { cache: false });
      setSvg(res.data.svg || null);
    } catch {
      setSvg(null);
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useInterval(load, 5000);

  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
      <div className="grid size-52 place-items-center rounded-2xl bg-white p-2.5">
        {svg
          ? <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt="QR code to link WhatsApp to Aurus" className="size-full" />
          : <span className="px-4 text-center text-sm text-gray-600">{loaded ? 'Waiting for WhatsApp to offer a login…' : 'Loading…'}</span>}
      </div>
      <ol className="list-decimal space-y-1 pl-4 text-sm text-gray-300">
        <li>On the phone: WhatsApp &gt; Settings &gt; <strong>Linked devices</strong></li>
        <li><strong>Link a device</strong>, then point the camera at this code</li>
        <li>It refreshes by itself every minute</li>
      </ol>
    </div>
  );
}

function Connection({ status, onRefresh, refreshing }) {
  const [phone, setPhone] = useState('');
  const [requested, setRequested] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState('code');
  const now = useNow(1000);
  const bridge = status?.bridge;
  const state = !status ? 'loading' : !bridge?.reachable ? 'down' : bridge.connected ? 'live' : bridge.registered ? 'reconnecting' : 'unlinked';
  const LABEL = {
    loading: 'Checking…',
    down: 'Bridge not running',
    unlinked: 'Bridge running · no number linked',
    reconnecting: 'Linked · reconnecting',
    live: `Live on ${bridge?.me || 'WhatsApp'}`,
  };

  // The bridge is the truth: a code it no longer lists was not entered in time and is dead.
  const expiredAt = bridge?.pairingExpiredAt ? Date.parse(bridge.pairingExpiredAt) : 0;
  const candidate = bridge?.pairing || (requested && requested.at > expiredAt ? requested : null);
  const msLeft = candidate ? Date.parse(candidate.expiresAt) - now : 0;
  const code = state === 'unlinked' && candidate && msLeft > 0 ? candidate : null;
  const expired = state === 'unlinked' && !code && (now - expiredAt < 15 * 60000 || Boolean(requested));
  const digits = phone.replace(/\D/g, '');

  const pair = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setRequested(null);
    try {
      const res = await client.post('/whatsapp/pair', { phone }, { timeout: 60000 });
      if (res.data.linked) setError('This bridge is already linked to a number.');
      else setRequested({ ...res.data, at: Date.now() });
      onRefresh();
    } catch (err) {
      setError(err.response?.data?.detail || "Can't reach the Aurus server.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Connection" action={<button type="button" className="icon-button" onClick={onRefresh} aria-label="Check again" disabled={refreshing}><RefreshCw size={15} className={refreshing ? 'motion-safe:animate-spin' : ''} aria-hidden="true" /></button>}>
      <p className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight">
        <span className="relative flex size-2.5" aria-hidden="true">
          {state === 'live' && <span className="absolute inline-flex size-full rounded-full bg-accent opacity-60 motion-safe:animate-ping" />}
          <span className={`relative inline-flex size-2.5 rounded-full ${state === 'live' ? 'bg-accent' : state === 'down' ? 'bg-risk-critical' : 'bg-risk-high'}`} />
        </span>
        {LABEL[state]}
      </p>
      {bridge?.stats && state !== 'down' && (
        <p className="mt-1.5 text-sm text-gray-400">{bridge.stats.received} received · {bridge.stats.answered} answered{bridge.stats.failed ? ` · ${bridge.stats.failed} failed` : ''}</p>
      )}
      <p className="mt-1.5 text-sm text-gray-400">
        Answers: {status?.chatbot?.provider ? `knowledge base + ${status.chatbot.provider === 'ollama' ? 'local model' : status.chatbot.provider}` : 'knowledge base only (model off)'} · {status?.staffNumbers || 0} staff number{status?.staffNumbers === 1 ? '' : 's'}
      </p>

      {state === 'down' && (
        <div className="mt-4 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 text-sm text-gray-300">
          <p className="flex items-center gap-2 font-semibold text-white"><Terminal size={15} aria-hidden="true" /> Start the bridge</p>
          <pre className="mt-2 overflow-x-auto rounded-xl bg-black/40 p-3 font-mono text-xs leading-relaxed text-gray-300">cd whatsapp_bridge{'\n'}npm install{'\n'}npm start</pre>
          <p className="mt-2 text-xs text-gray-500">This page checks again every few seconds.</p>
        </div>
      )}

      {state === 'unlinked' && (
        <div className="mt-4">
          <div className="seg" role="group" aria-label="How to link">
            <button type="button" aria-pressed={method === 'code'} onClick={() => setMethod('code')}><Link2 size={14} aria-hidden="true" /> With a code</button>
            <button type="button" aria-pressed={method === 'qr'} onClick={() => setMethod('qr')}><QrCode size={14} aria-hidden="true" /> Scan a QR</button>
          </div>

          {method === 'qr' ? <LoginQr /> : (
            <>
              <form onSubmit={pair} className="mt-4 grid gap-2.5">
                <label htmlFor="pair-phone" className="text-sm font-semibold">WhatsApp number to link</label>
                <div className="flex gap-2">
                  <input id="pair-phone" className="input-field" inputMode="tel" autoComplete="tel" placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} aria-describedby="pair-help" />
                  <button type="submit" className="btn-primary control shrink-0" disabled={busy || digits.length < 10}>
                    <Link2 size={15} aria-hidden="true" /> {busy ? 'Asking…' : code ? 'New code' : 'Get code'}
                  </button>
                </div>
                <p id="pair-help" className="text-xs text-gray-500">The number of the phone you will type the code on. A 10-digit number gets +91. Use a spare number: the bridge is an unofficial WhatsApp client.</p>
              </form>

              {code && (
                <div className="mt-4 rounded-2xl border border-accent/30 bg-accent/[0.06] p-4" aria-live="polite">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm text-gray-300">
                    <span>Code for {code.phone}</span>
                    <span className="tabular text-xs text-gray-400">{left(msLeft)} left</span>
                  </p>
                  <p className="mt-1 select-all font-mono text-[2rem] font-bold tracking-[0.18em] text-accent">{code.code}</p>
                  <ol className="mt-2 list-decimal space-y-0.5 pl-4 text-sm text-gray-300">
                    <li>On that phone, tap the WhatsApp notification <strong>“Enter code to link new device”</strong>, or open Settings &gt; Linked devices &gt; Link a device &gt; <strong>Link with phone number instead</strong></li>
                    <li>Type the code exactly as shown</li>
                  </ol>
                  <p className="mt-2 text-xs text-gray-500">Phone says “Couldn’t link device”? WhatsApp limits attempts: wait a few minutes, or switch to <strong>Scan a QR</strong>.</p>
                </div>
              )}
              {!code && expired && !busy && (
                <p className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-3 py-2 text-sm text-gray-300" role="status">The last code was not entered in time and no longer works. Get a new one and type it within five minutes, or scan a QR instead.</p>
              )}
            </>
          )}
        </div>
      )}
      {error && <p className="mt-3 rounded-xl border border-risk-high/30 bg-risk-high/10 px-3 py-2 text-sm text-risk-high" role="alert">{error}</p>}
    </Card>
  );
}

function MessageLog({ messages }) {
  return (
    <Card title="Message log" noPad>
      {messages.length === 0 ? (
        <p className="status-message">No messages yet. Try the phone preview, or message the linked number from another phone.</p>
      ) : (
        <ol className="scroll-thin max-h-[420px] divide-y divide-white/[0.06] overflow-y-auto">
          {[...messages].reverse().map((m, i) => (
            <li key={`${m.at}-${i}`} className="flex gap-3 px-4 py-3 sm:px-5">
              <span className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-full ${m.direction === 'in' ? 'bg-white/[0.06] text-gray-300' : 'bg-accent/15 text-accent'}`} aria-hidden="true">
                {m.direction === 'in' ? <Smartphone size={13} /> : <LogoMark className="size-4" />}
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500">
                  <span className="font-semibold text-gray-300">{m.direction === 'in' ? (m.simulated ? `Preview · ${m.role}` : m.from) : 'Aurus'}</span>
                  {m.kind && m.direction === 'out' && <span>{m.kind}</span>}
                  {m.delivered === false && <span className="text-risk-high">not delivered</span>}
                  <time dateTime={m.at}>{new Date(m.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</time>
                </span>
                <span className="mt-0.5 line-clamp-3 whitespace-pre-line text-gray-300">
                  {m.transcript && <Mic size={12} className="mr-1 inline align-[-1px] text-accent" aria-label="voice note" />}
                  {(m.transcript || m.text).replace(/[*_]/g, '')}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export default function WhatsAppBot() {
  const [status, setStatus] = useState(null);
  const [messages, setMessages] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const { subscribe } = useRealtime();

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [s, m] = await Promise.all([
        client.get('/whatsapp/status', { cache: false }),
        client.get('/whatsapp/messages?limit=60', { cache: false }),
      ]);
      setStatus(s.data);
      setMessages(m.data.messages);
    } catch {
      setStatus((prev) => prev || { bridge: { reachable: false }, offline: true });
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useInterval(load, 6000);
  useEffect(() => subscribe((event) => {
    if (event.type === 'whatsapp_message') setTimeout(load, 400);
  }), [subscribe, load]);

  return (
    <div>
      <PageHeader
        title="WhatsApp Bot"
        subtitle="Customers and staff message Aurus on WhatsApp and get the same answers as Ask Aurus: written answers, calculations, live data for staff numbers, and the local model for everything else. Voice notes and PDFs work too."
      />
      <div className="grid gap-5 min-[1100px]:grid-cols-[minmax(0,420px)_minmax(0,1fr)] min-[1100px]:items-start">
        <PhonePreview live={Boolean(status?.bridge?.connected)} />
        <div className="grid min-w-0 gap-5">
          <Connection status={status} onRefresh={load} refreshing={refreshing} />
          <MessageLog messages={messages} />
        </div>
      </div>
    </div>
  );
}
