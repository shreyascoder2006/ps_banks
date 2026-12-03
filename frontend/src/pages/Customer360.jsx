import { ArrowLeft, ShieldAlert } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { client } from '../api/client';
import { RiskBadge } from '../components/Badge';
import Card from '../components/Card';
import OutreachPanel from '../components/OutreachPanel';
import PageHeader from '../components/PageHeader';
import StatCard from '../components/StatCard';
import WhatIfSimulator from '../components/WhatIfSimulator';
import ExplainBars from '../components/ExplainBars';
import { useToast } from '../components/Toast';
import { useEvent } from '../lib/realtime';

function Field({ label, value }) {
  return (
    <div>
      <div className="text-xs text-gray-500">{label}</div>
      <div className="text-sm text-gray-200 mt-0.5">{value}</div>
    </div>
  );
}

const OUTCOME_STYLES = {
  retained: 'bg-risk-low/15 text-risk-low',
  churned: 'bg-risk-critical/15 text-risk-critical',
  no_response: 'bg-gray-500/15 text-gray-400',
};

export default function Customer360() {
  const { id } = useParams();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const request = useRef(null);

  const load = () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    client.get(`/customers/${id}/360`, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) { setData(data); setError(''); }
    }).catch(() => {
      if (!controller.signal.aborted) setError('The customer profile could not be loaded.');
    });
  };

  useEffect(() => {
    setError('');
    load();
    return () => request.current?.abort();
  }, [id]);
  useEvent((event) => String(event.ref?.customerId) === id || event.type === 'model_retrained', load);

  if (error || String(data?.customerId) !== id) return (
    <>
      <PageHeader title="Customer Profile" />
      <p className="status-message" role="status">{error || 'Loading customer profile…'}</p>
      {error && <button type="button" className="btn-ghost control" onClick={load}>Retry</button>}
    </>
  );

  return (
    <div>
      <Link to="/pulse" className="flex items-center gap-1 text-xs text-gray-500 hover:text-accent mb-3">
        <ArrowLeft size={13} aria-hidden="true" /> Customer Retention
      </Link>
      <PageHeader
        title={`${data.surname} · ${data.accountNo}`}
        subtitle={`${data.branch} · ${data.segment.replace('_', ' ')} · ${data.geography} · joined ${new Date().getFullYear() - data.tenure}`}
        action={<span><RiskBadge level={data.churnRiskLevel}>{data.churnRiskScore.toFixed(1)}/100 {data.churnRiskLevel}</RiskBadge></span>}
      />

      <div className="metrics-grid gap-4 mb-6">
        <StatCard label="Balance" value={`₹${data.balance.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`} />
        <StatCard label="Credit score" value={data.creditScore} tone={data.creditScore < 600 ? 'red' : 'blue'} />
        <StatCard label="RFM segment" value={data.rfm.segment} sub={`${data.rfm.loyaltyTokens} loyalty tokens`} />
        <StatCard label="Open complaints" value={data.complaints.filter((c) => c.status !== 'resolved').length} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Card title="Profile">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Field label="Age" value={data.age} />
              <Field label="Tenure" value={`${data.tenure} yrs`} />
              <Field label="Active member" value={data.isActiveMember ? 'Yes' : 'No'} />
              <Field label="Products" value={data.products.map((p) => p.replace('_', ' ')).join(', ')} />
              <Field label="Last active (proxy)" value={`${data.lastActiveDaysProxy} days ago`} />
              <Field label="Estimated salary" value={`₹${Math.round(data.estimatedSalary).toLocaleString('en-IN')}`} />
            </div>
          </Card>

          <Card title="Why this risk score">
            <ul className="space-y-1.5">
              {data.churnDrivers.map((d, i) => (
                <li key={i} className="text-sm text-gray-300 flex gap-2 items-start">
                  <ShieldAlert size={14} className="text-risk-high mt-0.5 shrink-0" /> {d}
                </li>
              ))}
            </ul>
            <div className="mt-3 rounded-lg bg-accent/[0.06] border border-accent/10 px-3 py-2 text-sm">
              <span className="text-accent/70 text-xs font-semibold">Recommended action</span>
              <div className="text-white">{data.recommendedAction}</div>
            </div>
            <div className="mt-4 pt-4 border-t border-white/[0.06]">
              <ExplainBars customerId={data.customerId} />
            </div>
          </Card>

          <Card title={`Complaint history (${data.complaints.length})`} noPad>
            {data.complaints.length === 0 ? (
              <p className="p-5 text-sm text-gray-500">No complaints on file.</p>
            ) : (
              <div className="table-scroll" tabIndex={0} role="region" aria-label="Customer history"><table className="table-modern min-w-[530px]">
                <thead><tr><th>ID</th><th>Subject</th><th>Severity</th><th>Status</th><th>Logged</th></tr></thead>
                <tbody>
                  {data.complaints.map((c) => (
                    <tr key={c.id}>
                      <td className="font-mono text-xs text-gray-500">{c.id}</td>
                      <td className="text-white">{c.subject}</td>
                      <td><RiskBadge level={c.severity}>{c.severity}</RiskBadge></td>
                      <td className="text-gray-400 capitalize">{c.status.replace('_', ' ')}</td>
                      <td className="text-gray-500 text-xs">{new Date(c.timestamp).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </Card>

          <Card title={`Follow-up history (${data.outreach.length})`} noPad>
            {data.outreach.length === 0 ? (
              <p className="p-5 text-sm text-gray-500">No follow-ups logged.</p>
            ) : (
              <div className="table-scroll" tabIndex={0} role="region" aria-label="Customer history"><table className="table-modern min-w-[530px]">
                <thead><tr><th>#</th><th>Channel</th><th>Offer</th><th>Risk at time of follow-up</th><th>Outcome</th><th>When</th></tr></thead>
                <tbody>
                  {data.outreach.map((a) => (
                    <tr key={a.id}>
                      <td className="text-gray-500">{a.id}</td>
                      <td className="text-white">{a.channelLabel}</td>
                      <td className="text-gray-400 text-xs">{a.offerType}</td>
                      <td className="tabular-nums text-gray-300">{a.riskScoreAtTrigger.toFixed(0)}/100</td>
                      <td>{a.outcome ? <span className={`badge ${OUTCOME_STYLES[a.outcome]}`}>{a.outcome.replace('_', ' ')}</span> : <span className="text-gray-500 text-xs">pending</span>}</td>
                      <td className="text-gray-500 text-xs">{new Date(a.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card title="Test a retention scenario">
            <WhatIfSimulator key={data.customerId} customerId={data.customerId} baseline={data} />
          </Card>
          <Card title="Current offer">
            <div className="text-sm text-accent font-medium mb-1">{data.offer.offer_type}</div>
            <p className="text-sm text-gray-400 leading-relaxed">{data.offer.message}</p>
          </Card>
          <Card title="Follow-up">
            <OutreachPanel
              customerId={data.customerId}
              onTriggered={(r) => { load(); toast(`Follow-up #${r.action.id} logged via ${r.action.channelLabel}.`, 'success'); }}
            />
          </Card>
          <Link to="/complaints" className="block text-xs text-accent hover:underline">Open complaints</Link>
        </div>
      </div>
    </div>
  );
}
