import React from 'react';

/** One KPI. `live` adds the pulsing dot the landing page uses for figures that move in real time. */
export default function StatCard({ label, value, sub, tone, live = false }) {
  return (
    <div className="card stat-card">
      <p className="stat-label flex items-start justify-between gap-2">
        <span>{label}</span>
        {live && (
          <span className="relative mt-0.5 flex size-2 shrink-0" title="Updates live">
            <span className="absolute inline-flex size-full rounded-full bg-accent opacity-60 motion-safe:animate-ping" />
            <span className="relative inline-flex size-2 rounded-full bg-accent" />
          </span>
        )}
      </p>
      <p className={`stat-value ${tone === 'red' ? 'text-risk-critical' : ''}`}>{value}</p>
      {sub && <p className="stat-detail">{sub}</p>}
    </div>
  );
}
