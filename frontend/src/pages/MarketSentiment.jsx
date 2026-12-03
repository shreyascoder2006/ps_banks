import { LineChart as LineChartIcon, Newspaper, Search } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { client } from '../api/client';
import { SourceTag } from '../components/Badge';
import Card from '../components/Card';
import PageHeader from '../components/PageHeader';

const COMPONENT_META = {
  search_interest: { label: 'Search interest', hint: 'Google Trends, banking keywords', icon: Search },
  banking_stocks: { label: 'Banking stocks', hint: '5-day change, NSE bank tickers', icon: LineChartIcon },
  news_sentiment: { label: 'News sentiment', hint: 'VADER compound score', icon: Newspaper },
};

function ScoreRing({ score }) {
  const circumference = 2 * Math.PI * 54;
  const offset = circumference - (score / 100) * circumference;
  const color = score >= 60 ? '#6bdbad' : score >= 40 ? '#f6c578' : '#ff8b9b';

  return (
    <div className="relative w-40 h-40 mx-auto">
      <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
        <circle cx="60" cy="60" r="54" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="10" />
        <circle
          cx="60" cy="60" r="54" fill="none" stroke={color} strokeWidth="10" strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 0.6s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-3xl font-bold text-white tabular-nums">{score}</div>
        <div className="text-xs text-gray-500 mt-0.5">/ 100</div>
      </div>
    </div>
  );
}

function ComponentRow({ meta, comp }) {
  const Icon = meta.icon;
  return (
    <div className="flex items-center gap-3 py-3 border-t border-white/[0.05] first:border-t-0">
      <div className="w-9 h-9 rounded-lg bg-white/[0.04] flex items-center justify-center shrink-0">
        <Icon size={15} className="text-gray-400" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-white">{meta.label}</span>
          <SourceTag source={comp.source} />
        </div>
        <div className="text-xs text-gray-500 mt-0.5 break-words">{comp.detail}</div>
      </div>
      <div className="text-lg font-bold text-accent tabular-nums shrink-0">{comp.score}</div>
    </div>
  );
}

export default function MarketSentiment() {
  const [data, setData] = useState(null);
  const [headlines, setHeadlines] = useState('');
  const [scored, setScored] = useState(null);
  const [scoring, setScoring] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [scoreFailed, setScoreFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    client.get('/sentiment/market', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) { setData(data); setLoadFailed(false); }
    }).catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [retry]);

  const scoreHeadlines = async (e) => {
    e.preventDefault();
    setScoring(true);
    setScoreFailed(false);
    try {
      const res = await client.post('/sentiment/headlines', { headlines: headlines.split('\n') });
      setScored(res.data);
      if (res.data.score != null && data) {
        const comps = { ...data.components, news_sentiment: { score: res.data.score, source: res.data.source, detail: res.data.detail } };
        const composite = Math.round(((comps.search_interest.score + comps.banking_stocks.score + comps.news_sentiment.score) / 3) * 10) / 10;
        setData({ ...data, components: comps, composite_score: composite });
      }
    } catch {
      setScoreFailed(true);
    } finally {
      setScoring(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Market Indicators"
        subtitle="Search interest, banking stocks, and headline sentiment."
      />

      {!data ? (
        loadFailed ? <Card title="Market data unavailable"><button type="button" className="btn-ghost control" onClick={() => setRetry((value) => value + 1)}>Retry</button></Card>
          : <p className="status-message" role="status">Loading market indicators…</p>
      ) : (
        <div className="grid md:grid-cols-[minmax(180px,0.7fr)_minmax(0,1.3fr)] gap-4">
          <Card>
            <ScoreRing score={data.composite_score} />
            <p className="text-center text-xs text-gray-500 mt-4">Composite score</p>
          </Card>
          <Card noPad>
            <div className="px-5">
              {Object.entries(data.components).map(([key, comp]) => (
                <ComponentRow key={key} meta={COMPONENT_META[key]} comp={comp} />
              ))}
            </div>
            <div className="px-5 py-3 border-t border-white/[0.05] text-xs text-gray-500">The default news score uses sample headlines. A fallback label marks unavailable source data.</div>
          </Card>
        </div>
      )}

      <Card title="Score headlines" className="mt-4">
        <form onSubmit={scoreHeadlines} className="space-y-3">
          <textarea
            className="input-field py-2 min-h-[96px] resize-y"
            aria-label="Headlines to score" placeholder={'One headline per line, e.g.\nRBI cuts repo rate by 25 bps\nMajor bank hit by UPI outage for 6 hours'}
            value={headlines}
            onChange={(e) => setHeadlines(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={scoring || !headlines.trim()} className="btn-primary px-4 py-2 text-sm">{scoring ? 'Scoring…' : 'Score headlines'}</button>
            <span className="text-xs text-gray-500">Uses VADER to score your headlines and recalculate the composite.</span>
          </div>
        </form>
        {scoreFailed && <p className="mt-3 text-sm text-risk-critical" role="alert">The headlines could not be scored. Try again.</p>}
        {scored?.per_headline?.length > 0 && (
          <div className="mt-4 space-y-1.5">
            {scored.per_headline.map((h, i) => (
              <div key={i} className="flex items-center gap-3 text-sm">
                <div className="w-20 h-1.5 rounded-full bg-white/[0.06] overflow-hidden relative">
                  <div className={`absolute top-0 h-full ${h.compound >= 0 ? 'bg-risk-low left-1/2' : 'bg-risk-critical right-1/2'}`} style={{ width: `${Math.abs(h.compound) * 50}%` }} />
                </div>
                <span className={`w-12 tabular-nums text-xs ${h.compound >= 0 ? 'text-risk-low' : 'text-risk-critical'}`}>{h.compound > 0 ? '+' : ''}{h.compound}</span>
                <span className="text-gray-300 truncate">{h.headline}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
