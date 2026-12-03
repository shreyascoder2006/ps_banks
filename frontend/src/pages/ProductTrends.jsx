import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { client } from '../api/client';
import Card from '../components/Card';
import PageHeader from '../components/PageHeader';

const STATUS_META = {
  trending: { color: 'text-risk-low bg-risk-low/10 border-risk-low/20', Icon: ArrowUpRight },
  declining: { color: 'text-risk-critical bg-risk-critical/10 border-risk-critical/20', Icon: ArrowDownRight },
  stable: { color: 'text-risk-medium bg-risk-medium/10 border-risk-medium/20', Icon: Minus },
};

function Bar({ value, max }) {
  return (
    <div className="w-24 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
      <div className="h-full rounded-full bg-accent/70 transition-all duration-300" style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
    </div>
  );
}

export default function ProductTrends() {
  const [data, setData] = useState(null);
  const [maxTenure, setMaxTenure] = useState(3);
  const [geo, setGeo] = useState('');
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    client.get('/trends/products', { params: { max_tenure: maxTenure, geography: geo || undefined }, signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) { setData(data); setFailed(false); }
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [maxTenure, geo, retry]);

  const products = data?.products ?? [];
  const max = Math.max(1, ...products.map((p) => Math.max(p.adoption_rate_new_cohort, p.adoption_rate_established_cohort)));

  return (
    <div>
      <PageHeader
        title="Product Adoption"
        subtitle="Compare product adoption across newer and established customers."
      />

      <Card className="mb-4">
        <div className="grid sm:grid-cols-[minmax(0,1fr)_auto] gap-6 items-end">
          <div>
            <div className="flex justify-between text-sm mb-1">
              <span className="text-gray-300">"New" cohort = tenure ≤</span>
              <span className="text-white tabular-nums">{maxTenure} yr</span>
            </div>
            <input aria-label="Maximum tenure for newer customers" type="range" min={0} max={9} step={1} value={maxTenure} onChange={(e) => setMaxTenure(Number(e.target.value))} className="w-full accent-accent" />
            {data && (
              <div className="text-xs text-gray-500 mt-1">
                {data.cohorts.new.toLocaleString()} newer vs. {data.cohorts.established.toLocaleString()} established customers
              </div>
            )}
          </div>
          <div>
            <div className="text-sm text-gray-300 mb-1">Geography</div>
            <select className="input-field py-1.5 text-xs w-40" aria-label="Geography" value={geo} onChange={(e) => setGeo(e.target.value)}>
              <option value="">All</option>
              {(data?.geographies ?? []).map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>
        </div>
      </Card>

      <Card noPad>
        {failed && <div className="status-message flex flex-wrap items-center gap-3" role="status">Product adoption data could not be refreshed. <button type="button" className="btn-ghost control" onClick={() => setRetry((value) => value + 1)}>Retry</button></div>}
        {!data ? (
          !failed && <p className="status-message" role="status">Loading product adoption data…</p>
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Product adoption comparison">
            <table className="table-modern">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>New-cohort adoption</th>
                  <th>Established-cohort adoption</th>
                  <th>Trend score</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => {
                  const meta = STATUS_META[p.status];
                  const Icon = meta.Icon;
                  return (
                    <tr key={p.product}>
                      <td className="text-white font-medium capitalize">{p.product.replace('_', ' ')}</td>
                      <td><div className="flex items-center gap-2.5"><Bar value={p.adoption_rate_new_cohort} max={max} /><span className="text-gray-300 tabular-nums text-xs">{p.adoption_rate_new_cohort}%</span></div></td>
                      <td><div className="flex items-center gap-2.5"><Bar value={p.adoption_rate_established_cohort} max={max} /><span className="text-gray-300 tabular-nums text-xs">{p.adoption_rate_established_cohort}%</span></div></td>
                      <td className="text-gray-300 tabular-nums">{p.trend_score}</td>
                      <td><span className={`badge border ${meta.color}`}><Icon size={12} /> {p.status}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
