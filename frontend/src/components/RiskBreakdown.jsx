import React from 'react';
import RunCampaignButton from './RunCampaign';

const LEVELS = [
  { key: 'critical', label: 'Critical', fill: 'bg-risk-critical' },
  { key: 'high', label: 'High', fill: 'bg-risk-high' },
  { key: 'medium', label: 'Medium', fill: 'bg-risk-medium' },
  { key: 'low', label: 'Low', fill: 'bg-risk-low' },
];

export default function RiskBreakdown({ counts, total, campaign = false }) {
  return (
    <dl className="grid gap-4">
      {LEVELS.map(({ key, label, fill }) => {
        const count = counts[key] ?? 0;
        const share = total ? 100 * count / total : 0;
        return (
          <div key={key}>
            <div className="mb-1.5 flex items-start justify-between gap-2 text-sm">
              <dt className="font-medium">{label}</dt>
              <dd className="flex flex-wrap items-center justify-end gap-x-3 gap-y-0.5 text-gray-300">
                <span className="whitespace-nowrap tabular-nums">
                  {count.toLocaleString('en-IN')} <span className="ml-1 text-xs text-gray-500">({share.toFixed(1)}%)</span>
                </span>
                {campaign && count > 0 && (
                  <RunCampaignButton variant="link" className="whitespace-nowrap" audience={{ riskLevels: [key] }} label={`${label} risk customers`}>
                    Run campaign
                  </RunCampaignButton>
                )}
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
