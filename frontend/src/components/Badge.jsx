import React from 'react';

const RISK_STYLES = {
  critical: 'bg-risk-critical/15 text-risk-critical border-risk-critical/20',
  high: 'bg-risk-high/15 text-risk-high border-risk-high/20',
  medium: 'bg-risk-medium/15 text-risk-medium border-risk-medium/20',
  low: 'bg-risk-low/15 text-risk-low border-risk-low/20',
};

export function RiskBadge({ level, children }) {
  return (
    <span className={`badge border ${RISK_STYLES[level] || RISK_STYLES.medium}`}>
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function Spinner({ size = 16, className = 'text-accent' }) {
  return (
    <svg
      aria-hidden="true"
      className={`animate-spin ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
    >
      <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

const SOURCES = {
  live: 'Live data',
  fallback: 'Fallback',
  supplied: 'Provided headlines',
  authored: 'Reference text',
  'authored-guide': 'Branch procedure',
  'same-language': 'Original language',
  'rule-based': 'Rule-based',
  template: 'Template',
  groq: 'Groq',
  gemini: 'Gemini',
};

export function SourceTag({ source }) {
  if (!source) return null;
  const isFallback = source.startsWith('fallback');
  return <span className={`badge ${isFallback ? 'bg-risk-high/10 text-risk-high' : 'bg-white/10 text-gray-300'}`}>
    {SOURCES[source] || (isFallback ? 'Fallback' : source.replaceAll('-', ' '))}
  </span>;
}
