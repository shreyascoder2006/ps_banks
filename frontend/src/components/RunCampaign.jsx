import { AlertTriangle, ArrowRight, Send, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { client } from '../api/client';
import { Spinner } from './Badge';
import { useToast } from './Toast';

/**
 * "Run campaign" for any group of customers shown on screen.
 *
 * `audience` describes the group with the same filters the page uses:
 *   { rfmSegment, riskLevels: [...], wealthSegment, branch, q }   (all optional)
 *
 * Clicking opens a confirmation (exact size, sample, whether e-mail addresses are
 * real) and then hands the group to the Email Sequencing module and redirects the
 * browser there. The backend does the hand-off (POST /campaigns/launch).
 */
export default function RunCampaignButton({ audience, label, variant = 'primary', className = '', children }) {
  const [open, setOpen] = useState(false);
  const body = toBody(audience, label);

  const base = {
    primary: 'btn-primary px-3.5 py-1.5 text-xs inline-flex items-center gap-1.5',
    ghost: 'btn-ghost px-3 py-1.5 text-xs inline-flex items-center gap-1.5',
    link: 'text-xs text-gold hover:underline inline-flex items-center gap-1',
  }[variant];

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${base} ${className}`} data-run-campaign>
        <Send size={variant === 'link' ? 11 : 13} />
        {children ?? 'Run campaign'}
      </button>
      {open && <CampaignModal body={body} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Drop empty filters so the API only sees what the user actually selected. */
function toBody(audience = {}, label) {
  const body = {};
  if (audience.rfmSegment) body.rfmSegment = audience.rfmSegment;
  if (audience.wealthSegment) body.wealthSegment = audience.wealthSegment;
  if (audience.riskLevels?.length) body.riskLevels = audience.riskLevels;
  if (audience.branch) body.branch = audience.branch;
  if (audience.q) body.q = audience.q;
  if (label) body.label = label;
  return body;
}

function CampaignModal({ body, onClose }) {
  const toast = useToast();
  const [preview, setPreview] = useState(null);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    let alive = true;
    client.post('/campaigns/preview', body)
      .then((res) => alive && setPreview(res.data))
      .catch((err) => alive && setError(err.response?.data?.detail || 'Could not load this group.'));
    client.get('/campaigns/status').then((res) => alive && setStatus(res.data)).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !launching) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [launching, onClose]);

  const launch = async () => {
    setLaunching(true);
    setError('');
    try {
      const res = await client.post('/campaigns/launch', body);
      toast(`Audience of ${res.data.count.toLocaleString()} sent to Email Sequencing`, 'success');
      window.location.assign(res.data.redirectUrl); // leave the console for the sequencing module
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not start the campaign.');
      setLaunching(false);
    }
  };

  const unreachable = status && !status.reachable;
  const placeholders = preview && preview.emailSource !== 'dataset';
  const canLaunch = preview && preview.count > 0 && !unreachable && !launching;

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !launching) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-label="Run campaign"
    >
      <div className="card w-full max-w-lg p-6 fade-in shadow-glow">
        <div className="flex items-start justify-between mb-4">
          <div>
            <div className="kicker">Run campaign</div>
            <h2 className="text-lg font-bold text-white mt-1">{preview ? preview.label : 'Loading group…'}</h2>
          </div>
          <button onClick={onClose} disabled={launching} className="text-gray-500 hover:text-white"><X size={16} /></button>
        </div>

        {!preview && !error && <div className="skeleton h-24" />}

        {preview && (
          <>
            <div className="flex items-baseline gap-2 mb-3">
              <span className="text-3xl font-bold text-white tabular-nums" data-campaign-count>{preview.count.toLocaleString()}</span>
              <span className="text-sm text-gray-400">customers will be sent to Email Sequencing as a new audience</span>
            </div>

            {preview.sample.length > 0 && (
              <div className="rounded-lg border border-white/[0.06] overflow-hidden mb-3">
                <table className="table-modern">
                  <thead><tr><th>Customer</th><th>Email</th><th>Segment</th></tr></thead>
                  <tbody>
                    {preview.sample.map((s) => (
                      <tr key={s.customerId}>
                        <td className="text-white">{s.surname}</td>
                        <td className="text-gray-400 text-xs font-mono">{s.email}</td>
                        <td className="text-gray-400 text-xs">{s.segment}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {preview.count > preview.sample.length && (
                  <div className="text-[11px] text-gray-500 px-3 py-2">…and {(preview.count - preview.sample.length).toLocaleString()} more, highest churn risk first</div>
                )}
              </div>
            )}

            {placeholders && (
              <Callout tone="amber">
                {preview.emailSource === 'mixed' ? 'Some customers have' : 'The customer dataset has'} no email address, so placeholder
                addresses (<code>customer-&lt;id&gt;@{preview.emailDomain}</code>) are used. They can’t receive mail. To send for real,
                add <code>backend/data/customer_emails.csv</code> (<code>CustomerId,Email</code>).
              </Callout>
            )}
          </>
        )}

        {unreachable && (
          <Callout tone="red">
            The Email Sequencing module isn’t reachable at <code>{status.apiUrl}</code>. Start it first (see the README, “Email Sequencing module”).
          </Callout>
        )}
        {error && <Callout tone="red">{error}</Callout>}

        <div className="flex items-center justify-end gap-2 mt-5">
          <button onClick={onClose} disabled={launching} className="btn-ghost px-4 py-2 text-sm">Cancel</button>
          <button onClick={launch} disabled={!canLaunch} className="btn-primary px-4 py-2 text-sm inline-flex items-center gap-1.5" data-campaign-launch>
            {launching ? <Spinner size={13} className="text-navy-dark" /> : <ArrowRight size={14} />}
            {launching ? 'Sending to Email Sequencing…' : 'Run campaign'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Callout({ tone, children }) {
  const cls = tone === 'red'
    ? 'border-risk-critical/30 bg-risk-critical/[0.06] text-risk-critical'
    : 'border-gold/30 bg-gold/[0.06] text-gold';
  return (
    <div className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs mb-2 ${cls}`}>
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      <div className="text-gray-300 leading-relaxed [&_code]:text-gray-100 [&_code]:font-mono">{children}</div>
    </div>
  );
}
