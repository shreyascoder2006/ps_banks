import { Bar } from 'react-chartjs-2';
import { BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip } from 'chart.js';
import { Coins, Search } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getElementAtEvent } from 'react-chartjs-2';
import { client } from '../api/client';
import { RiskBadge } from '../components/Badge';
import Card from '../components/Card';
import PageHeader from '../components/PageHeader';
import RunCampaignButton from '../components/RunCampaign';
import { baseGridOptions, chartColors } from '../lib/chartTheme';

ChartJS.register(BarElement, CategoryScale, LinearScale, Tooltip);

const SEGMENT_COLORS = {
  Champions: chartColors.accent,
  'Loyal Customers': chartColors.green,
  'Potential Loyalists': chartColors.blue,
  'At-Risk': '#f6c578',
  Hibernating: '#64748b',
  Others: '#94a3b8',
};

export default function Segments() {
  const chartRef = useRef(null);
  const [summary, setSummary] = useState([]);
  const [active, setActive] = useState('At-Risk');
  const [members, setMembers] = useState(null);
  const [winBack, setWinBack] = useState(10);
  const [impact, setImpact] = useState(null);
  const [customerId, setCustomerId] = useState('');
  const [offer, setOffer] = useState(null);
  const [error, setError] = useState('');
  const [membersError, setMembersError] = useState(false);
  const [retryMembers, setRetryMembers] = useState(0);

  useEffect(() => {
    client.get('/segments').then((res) => setSummary(res.data.summary));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setMembers(null);
    setMembersError(false);
    client.get('/segments/customers', { params: { segment: active, limit: 15 }, signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setMembers(data);
    }).catch(() => { if (!controller.signal.aborted) setMembersError(true); });
    return () => controller.abort();
  }, [active, retryMembers]);

  useEffect(() => {
    client.get('/segments/impact', { params: { segment: active, win_back_pct: winBack } }).then((res) => setImpact(res.data));
  }, [active, winBack]);

  const onBarClick = (e) => {
    const el = getElementAtEvent(chartRef.current, e);
    if (el.length) setActive(summary[el[0].index].segment);
  };

  const lookupOffer = async (e) => {
    e.preventDefault();
    setError('');
    setOffer(null);
    if (!customerId.trim()) return;
    try {
      const res = await client.get(`/segments/${customerId}/offer`);
      setOffer(res.data);
    } catch (err) {
      setError(err.response?.data?.detail || 'Customer not found');
    }
  };

  const data = {
    labels: summary.map((s) => s.segment),
    datasets: [{
      data: summary.map((s) => s.count),
      backgroundColor: summary.map((s) => (s.segment === active ? SEGMENT_COLORS[s.segment] : `${SEGMENT_COLORS[s.segment]}55`)),
      borderColor: summary.map((s) => (s.segment === active ? '#fff' : 'transparent')),
      borderWidth: 1,
      borderRadius: 6,
      maxBarThickness: 56,
    }],
  };

  return (
    <div>
      <PageHeader
        title="Customer Segments"
        subtitle="Review customer groups, offers, and estimated retention outcomes."
      />

      <div className="grid lg:grid-cols-3 gap-4 mb-4">
        <Card title="Customers by segment" className="lg:col-span-2" action={
          <label className="flex items-center gap-2 text-xs font-semibold text-gray-400">
            Segment
            <select className="input-field w-auto py-1" value={active} onChange={(event) => setActive(event.target.value)} disabled={!summary.length}>
              {!summary.some((item) => item.segment === active) && <option value={active}>{active}</option>}
              {summary.map((item) => <option key={item.segment} value={item.segment}>{item.segment} ({item.count.toLocaleString('en-IN')})</option>)}
            </select>
          </label>
        }>
          <div className="h-64">
            <Bar ref={chartRef} data={data} onClick={onBarClick} aria-label="Customers by segment. Counts are available in the Segment selector." options={baseGridOptions({ plugins: { legend: { display: false } }, onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; } })} />
          </div>
        </Card>

        <Card title={`Campaign estimate · ${active}`}>
          <div className="flex justify-between text-sm mb-1">
            <span className="text-gray-300">Win back</span>
            <span className="text-white tabular-nums">{winBack}% of at-risk</span>
          </div>
          <input aria-label="Assumed win-back percentage" type="range" min={0} max={100} step={5} value={winBack} onChange={(e) => setWinBack(Number(e.target.value))} className="w-full accent-accent mb-4" />
          {impact ? (
            <div className="space-y-2.5">
              <div className="flex justify-between text-sm"><span className="text-gray-400">At-risk in segment</span><span className="text-white tabular-nums">{impact.atRiskCount} / {impact.segmentSize}</span></div>
              <div className="flex justify-between text-sm"><span className="text-gray-400">Balance exposed</span><span className="text-white tabular-nums">₹{(impact.atRiskBalance / 10000000).toFixed(2)}Cr</span></div>
              <div className="border-t border-white/[0.06] pt-2.5" />
              <div className="flex justify-between text-sm"><span className="text-gray-400">Estimated customers retained</span><span className="text-accent font-semibold tabular-nums">{impact.customersRetained}</span></div>
              <div className="flex justify-between text-sm"><span className="text-gray-400">Estimated balance retained</span><span className="text-accent font-semibold tabular-nums">₹{(impact.balanceProtected / 10000000).toFixed(2)}Cr</span></div>
              <div className="flex justify-between gap-2 text-sm"><span className="text-gray-400">Expected departures avoided</span><span className="text-risk-low font-semibold tabular-nums">{impact.expectedChurnersAvoided}</span></div>
              <p className="text-xs text-gray-500 pt-1">{impact.note}</p>
              <RunCampaignButton
                audience={{ rfmSegment: active, riskLevels: ['critical', 'high'] }}
                label={`${active} · at-risk (critical/high)`}
                className="w-full justify-center mt-2 py-2"
              >
                Run campaign · {impact.atRiskCount} at-risk
              </RunCampaignButton>
            </div>
          ) : <div className="skeleton h-32" />}
        </Card>
      </div>

      <Card title={`${active} · highest-risk members`} noPad className="mb-4" action={
        <div className="flex items-center gap-3">
          {members && <span className="text-xs text-gray-500">{members.total} in segment</span>}
          <RunCampaignButton audience={{ rfmSegment: active }} label={`${active} segment`} />
        </div>
      }>
        {membersError ? (
          <div className="status-message flex flex-wrap items-center gap-3" role="status">Segment members could not be loaded. <button type="button" className="btn-ghost control" onClick={() => setRetryMembers((value) => value + 1)}>Retry</button></div>
        ) : !members ? (
          <p className="status-message" role="status">Loading segment members…</p>
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Highest-risk segment members">
            <table className="table-modern">
              <thead><tr><th>Customer</th><th>Branch</th><th>Risk</th><th>Balance</th><th>Offer</th><th>Tokens</th><th></th></tr></thead>
              <tbody>
                {members.customers.map((m) => (
                  <tr key={m.customerId}>
                    <td className="text-white font-medium">{m.surname}</td>
                    <td className="text-gray-400">{m.branch}</td>
                    <td><RiskBadge level={m.churnRiskLevel}>{Math.round(m.churnRiskScore)}/100 {m.churnRiskLevel}</RiskBadge></td>
                    <td className="text-gray-300 tabular-nums">₹{Math.round(m.monetary).toLocaleString('en-IN')}</td>
                    <td className="text-gray-400 text-xs">{m.offerType}</td>
                    <td className="text-accent tabular-nums text-xs">{m.loyaltyTokens}</td>
                    <td><Link to={`/customers/${m.customerId}`} className="text-xs text-accent hover:underline">Profile</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Look up a customer offer">
        <form onSubmit={lookupOffer} className="flex gap-2 mb-4">
          <div className="relative min-w-0 flex-1 max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input className="input-field pl-8 py-2" aria-label="Customer ID" placeholder="Customer ID" value={customerId} onChange={(e) => setCustomerId(e.target.value)} />
          </div>
          <button type="submit" className="btn-primary px-5 text-sm">Lookup</button>
        </form>
        {error && <div className="px-3 py-2 rounded-lg bg-risk-critical/10 border border-risk-critical/20 text-red-300 text-sm">{error}</div>}
        {offer && (
          <div className=" grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 items-start rounded-lg bg-white/[0.03] border border-white/[0.06] p-4">
            <div className="w-11 h-11 rounded-lg bg-accent/10 border border-accent/20 flex items-center justify-center"><Coins size={18} className="text-accent" /></div>
            <div>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className="text-white font-semibold">{offer.segment}</span>
                <span className="badge bg-accent/15 text-accent">{offer.loyaltyTokens} tokens</span>
                <Link to={`/customers/${offer.customerId}`} className="text-link text-xs">Open customer profile</Link>
              </div>
              <div className="text-sm text-accent/90 font-medium mb-1">{offer.offer_type}</div>
              <p className="text-sm text-gray-400 leading-relaxed">{offer.message}</p>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
