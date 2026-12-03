import React from 'react';

const LEVELS = [
  { key: 'critical', label: 'Critical', fill: 'bg-risk-critical' },
  { key: 'high', label: 'High', fill: 'bg-risk-high' },
  { key: 'medium', label: 'Medium', fill: 'bg-risk-medium' },
  { key: 'low', label: 'Low', fill: 'bg-risk-low' },
];

export default function RiskBreakdown({ counts, total }) {
  return (
    <dl className="grid gap-4">
      {LEVELS.map(({ key, label, fill }) => {
        const count = counts[key] ?? 0;
        const share = total ? 100 * count / total : 0;
        return (
          <div key={key}>
            <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
              <dt className="font-medium">{label}</dt>
              <dd className="text-gray-300 tabular-nums">
                {count.toLocaleString('en-IN')} <span className="ml-1 text-xs text-gray-500">({share.toFixed(1)}%)</span>
              </dd>
            </div>
            <div className="h-1.5 overflow-hidden rounded-sm bg-white/10" aria-hidden="true">
              <div className={`h-full ${fill}`} style={{ width: `${share}%` }} />
            </div>
          </div>
        );
      })}
    </dl>
  );
}
