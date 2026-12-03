import React from 'react';

export default function StatCard({ label, value, sub, tone }) {
  return (
    <div className="card stat-card">
      <p className="stat-label">{label}</p>
      <p className={`stat-value ${tone === 'red' ? 'text-risk-critical' : ''}`}>{value}</p>
      {sub && <p className="stat-detail">{sub}</p>}
    </div>
  );
}
