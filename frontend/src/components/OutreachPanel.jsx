import React, { useId, useState } from 'react';
import { client } from '../api/client';
import { auditStatusLabel } from '../lib/auditStatus';
import { SourceTag } from './Badge';

const CHANNELS = [
  ['rm_visit', 'Relationship manager visit'],
  ['call', 'Call'],
  ['email', 'Email'],
  ['sms', 'SMS'],
  ['in_app', 'In-app message'],
];

export default function OutreachPanel({ customerId, onTriggered }) {
  const [recommendation, setRecommendation] = useState(null);
  const [channel, setChannel] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const messageId = useId();

  const recommend = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await client.get(`/outreach/recommend/${customerId}`);
      setRecommendation(data);
      setChannel(data.channel);
      setMessage(data.message);
    } catch {
      setError('A follow-up suggestion could not be loaded. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const log = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await client.post('/outreach/trigger', { customer_id: customerId, channel, message });
      setResult(data);
      onTriggered?.(data);
    } catch {
      setError('The follow-up could not be logged. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-3">
      {!recommendation ? (
        <button type="button" onClick={recommend} disabled={busy} className="btn-ghost control justify-self-start">
          {busy ? 'Loading suggestion…' : 'Suggest a follow-up'}
        </button>
      ) : (
        <>
          <div>
            <h4 className="mb-1 text-sm font-semibold">Why this channel</h4>
            <ul className="list-disc space-y-1 pl-4 text-sm text-gray-300">
              {recommendation.reasons.map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          </div>
          <label className="grid gap-1 text-sm font-semibold">Contact channel
            <select className="input-field py-1.5 font-normal" value={channel} onChange={(event) => setChannel(event.target.value)} disabled={busy || !!result}>
              {CHANNELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <div>
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <label htmlFor={messageId} className="text-sm font-semibold">Follow-up notes</label>
              <SourceTag source={recommendation.messageSource} />
            </div>
            <textarea id={messageId} className="input-field min-h-28 resize-y py-2 leading-relaxed" value={message} onChange={(event) => setMessage(event.target.value)} disabled={busy || !!result} />
            <p className="mt-1 text-xs text-gray-400">Offer · {recommendation.offerType}</p>
          </div>
          {result ? (
            <div className="rounded-xl border border-surface-edge px-3 py-2 text-sm" role="status">
              <p className="font-semibold">Follow-up #{result.action.id} logged.</p>
              <p className="mt-1 text-xs text-gray-400">{auditStatusLabel(result.audit?.status)}</p>
              {result.audit?.tx_hash && <p className="mt-1 break-all font-mono text-xs text-gray-400">{result.audit.tx_hash}</p>}
            </div>
          ) : (
            <div>
              <button type="button" onClick={log} disabled={busy} className="btn-primary control">{busy ? 'Logging…' : 'Log follow-up'}</button>
              <p className="mt-1.5 text-xs text-gray-400">This saves the action in the follow-up log.</p>
            </div>
          )}
        </>
      )}
      {error && <p className="text-sm text-risk-critical" role="alert">{error}</p>}
    </div>
  );
}
