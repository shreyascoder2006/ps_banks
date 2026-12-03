import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { client } from '../api/client';
import { RiskBadge } from '../components/Badge';
import Card from '../components/Card';
import Modal from '../components/Modal';
import OutreachPanel from '../components/OutreachPanel';
import PageHeader from '../components/PageHeader';
import RiskBreakdown from '../components/RiskBreakdown';
import RunCampaignButton from '../components/RunCampaign';
import StatCard from '../components/StatCard';
import { useDebounce } from '../lib/hooks';
import { useEvent } from '../lib/realtime';

const RISK_FILTERS = ['', 'critical', 'high', 'medium', 'low'];
const PAGE_SIZE = 25;
const EVENTS = ['risk_changed', 'balance_moved', 'model_retrained', 'outreach_triggered', 'outreach_outcome'];
const FEATURE_LABELS = {
  CreditScore: 'Credit score',
  Age: 'Age',
  Tenure: 'Tenure',
  Balance: 'Balance',
  'Num Of Products': 'Products held',
  'Has Credit Card': 'Has credit card',
  'Is Active Member': 'Active member',
  'Estimated Salary': 'Estimated salary',
  Geography_enc: 'Geography',
  Gender_enc: 'Gender',
  complaint_count: 'Complaints',
  outreach_count: 'Follow-ups',
};

