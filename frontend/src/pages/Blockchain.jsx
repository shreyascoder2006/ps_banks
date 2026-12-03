import { RefreshCw } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { client } from '../api/client';
import { auditStatusLabel } from '../lib/auditStatus';
import { useEvent } from '../lib/realtime';
import BlockStrip from '../components/BlockStrip';
import Card from '../components/Card';
import PageHeader from '../components/PageHeader';

const TYPES = {
  churn_intervention: 'Retention action',
  outreach_triggered: 'Follow-up',
  complaint_resolved: 'Complaint resolved',
  regulatory_report: 'Complaint report',
};

export default function Blockchain() {
  const [description, setDescription] = useState('');
  const [payload, setPayload] = useState('');
  const [result, setResult] = useState(null);
  const [records, setRecords] = useState(null);
  const [blocks, setBlocks] = useState(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEvent('audit', () => setRefresh((value) => value + 1));

  useEffect(() => {
    const controller = new AbortController();
    for (const [path, limit, setter] of [
      ['/blockchain/audit/records', 20, setRecords],
      ['/blockchain/blocks', 14, setBlocks],
    ]) {
      client.get(path, { params: { limit }, signal: controller.signal }).then(({ data }) => {
        if (!controller.signal.aborted) setter(data);
      }).catch(() => {
        if (!controller.signal.aborted) setter({ status: 'error' });
      });
    }
    return () => controller.abort();
  }, [refresh]);

  const store = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const { data } = await client.post('/blockchain/audit', { record_type: 'churn_intervention', description, payload });
      setResult(data);
      setRefresh((value) => value + 1);
    } catch {
      setResult({ status: 'failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Audit Trail" subtitle="Audit records store a digital fingerprint so the original details can be checked later." action={
        <button type="button" className="btn-ghost control" onClick={() => setRefresh((value) => value + 1)}><RefreshCw size={14} aria-hidden="true" />Refresh</button>
      } />
      <div className="grid gap-4">
        <Card title="Audit chain">
          {blocks?.status === 'ok' ? <BlockStrip data={blocks} /> : (
            <div role="status">
              <p className="font-semibold">{blocks ? auditStatusLabel(blocks.status) : 'Checking connection…'}</p>
              {blocks?.status === 'not_configured' && <p className="mt-1 text-sm text-gray-400">Set up the local demo chain to store and verify audit records.</p>}
            </div>
          )}
        </Card>

        <Card title="Audit records" noPad>
          {records?.status === 'ok' && records.records.length ? (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Audit records">
              <table className="table-modern min-w-[560px]">
                <thead><tr><th scope="col">Record</th><th scope="col">Type</th><th scope="col">Description</th><th scope="col">Fingerprint</th><th scope="col">Recorded</th></tr></thead>
                <tbody>{records.records.map((record) => (
                  <tr key={record.index}>
                    <td className="tabular-nums text-gray-400">{record.index}</td>
                    <td>{TYPES[record.record_type] || record.record_type.replaceAll('_', ' ')}</td>
                    <td>{record.description}</td>
                    <td className="font-mono text-xs text-gray-400" title={record.record_hash}>{record.record_hash.slice(0, 10)}…{record.record_hash.slice(-6)}</td>
                    <td className="whitespace-nowrap text-xs text-gray-400">{new Date(record.timestamp * 1000).toLocaleString()}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="status-message" role="status">{!records ? 'Loading audit records…' : records.status === 'ok' ? 'No audit records yet.' : 'Records are unavailable until the audit chain is connected.'}</p>}
        </Card>

        <Card title="Add an audit record">
          <form onSubmit={store} className="grid max-w-2xl gap-3">
            <label className="grid gap-1.5 text-sm font-semibold">Description
              <input className="input-field py-2" value={description} onChange={(event) => setDescription(event.target.value)} required />
            </label>
            <label className="grid gap-1.5 text-sm font-semibold">Details to fingerprint
              <textarea className="input-field min-h-24 resize-y py-2 font-normal" value={payload} onChange={(event) => setPayload(event.target.value)} />
            </label>
            <button type="submit" className="btn-primary control justify-self-start" disabled={busy || !description.trim() || blocks?.status !== 'ok'}>{busy ? 'Saving…' : 'Save audit record'}</button>
          </form>
          {result && (
            <div className="mt-4 border-t border-surface-edge pt-4" role="status">
              <p className="text-sm font-semibold">{auditStatusLabel(result.status)}</p>
              {result.record_hash && <p className="mt-1 break-all font-mono text-xs text-gray-400">{result.record_hash}</p>}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
