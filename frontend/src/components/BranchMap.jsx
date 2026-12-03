import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { client } from '../api/client';
import { useEvent } from '../lib/realtime';

const BRANCH_GEO = {
  'Mumbai Main': [72.8777, 19.076],
  'Delhi Connaught': [77.2167, 28.6315],
  'Bangalore MG Road': [77.6069, 12.9752],
  'Chennai Anna Nagar': [80.2101, 13.085],
  'Pune FC Road': [73.8413, 18.5236],
  'Hyderabad Banjara Hills': [78.4482, 17.4126],
  'Kolkata Park Street': [88.352, 22.5532],
};

const W = 520, H = 560;
const LON = [68, 97.5], LAT = [6, 37.5];
const proj = ([lon, lat]) => {
  const x = ((lon - LON[0]) / (LON[1] - LON[0])) * W;
  const merc = (v) => Math.log(Math.tan(Math.PI / 4 + (v * Math.PI) / 360));
  const y = H - ((merc(lat) - merc(LAT[0])) / (merc(LAT[1]) - merc(LAT[0]))) * H;
  return [x, y];
};

export default function BranchMap() {
  const [rings, setRings] = useState(null);
  const [branches, setBranches] = useState([]);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    fetch('/india-outline.json').then((r) => r.json()).then((d) => setRings(d.rings)).catch(() => setRings([]));
    client.get('/customers/branches').then((res) => { setBranches(res.data.branches); setLoadError(false); }).catch(() => setLoadError(true));
  }, []);

  useEvent(['risk_changed', 'balance_moved', 'complaint_logged', 'outreach_triggered'], (e) => {
    const branch = e.ref?.branch;
    if (!branch) return;
    client.get('/customers/branches').then((res) => { setBranches(res.data.branches); setLoadError(false); }).catch(() => setLoadError(true));
  });

  const paths = useMemo(() => (rings || []).map((ring) => 'M' + ring.map((pt) => proj(pt).map((v) => v.toFixed(1)).join(',')).join('L') + 'Z'), [rings]);
  const maxBal = Math.max(1, ...branches.map((b) => b.balance));

  return (
    <div className="relative">
      {rings?.length > 0 && <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true" className="mx-auto mb-2 h-44 w-full">
        {paths.map((d, i) => <path key={i} d={d} fill="rgba(142,216,255,0.05)" stroke="rgba(142,216,255,0.35)" strokeWidth="1" />)}
        {branches.map((b) => {
          const geo = BRANCH_GEO[b.branch];
          if (!geo) return null;
          const [x, y] = proj(geo);
          const r = 6 + 16 * Math.sqrt(b.balance / maxBal);
          const riskColor = b.avg_risk >= 45 ? '#ff8b9b' : b.avg_risk >= 38 ? '#f6c578' : '#6bdbad';
          return (
            <g key={b.branch}>
              <circle cx={x} cy={y} r={r} fill={riskColor} fillOpacity="0.22" stroke={riskColor} strokeWidth="1.5" />
              <circle cx={x} cy={y} r="3" fill="#fff" />
            </g>
          );
        })}
      </svg>}
      {loadError && <p className="text-sm text-gray-400" role="status">Branch figures are unavailable.</p>}
      <ul className="divide-y divide-surface-edge">
        {branches.map((branch) => (
          <li key={branch.branch} className="flex flex-wrap items-baseline justify-between gap-x-2 py-2">
            <Link className="text-link text-xs" to={`/pulse?branch=${encodeURIComponent(branch.branch)}`}>{branch.branch}</Link>
            <span className="text-xs tabular-nums text-gray-400">{branch.critical} critical</span>
          </li>
        ))}
      </ul>
      {rings?.length > 0 && <p className="mt-2 text-xs text-gray-400">Circle size reflects balances.</p>}
    </div>
  );
}