function ModelPerformance({ data }) {
  const { metrics } = data;
  const features = Object.entries(data.feature_importances).sort((a, b) => b[1] - a[1]);
  const maxImportance = Math.max(...features.map(([, score]) => score), 0);
  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div>
        <h3 className="text-base font-semibold">Random Forest</h3>
        <p className="mt-1 text-sm text-gray-400">Trained on the labelled bank churn dataset. Performance is measured on the held-out test set.</p>
        <dl className="mt-5 grid grid-cols-2 gap-4 text-sm">
          <div><dt className="text-gray-400">ROC AUC</dt><dd className="stat-value">{metrics.auc.toFixed(3)}</dd></div>
          <div><dt className="text-gray-400">Accuracy</dt><dd className="stat-value">{(metrics.accuracy * 100).toFixed(1)}%</dd></div>
          <div><dt className="text-gray-400">Training records</dt><dd className="text-lg font-semibold tabular-nums">{metrics.n_train.toLocaleString('en-IN')}</dd></div>
          <div><dt className="text-gray-400">Test records</dt><dd className="text-lg font-semibold tabular-nums">{metrics.n_test.toLocaleString('en-IN')}</dd></div>
        </dl>
      </div>
      <div>
        <h3 className="mb-3 text-sm font-semibold">Feature importance</h3>
        <dl className="grid gap-2.5">
          {features.map(([name, score]) => (
            <div key={name} className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_3.4rem] items-center gap-2">
              <dt className="text-xs text-gray-300">{FEATURE_LABELS[name] || name}</dt>
              <dd className="col-span-2 grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-2 text-right text-xs tabular-nums text-gray-400">
                <span className="h-1.5 overflow-hidden rounded-sm bg-white/10" aria-hidden="true">
                  <span className="block h-full bg-accent" style={{ width: `${maxImportance ? 100 * score / maxImportance : 0}%` }} />
                </span>
                {(score * 100).toFixed(1)}%
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function RetentionAnalytics() {
  const [results, setResults] = useState({});
  const [refresh, setRefresh] = useState(0);
  useEvent(EVENTS, () => setRefresh((value) => value + 1));

  useEffect(() => {
    const controller = new AbortController();
    for (const [key, path] of [
      ['customers', '/customers/stats'],
      ['model', '/customers/model/metrics'],
      ['outcomes', '/outreach/effectiveness'],
    ]) {
      client.get(path, { signal: controller.signal }).then(({ data }) => {
        if (!controller.signal.aborted) setResults((previous) => ({ ...previous, [key]: { data } }));
      }).catch(() => {
        if (!controller.signal.aborted) setResults((previous) => ({
          ...previous, [key]: { ...previous[key], error: true },
        }));
      });
    }
    return () => controller.abort();
  }, [refresh]);

  const stats = results.customers?.data;
  const model = results.model?.data;
  const outcomes = results.outcomes?.data?.total;
  const percent = outcomes?.retention_rate == null ? '—' : `${(outcomes.retention_rate * 100).toFixed(0)}%`;

  return (
    <div className="grid gap-4">
      {Object.values(results).some((entry) => entry.error) && (
        <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-gray-300">
          Some analytics could not be refreshed.
          <button type="button" className="btn-ghost control" onClick={() => setRefresh((value) => value + 1)}>Retry</button>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Risk distribution">
          {stats ? <RiskBreakdown counts={stats.byRiskLevel} total={stats.total} campaign /> : <p className="text-sm text-gray-400" role="status">{results.customers?.error ? 'Risk distribution unavailable.' : 'Loading risk distribution…'}</p>}
        </Card>
        <Card title="Follow-up outcomes" action={<Link to="/outreach" className="text-link text-sm">View follow-ups</Link>}>
          {outcomes ? (
            <dl className="grid grid-cols-2 gap-4 text-sm">
              {[
                ['Logged', outcomes.sent], ['Retained', outcomes.retained], ['Churned', outcomes.churned],
                ['No response', outcomes.no_response], ['Pending', outcomes.pending], ['Retention rate', percent],
              ].map(([label, value]) => (
                <div key={label}><dt className="text-gray-400">{label}</dt><dd className="stat-value">{value}</dd></div>
              ))}
            </dl>
          ) : <p className="text-sm text-gray-400" role="status">{results.outcomes?.error ? 'Follow-up outcomes unavailable.' : 'Loading follow-up outcomes…'}</p>}
        </Card>
      </div>
      <Card title="Model performance">
        {model ? <ModelPerformance data={model} /> : <p className="text-sm text-gray-400" role="status">{results.model?.error ? 'Model details unavailable.' : 'Loading model details…'}</p>}
      </Card>
    </div>
  );
}

function SortHeading({ field, sort, onSort, children }) {
  const current = sort.key === field;
  const Icon = current ? sort.order === 'asc' ? ArrowUp : ArrowDown : ArrowUpDown;
  return (
    <th scope="col" aria-sort={current ? sort.order === 'asc' ? 'ascending' : 'descending' : undefined}>
      <button type="button" onClick={() => onSort(field)} className="inline-flex items-center gap-1.5 whitespace-nowrap py-1 hover:text-accent">
        {children}<Icon size={13} aria-hidden="true" />
      </button>
    </th>
  );
}

function QuickView({ customer, onClose }) {
  return (
    <Modal title={customer.surname} onClose={onClose}>
      <p className="mb-4 text-sm text-gray-400">{customer.accountNo} · {customer.branch}</p>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <RiskBadge level={customer.churnRiskLevel}>{customer.churnRiskScore.toFixed(1)}/100 {customer.churnRiskLevel}</RiskBadge>
        <span className="capitalize text-sm text-gray-400">{customer.segment.replace('_', ' ')}</span>
      </div>
      <dl className="mb-5 grid gap-3 text-sm">
        <div><dt className="font-semibold">Recommended action</dt><dd className="mt-0.5 text-gray-300">{customer.recommendedAction}</dd></div>
        <div><dt className="font-semibold">Products</dt><dd className="mt-0.5 capitalize text-gray-300">{customer.products.map((item) => item.replaceAll('_', ' ')).join(', ')}</dd></div>
        <div><dt className="font-semibold">Risk drivers</dt><dd><ul className="mt-1 list-disc space-y-1 pl-4 text-gray-300">{customer.churnDrivers.map((driver) => <li key={driver}>{driver}</li>)}</ul></dd></div>
      </dl>
      <div className="border-t border-surface-edge pt-4">
        <div className="mb-3 flex flex-wrap justify-between gap-2">
          <h3 className="text-sm font-semibold">Follow-up</h3>
          <Link to={`/customers/${customer.customerId}`} className="text-link text-sm">Open customer profile</Link>
        </div>
        <OutreachPanel customerId={customer.customerId} />
      </div>
    </Modal>
  );
}

function CustomerList({ branch, onBranchChange }) {
  const [customers, setCustomers] = useState([]);
  const [branches, setBranches] = useState([]);
  const [risk, setRisk] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState({ key: 'risk', order: 'desc' });
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const search = useDebounce(query.trim(), 250);

  useEvent(EVENTS, () => setRefresh((value) => value + 1));

  useEffect(() => {
    const controller = new AbortController();
    client.get('/customers/branches', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setBranches(data.branches);
    }).catch(() => { /* The customer list remains available without branch options. */ });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    client.get('/customers', {
      signal: controller.signal,
      params: {
        riskLevel: risk || undefined,
        q: search || undefined,
        branch: branch || undefined,
        sort: sort.key,
        order: sort.order,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      },
    }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setCustomers(data.customers);
      setTotal(data.total);
      setError(false);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [risk, search, branch, sort, page, refresh]);

  function resetPage() {
    setPage(0);
    setLoading(true);
  }

  function changeSort(key) {
    resetPage();
    setSort((previous) => ({ key, order: previous.key === key && previous.order === 'desc' ? 'asc' : 'desc' }));
  }

  function changePage(next) {
    setLoading(true);
    setPage(next);
  }

  const critical = customers.filter((customer) => customer.churnRiskLevel === 'critical').length;
  const average = customers.length ? customers.reduce((sum, customer) => sum + customer.churnRiskScore, 0) / customers.length : null;
  const exposed = customers.filter((customer) => ['critical', 'high'].includes(customer.churnRiskLevel)).reduce((sum, customer) => sum + customer.balance, 0);

  return (
    <>
      <Card title="Customer risk scores" noPad>
        <div className="flex flex-wrap items-end gap-3 border-b border-surface-edge px-4 py-3 sm:px-5">
          <label className="w-full sm:min-w-56 sm:flex-1">
            <span className="mb-1 block text-xs font-semibold text-gray-400">Search customers</span>
            <span className="relative block">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true" />
              <input className="input-field pl-8 py-1.5" placeholder="Surname, account number or ID" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} />
            </span>
          </label>
          <label className="min-w-32 flex-1 sm:flex-initial">
            <span className="mb-1 block text-xs font-semibold text-gray-400">Branch</span>
            <select className="input-field py-1.5 sm:w-44" value={branch} onChange={(event) => { resetPage(); onBranchChange(event.target.value); }}>
              <option value="">All branches</option>
              {branch && !branches.some((item) => item.branch === branch) && <option value={branch}>{branch}</option>}
              {branches.map((item) => <option key={item.branch} value={item.branch}>{item.branch}</option>)}
            </select>
          </label>
          <label className="min-w-32 flex-1 sm:flex-initial">
            <span className="mb-1 block text-xs font-semibold text-gray-400">Risk level</span>
            <select className="input-field py-1.5 sm:w-36" value={risk} onChange={(event) => { resetPage(); setRisk(event.target.value); }}>
              {RISK_FILTERS.map((level) => <option key={level} value={level}>{level ? level[0].toUpperCase() + level.slice(1) : 'All levels'}</option>)}
            </select>
          </label>
          <div className="flex-initial sm:ml-auto">
            <RunCampaignButton audience={{ riskLevels: risk ? [risk] : [], branch, q: search }}>
              Run campaign{total ? ` · ${total.toLocaleString('en-IN')}` : ''}
            </RunCampaignButton>
          </div>
        </div>
        {error && (
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm text-gray-300 sm:px-5" role="status">
            Customer data could not be refreshed.
            <button type="button" className="btn-ghost control" onClick={() => setRefresh((value) => value + 1)}>Retry</button>
          </div>
        )}
        {loading ? (
          <p className="status-message" role="status">Loading customers…</p>
        ) : customers.length === 0 ? (
          !error && <p className="status-message">No customers match these filters.</p>
        ) : (
          <>
          <div className="table-scroll hidden sm:block" tabIndex={0} role="region" aria-label="Customer risk scores">
            <table className="table-modern min-w-[610px]">
              <thead><tr>
                <SortHeading field="surname" sort={sort} onSort={changeSort}>Customer</SortHeading>
                <th scope="col">Branch</th><th scope="col">Segment</th>
                <SortHeading field="risk" sort={sort} onSort={changeSort}>Risk score</SortHeading>
                <SortHeading field="balance" sort={sort} onSort={changeSort}>Balance</SortHeading>
                <th scope="col"><span className="sr-only">Details</span></th>
              </tr></thead>
              <tbody>
                {customers.map((customer) => (
                  <tr key={customer.customerId}>
                    <td><Link className="text-link" to={`/customers/${customer.customerId}`}>{customer.surname}</Link><div className="text-xs text-gray-500">{customer.accountNo}</div></td>
                    <td className="text-gray-400">{customer.branch}</td>
                    <td className="capitalize text-gray-400">{customer.segment.replace('_', ' ')}</td>
                    <td><RiskBadge level={customer.churnRiskLevel}>{customer.churnRiskScore.toFixed(0)}/100 {customer.churnRiskLevel}</RiskBadge></td>
                    <td className="whitespace-nowrap text-gray-300 tabular-nums">₹{customer.balance.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</td>
                    <td><button type="button" className="text-link whitespace-nowrap text-xs" aria-label={`Quick view for ${customer.surname}, ${customer.accountNo}`} onClick={() => setSelected(customer)}>Quick view</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="sm:hidden">
            <label className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-gray-400">
              Sort by
              <select className="input-field w-auto py-1" value={`${sort.key}:${sort.order}`} onChange={(event) => {
                const [key, order] = event.target.value.split(':');
                resetPage();
                setSort({ key, order });
              }}>
                <option value="risk:desc">Highest risk</option>
                <option value="risk:asc">Lowest risk</option>
                <option value="surname:asc">Customer A–Z</option>
                <option value="surname:desc">Customer Z–A</option>
                <option value="balance:desc">Highest balance</option>
                <option value="balance:asc">Lowest balance</option>
              </select>
            </label>
            <ul className="divide-y divide-surface-edge border-t border-surface-edge">
              {customers.map((customer) => (
                <li key={customer.customerId} className="grid gap-2 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Link className="text-link" to={`/customers/${customer.customerId}`}>{customer.surname}</Link>
                      <p className="text-xs text-gray-500">{customer.accountNo} · {customer.branch}</p>
                    </div>
                    <RiskBadge level={customer.churnRiskLevel}>{customer.churnRiskScore.toFixed(0)}/100 {customer.churnRiskLevel}</RiskBadge>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="capitalize text-xs text-gray-400">{customer.segment.replace('_', ' ')} · ₹{customer.balance.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                    <button type="button" className="text-link text-xs" aria-label={`Quick view for ${customer.surname}, ${customer.accountNo}`} onClick={() => setSelected(customer)}>Quick view</button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          </>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-edge px-4 py-3 text-sm text-gray-400 sm:px-5">
          <span>{total ? `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, total)} of ${total.toLocaleString('en-IN')}` : '0 customers'}</span>
          <div className="flex gap-2">
            <button type="button" className="icon-button disabled:opacity-40" aria-label="Previous page" disabled={page === 0 || loading} onClick={() => changePage(page - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
            <button type="button" className="icon-button disabled:opacity-40" aria-label="Next page" disabled={(page + 1) * PAGE_SIZE >= total || loading} onClick={() => changePage(page + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
          </div>
        </div>
      </Card>
      {!loading && customers.length > 0 && (
        <div className="mt-5">
          <h2 className="mb-2 text-sm font-semibold text-gray-400">Customers on this page</h2>
          <div className="metrics-grid">
            <StatCard label="Customers shown" value={customers.length} />
            <StatCard label="Critical risk" value={critical} tone="red" />
            <StatCard label="Average risk score" value={`${average.toFixed(1)}/100`} />
            <StatCard label="High and critical balances" value={`₹${(exposed / 1e5).toFixed(1)} lakh`} />
          </div>
        </div>
      )}
      {selected && <QuickView customer={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

export default function Pulse() {
  const [params, setParams] = useSearchParams();
  const branch = params.get('branch') || '';
  const analytics = params.get('view') === 'analytics';

  function changeBranch(value) {
    const next = new URLSearchParams(params);
    if (value) next.set('branch', value);
    else next.delete('branch');
    setParams(next, { replace: true });
  }

  return (
    <>
      <PageHeader title="Customer Retention" />
      <nav aria-label="Retention views" className="mb-5 flex flex-wrap gap-2 border-b border-surface-edge pb-3">
        <Link to={branch ? `/pulse?branch=${encodeURIComponent(branch)}` : '/pulse'} aria-current={analytics ? undefined : 'page'} className={`${analytics ? 'btn-ghost' : 'btn-primary'} control`}>Customers</Link>
        <Link to={branch ? `/pulse?view=analytics&branch=${encodeURIComponent(branch)}` : '/pulse?view=analytics'} aria-current={analytics ? 'page' : undefined} className={`${analytics ? 'btn-primary' : 'btn-ghost'} control`}>Retention Analytics</Link>
      </nav>
      {analytics ? <RetentionAnalytics /> : <CustomerList branch={branch} onBranchChange={changeBranch} />}
    </>
  );
}
