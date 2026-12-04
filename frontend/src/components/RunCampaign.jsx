import { AlertTriangle, ArrowRight, RefreshCw, Send } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { client } from '../api/client';
import { Spinner } from './Badge';
import Modal from './Modal';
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
    primary: 'btn-primary control',
    ghost: 'btn-ghost control',
    link: 'text-link inline-flex items-center gap-1 text-xs',
  }[variant];

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${base} ${className}`} data-run-campaign>
        <Send size={variant === 'link' ? 11 : 13} aria-hidden="true" />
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
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Is the Email Sequencing module running? Re-checked every few seconds while it
  // isn't, so the button enables itself as soon as the user starts it.
  const [checking, setChecking] = useState(false);
  const checkStatus = useCallback(() => {
    setChecking(true);
    return client.get('/campaigns/status', { cache: false })
      .then((res) => setStatus(res.data))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);
  useEffect(() => { checkStatus(); }, [checkStatus]);
  const notReady = status && !status.ready;
  useEffect(() => {
    if (!notReady) return undefined;
    const id = setInterval(checkStatus, 4000);
    return () => clearInterval(id);
  }, [notReady, checkStatus]);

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

  const unreachable = status && !status.ready;
  const placeholders = preview && preview.emailSource !== 'dataset';
  const canLaunch = preview && preview.count > 0 && !unreachable && !launching;

  return (
    <Modal title={preview ? preview.label : 'Loading group…'} onClose={onClose}>
      {!preview && !error && <div className="skeleton h-24" />}

      {preview && (
        <>
          <p className="mb-3 flex flex-wrap items-baseline gap-x-2 text-sm text-gray-400">
            <span className="text-3xl font-semibold tabular-nums text-white" data-campaign-count>{preview.count.toLocaleString()}</span>
            customers will be sent to Email Sequencing as a new audience
          </p>

          {preview.sample.length > 0 && (
            <div className="mb-3 overflow-hidden rounded-xl border border-surface-edge">
              <div className="table-scroll" tabIndex={0} role="region" aria-label="Sample of the group">
                <table className="table-modern">
                  <thead><tr><th scope="col">Customer</th><th scope="col">Email</th><th scope="col">Segment</th></tr></thead>
                  <tbody>
                    {preview.sample.map((s) => (
                      <tr key={s.customerId}>
                        <td className="text-white">{s.surname}</td>
                        <td className="font-mono text-xs text-gray-400">{s.email}</td>
                        <td className="text-xs text-gray-400">{s.segment}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.count > preview.sample.length && (
                <div className="px-3 py-2 text-xs text-gray-500">…and {(preview.count - preview.sample.length).toLocaleString()} more, highest churn risk first</div>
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
          <p className="font-semibold text-white">
            {status.reachable
              ? <>The Email Sequencing web app isn’t running at <code>{status.appUrl}</code>.</>
              : <>The Email Sequencing module isn’t running (<code>{status.apiUrl}</code> doesn’t answer).</>}
          </p>
          <p className="mt-1.5">Start it, then this dialog unlocks by itself:</p>
          <pre className="mt-1.5 max-w-full overflow-x-auto whitespace-pre rounded bg-canvas px-3 py-2 font-mono text-[11px] leading-relaxed text-gray-300">{(status.startCommands || ['cd email_seq', 'npm run dev']).join('\n')}</pre>
          <button type="button" onClick={checkStatus} disabled={checking} className="text-link mt-2 inline-flex items-center gap-1.5 text-xs">
            {checking ? <Spinner size={11} /> : <RefreshCw size={11} aria-hidden="true" />}
            {checking ? 'Checking…' : 'Check again'}
          </button>
        </Callout>
      )}
      {error && <Callout tone="red">{error}</Callout>}

      <div className="mt-5 flex items-center justify-end gap-2">
        <button type="button" onClick={onClose} disabled={launching} className="btn-ghost control">Cancel</button>
        <button type="button" onClick={launch} disabled={!canLaunch} className="btn-primary control" data-campaign-launch>
          {launching ? <Spinner size={13} className="text-canvas" /> : <ArrowRight size={14} aria-hidden="true" />}
          {launching ? 'Sending to Email Sequencing…' : 'Run campaign'}
        </button>
      </div>
    </Modal>
  );
}

function Callout({ tone, children }) {
  const cls = tone === 'red'
    ? 'border-risk-critical/40 bg-risk-critical/10 text-risk-critical'
    : 'border-risk-high/40 bg-risk-high/10 text-risk-high';
  return (
    <div className={`mb-2 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${cls}`} role="status">
      <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 leading-relaxed text-gray-300 [&_code]:break-words [&_code]:font-mono [&_code]:text-white">{children}</div>
    </div>
  );
}
