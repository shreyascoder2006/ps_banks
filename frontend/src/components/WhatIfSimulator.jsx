import { ArrowRight, FlaskConical, RotateCcw } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { client } from '../api/client';
import { RiskBadge } from './Badge';
import { useDebounce } from '../lib/hooks';

const RISK_COLORS = { critical: '#ff8b9b', high: '#f6c578', medium: '#9fc4fa', low: '#6bdbad' };

function Toggle({ label, value, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(value)}
      onClick={() => onChange(value ? 0 : 1)}
      className="flex items-center justify-between w-full text-sm py-1.5"
    >
      <span className="text-gray-300">{label}</span>
      <span className={`w-9 h-5 rounded-full relative transition-colors ${value ? 'bg-accent' : 'bg-white/10'}`}>
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${value ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

function Slider({ label, value, min, max, step, format, onChange }) {
  return (
    <div className="py-1.5">
      <div className="flex justify-between text-sm mb-1">
        <span className="text-gray-300">{label}</span>
        <span className="text-white tabular-nums">{format(value)}</span>
      </div>
      <input aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-accent" />
    </div>
  );
}

function scenarioInputs(baseline) {
  return {
    is_active_member: baseline.isActiveMember ? 1 : 0,
    num_products: baseline.products.length,
    balance: baseline.balance,
    credit_score: baseline.creditScore,
    complaint_count: baseline.complaintCount ?? 0,
  };
}

export default function WhatIfSimulator({ customerId, baseline }) {
  const [state, setState] = useState(() => scenarioInputs(baseline));
  const [result, setResult] = useState(null);
  const [error, setError] = useState(false);
  const debounced = useDebounce(state, 250);

  useEffect(() => {
    const controller = new AbortController();
    client.post(`/customers/${customerId}/simulate`, debounced, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) { setResult(data); setError(false); }
    }).catch(() => {
      if (!controller.signal.aborted) { setResult(null); setError(true); }
    });
    return () => controller.abort();
  }, [debounced, customerId]);

  const reset = () => setState(scenarioInputs(baseline));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <FlaskConical size={13} className="text-accent" /> Recalculated by the Random Forest model
        </div>
        <button onClick={reset} className="text-xs text-gray-500 hover:text-accent flex items-center gap-1"><RotateCcw size={11} /> Reset</button>
      </div>

      {error && <p className="text-sm text-risk-critical" role="status">The scenario could not be calculated. Adjust an input or reset to try again.</p>}
      {result && (
        <div className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-3 flex items-center justify-between">
          <div className="text-center">
            <div className="text-xs text-gray-500">Now</div>
            <div className="text-lg font-semibold tabular-nums" style={{ color: RISK_COLORS[result.baselineLevel] }}>{result.baselineRisk}<span className="text-xs text-gray-400">/100</span></div>
          </div>
          <ArrowRight size={18} className="text-gray-600" />
          <div className="text-center">
            <div className="text-xs text-gray-500">If applied</div>
            <div className="text-lg font-semibold tabular-nums" style={{ color: RISK_COLORS[result.simulatedLevel] }}>{result.simulatedRisk}<span className="text-xs text-gray-400">/100</span></div>
          </div>
          <div className="text-center">
            <div className="text-xs text-gray-500">Change (points)</div>
            <div className={`text-xl font-bold tabular-nums ${result.delta < 0 ? 'text-risk-low' : result.delta > 0 ? 'text-risk-critical' : 'text-gray-400'}`}>
              {result.delta > 0 ? '+' : ''}{result.delta}
            </div>
          </div>
        </div>
      )}

      <Toggle label="Re-activate digital banking" value={state.is_active_member} onChange={(v) => setState({ ...state, is_active_member: v })} />
      <Slider label="Products held" value={state.num_products} min={1} max={4} step={1} format={(v) => v} onChange={(v) => setState({ ...state, num_products: v })} />
      <Slider label="Balance" value={state.balance} min={0} max={Math.max(250000, baseline.balance * 2)} step={5000} format={(v) => `₹${Math.round(v).toLocaleString('en-IN')}`} onChange={(v) => setState({ ...state, balance: v })} />
      <Slider label="Credit score" value={state.credit_score} min={350} max={850} step={5} format={(v) => v} onChange={(v) => setState({ ...state, credit_score: v })} />
      <Slider label="Complaints on file" value={state.complaint_count} min={0} max={Math.max(3, baseline.complaintCount ?? 0)} step={1} format={(v) => `${v} on file`} onChange={(v) => setState({ ...state, complaint_count: v })} />

      {result && result.simulatedLevel !== result.baselineLevel && (
        <div className="flex items-center gap-2 text-xs text-gray-400">
          Would move from <RiskBadge level={result.baselineLevel}>{result.baselineLevel}</RiskBadge> to <RiskBadge level={result.simulatedLevel}>{result.simulatedLevel}</RiskBadge>
        </div>
      )}
    </div>
  );
}
