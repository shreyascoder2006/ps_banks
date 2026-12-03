import { ArrowLeftRight, Lightbulb, Mic, MicOff, RotateCcw, Send, Volume2, VolumeX } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { client } from '../api/client';
import { SourceTag, Spinner } from '../components/Badge';
import Card from '../components/Card';
import PageHeader from '../components/PageHeader';
import { useToast } from '../components/Toast';
import VoiceMeter from '../components/VoiceMeter';
import { canSpeak, speak } from '../lib/speech';
import { useVoiceInput } from '../lib/useVoiceInput';

export default function FrontlineAssist() {
  const toast = useToast();
  const [languages, setLanguages] = useState([]);
  const [customerLang, setCustomerLang] = useState('hi-IN');
  const [staffLang, setStaffLang] = useState('en-IN');
  const [turns, setTurns] = useState([]);
  const [typed, setTyped] = useState('');
  const [typedAs, setTypedAs] = useState('customer');
  const [busy, setBusy] = useState(false);
  const [tts, setTts] = useState(true);
  const [autoAnswer, setAutoAnswer] = useState(true); // suggest an answer to each customer turn
  const [guides, setGuides] = useState([]);
  const [guideId, setGuideId] = useState('');
  const [guideStaff, setGuideStaff] = useState(null);
  const [guideCust, setGuideCust] = useState(null);
  const [summary, setSummary] = useState(null);
  const logRef = useRef(null);
  const voice = useVoiceInput({
    onResult: (text, { id }) => addTurn(id, text),
  });
  // Read by answers that arrive after later renders.
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const guideIdRef = useRef(guideId);
  guideIdRef.current = guideId;
  const voiceActiveRef = useRef(false);
  voiceActiveRef.current = voice.active;
  const speechQueue = useRef(Promise.resolve());

  // Speak after whatever is already being spoken (an answer must not cut off the
  // translation), and never while the microphone is listening.
  const say = (text, lang) => {
    speechQueue.current = speechQueue.current
      .then(() => (voiceActiveRef.current ? undefined : speak(text, lang)))
      .catch(() => {});
  };
  const listening = voice.active ? voice.activeId : null; // 'customer' | 'staff' | null
  const interim = voice.interim;

  useEffect(() => {
    client.get('/assistant/languages').then((res) => setLanguages(res.data.languages));
    client.get('/assistant/guides').then((res) => setGuides(res.data.guides));
    if (canSpeak()) window.speechSynthesis.getVoices();
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns, interim]);

  useEffect(() => {
    if (!guideId) { setGuideStaff(null); setGuideCust(null); return; }
    setGuideStaff(null); setGuideCust(null);
    client.get(`/assistant/guides/${guideId}`, { params: { lang: staffLang } }).then((res) => setGuideStaff(res.data));
    client.get(`/assistant/guides/${guideId}`, { params: { lang: customerLang } }).then((res) => setGuideCust(res.data));
  }, [guideId, customerLang, staffLang]);

  const setAnswer = (id, answer) => setTurns((all) => all.map((t) => (t.id === id ? { ...t, answer } : t)));

  // Suggested answer to a customer's turn: shown to staff, and spoken to the customer
  // in their language when Voice reply is on.
  const fetchAnswer = async (turn, { speakIt = tts } = {}) => {
    setAnswer(turn.id, { status: 'loading' });
    const history = turnsRef.current
      .filter((t) => t.id !== turn.id && t.speaker === 'customer' && t.answer?.data?.answer)
      .slice(-3)
      .flatMap((t) => [{ role: 'user', content: t.translated }, { role: 'assistant', content: t.answer.data.answer }]);
    try {
      const res = await client.post('/assistant/answer', {
        question: turn.original,
        translated: turn.source.startsWith('fallback') ? null : turn.translated,
        customer_lang: turn.from,
        staff_lang: turn.to,
        history,
      }, { invalidate: false });
      const data = res.data;
      setAnswer(turn.id, { status: 'done', data });
      if (data.guide && !guideIdRef.current) setGuideId(data.guide.id);
      if (speakIt && data.answerCustomer && !data.source.startsWith('fallback')) say(data.answerCustomer, turn.from);
    } catch (err) {
      const detail = err.response?.data?.detail;
      setAnswer(turn.id, { status: 'error', message: typeof detail === 'string' ? detail : 'Couldn’t get an answer. Is the backend running?' });
    }
  };

  const addTurn = async (speaker, text) => {
    const from = speaker === 'customer' ? customerLang : staffLang;
    const to = speaker === 'customer' ? staffLang : customerLang;
    setBusy(true);
    try {
      const res = await client.post('/assistant/translate', { text, source_lang: from, target_lang: to, speaker });
      const turn = { id: Date.now(), speaker, original: text, translated: res.data.translation, from, to, source: res.data.source, at: new Date(), answer: null };
      setTurns((t) => [...t, turn]);
      // Same language on both sides: nothing to translate, so don't echo the words back.
      if (tts && res.data.source !== 'same-language') say(res.data.translation, res.data.source.startsWith('fallback') ? from : to);
      if (res.data.source.startsWith('fallback')) toast('Translation unavailable (no LLM key) - showing original text', 'info');
      if (speaker === 'customer' && autoAnswer) fetchAnswer(turn);
    } catch (err) {
      toast(err.response?.data?.detail || 'Translation failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const startListening = (speaker) => voice.toggle(speaker === 'customer' ? customerLang : staffLang, speaker);

  const submitTyped = (e) => {
    e.preventDefault();
    if (!typed.trim()) return;
    addTurn(typedAs, typed.trim());
    setTyped('');
  };

  const makeSummary = async () => {
    setBusy(true);
    try {
      const res = await client.post('/assistant/summary', {
        turns: turns.map((t) => ({ speaker: t.speaker, original: t.original, translated: t.translated, lang: t.from })),
        customer_lang: customerLang, staff_lang: staffLang,
      });
      setSummary(res.data);
    } finally {
      setBusy(false);
    }
  };

  const langLabel = (code) => languages.find((l) => l.code === code)?.label || code;
  const swap = () => { setCustomerLang(staffLang); setStaffLang(customerLang); };

  return (
    <div>
      <PageHeader
        title="Language Support"
        subtitle="Translate a conversation, answer customer questions, read branch procedures, or summarize an interaction in both languages."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setAutoAnswer((v) => !v)} aria-pressed={autoAnswer} data-auto-answer className={`btn-ghost px-3 py-1.5 text-xs flex items-center gap-1.5 ${autoAnswer ? 'text-accent' : 'text-gray-500'}`} title="Suggest an answer to each customer question">
              <Lightbulb size={13} /> Answers {autoAnswer ? 'on' : 'off'}
            </button>
            <button onClick={() => setTts((v) => !v)} className={`btn-ghost px-3 py-1.5 text-xs flex items-center gap-1.5 ${tts ? 'text-accent' : 'text-gray-500'}`}>
              {tts ? <Volume2 size={13} /> : <VolumeX size={13} />} Voice reply {tts ? 'on' : 'off'}
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-3 items-end mb-4">
        <div>
          <div className="text-xs text-gray-500 mb-1">Customer speaks</div>
          <select className="input-field py-2" aria-label="Customer language" value={customerLang} onChange={(e) => setCustomerLang(e.target.value)}>
            {languages.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </div>
        <button onClick={swap} className="btn-ghost p-2.5 mb-0.5" aria-label="Swap languages"><ArrowLeftRight size={15} /></button>
        <div>
          <div className="text-xs text-gray-500 mb-1">Staff speaks</div>
          <select className="input-field py-2" aria-label="Staff language" value={staffLang} onChange={(e) => setStaffLang(e.target.value)}>
            {languages.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card title="Conversation" className="min-w-0" noPad>
          <div ref={logRef} className="h-[46vh] overflow-y-auto px-5 py-4 space-y-3">
            {turns.length === 0 && !interim && (
              <div className="h-full flex flex-col items-center justify-center text-center text-gray-500">
                <Mic size={26} className="mb-2 opacity-40" />
                <p className="text-sm">Tap a mic below, or type. Each turn is translated and spoken in the other person's language, and customer questions get a suggested answer.</p>
                {!voice.support.available && <p className="text-xs text-gray-600 mt-2">Voice input isn't available in this browser; typed input still works end-to-end.</p>}
              </div>
            )}
            {turns.map((t) => (
              <React.Fragment key={t.id}>
                <div className={`flex ${t.speaker === 'customer' ? '' : 'flex-row-reverse'} gap-2.5`}>
                  <div className={`max-w-[78%] rounded-2xl px-4 py-2.5 ${t.speaker === 'customer' ? 'bg-white/[0.04] border border-white/[0.06] rounded-tl-sm' : 'bg-accent/[0.12] rounded-tr-sm'}`}>
                    <div className="text-xs text-gray-500 mb-1 flex items-center gap-2">
                      {t.speaker} · {langLabel(t.from)} → {langLabel(t.to)} <SourceTag source={t.source} />
                    </div>
                    <div className="text-sm text-gray-300">{t.original}</div>
                    <div className="text-sm text-white font-medium mt-1 flex items-start gap-2">
                      <span className="flex-1">{t.translated}</span>
                      <button onClick={() => speak(t.translated, t.to)} className="text-gray-500 hover:text-accent shrink-0" aria-label="Play translation"><Volume2 size={13} /></button>
                    </div>
                    {t.speaker === 'customer' && !t.answer && (
                      <button onClick={() => fetchAnswer(t, { speakIt: false })} className="mt-1.5 flex items-center gap-1 text-xs text-gray-500 hover:text-accent" data-suggest-answer>
                        <Lightbulb size={12} aria-hidden="true" /> Suggest an answer
                      </button>
                    )}
                  </div>
                </div>
                {t.speaker === 'customer' && t.answer && <SuggestedAnswer turn={t} langLabel={langLabel} onRetry={() => fetchAnswer(t, { speakIt: false })} />}
              </React.Fragment>
            ))}
            {interim && <div className="text-sm text-gray-500 italic">{interim}…</div>}
          </div>

          <div className="border-t border-white/[0.06] p-4 space-y-3">
            <VoiceMeter voice={voice} showInterim={false} />
            <div className="grid gap-2 xs:grid-cols-2">
              {[
                ['customer', customerLang, `Customer speaks (${langLabel(customerLang)})`, 'bg-white/[0.04] border-white/10 text-gray-200 hover:border-accent/40'],
                ['staff', staffLang, `Staff replies (${langLabel(staffLang)})`, 'bg-accent/[0.10] border-accent/30 text-accent hover:border-accent/60'],
              ].map(([who, , idleLabel, idleCls]) => {
                const live = listening === who;
                const label = !live ? idleLabel
                  : voice.state === 'starting' ? 'Starting mic…'
                    : voice.state === 'transcribing' ? 'Transcribing audio…'
                      : 'Stop & send';
                return (
                  <button
                    key={who}
                    type="button"
                    onClick={() => startListening(who)}
                    disabled={busy || (listening && !live) || (live && voice.state !== 'listening')}
                    aria-pressed={live}
                    data-mic={who}
                    className={`py-3 rounded-lg text-sm font-medium flex items-center justify-center gap-2 border transition-all disabled:cursor-not-allowed ${live ? 'bg-risk-critical/15 border-risk-critical/40 text-risk-critical' : `${idleCls} disabled:opacity-50`}`}
                  >
                    {live && voice.state === 'transcribing' ? <Spinner size={15} className="text-risk-critical" /> : live ? <MicOff size={16} /> : <Mic size={16} />} {label}
                  </button>
                );
              })}
            </div>
            <form onSubmit={submitTyped} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
              <select className="input-field col-span-2 py-2 text-xs sm:col-span-1 sm:w-32" aria-label="Speaker" value={typedAs} onChange={(e) => setTypedAs(e.target.value)}>
                <option value="customer">as customer</option>
                <option value="staff">as staff</option>
              </select>
              <input className="input-field min-w-0 py-2" aria-label="Conversation text" placeholder="Type what was said…" value={typed} onChange={(e) => setTyped(e.target.value)} />
              <button type="submit" aria-label="Translate text" disabled={busy || !typed.trim()} className="btn-primary px-4 flex items-center gap-1.5 text-sm">{busy ? <Spinner size={13} className="text-canvas" /> : <Send size={14} />}</button>
            </form>
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="Process guide">
            <select className="input-field py-2 text-sm mb-3" aria-label="Process guide" value={guideId} onChange={(e) => setGuideId(e.target.value)}>
              <option value="">Choose a process…</option>
              {guides.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
            </select>
            {guideId && (
              <div className="space-y-3">
                {[['Staff', guideStaff, staffLang], ['Customer', guideCust, customerLang]].map(([who, g, lang]) => (
                  <div key={who}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs text-gray-500">{who} · {langLabel(lang)}</span>
                      {g && <SourceTag source={g.source} />}
                      {g && <button onClick={() => speak(g.steps.join('. '), lang)} className="ml-auto text-gray-500 hover:text-accent" aria-label={`Read ${who.toLowerCase()} guide aloud`}><Volume2 size={12} /></button>}
                    </div>
                    {!g ? <div className="skeleton h-16" /> : (
                      <ol className="text-xs text-gray-300 space-y-1 list-decimal list-inside leading-relaxed">
                        {g.steps.map((s, i) => <li key={i}>{s}</li>)}
                      </ol>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="Interaction record">
            <button onClick={makeSummary} disabled={busy || turns.length === 0} className="btn-primary w-full py-2 text-sm mb-3">Generate bilingual summary</button>
            {summary && (
              <div className="space-y-3 text-xs">
                <SourceTag source={summary.source} />
                <div>
                  <div className="text-xs text-gray-500 mb-1">{langLabel(staffLang)}</div>
                  <p className="text-gray-200 whitespace-pre-wrap leading-relaxed">{summary.staffSummary}</p>
                </div>
                <div>
                  <div className="text-xs text-gray-500 mb-1">{langLabel(customerLang)}</div>
                  <p className="text-gray-200 whitespace-pre-wrap leading-relaxed">{summary.customerSummary}</p>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

/** The assistant's answer to a customer's turn, on the staff side of the conversation. */
function SuggestedAnswer({ turn, langLabel, onRetry }) {
  const { status, data, message } = turn.answer;
  const spoken = data?.answerCustomer || data?.answer;
  return (
    <div className="flex flex-row-reverse gap-2.5" data-answer={status}>
      <div className="max-w-[78%] rounded-2xl rounded-tr-sm border border-accent/25 bg-accent/[0.06] px-4 py-2.5">
        <div className="text-xs text-gray-500 mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Lightbulb size={12} className="text-accent" aria-hidden="true" />
          <span>Suggested answer{data?.guide ? ` · ${data.guide.title}` : ''}</span>
          {data?.answer && <SourceTag source={data.source} />}
        </div>
        {status === 'loading' && (
          <div className="flex items-center gap-2 text-sm text-gray-400"><Spinner size={13} /> Finding an answer…</div>
        )}
        {status === 'error' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-risk-critical">{message}</span>
            <button onClick={onRetry} className="flex items-center gap-1 text-gray-400 hover:text-accent"><RotateCcw size={11} aria-hidden="true" /> Retry</button>
          </div>
        )}
        {data?.answer && (
          <div className="flex items-start gap-2">
            <div className="flex-1 space-y-1.5">
              <p className="text-sm text-white" data-answer-text>{data.answer}</p>
              {data.answerCustomer && data.answerCustomer !== data.answer && (
                <p className="text-sm text-gray-300" data-answer-customer>
                  <span className="text-xs text-gray-500">{langLabel(turn.from)}: </span>{data.answerCustomer}
                </p>
              )}
            </div>
            <button
              onClick={() => speak(spoken, data.answerCustomer ? turn.from : turn.to)}
              className="text-gray-500 hover:text-accent shrink-0"
              aria-label="Read the answer aloud"
            >
              <Volume2 size={13} />
            </button>
          </div>
        )}
        {data?.citation && data.citation !== data.guide?.title && <p className="mt-1.5 text-xs text-gray-500">Source: {data.citation}</p>}
        {data?.note && <p className="mt-1.5 text-xs text-gray-500" data-answer-note>{data.note}</p>}
      </div>
    </div>
  );
}
