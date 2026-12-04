import { ArrowRight, RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { client, invalidateApiCache } from '../api/client';
import { RiskBadge } from '../components/Badge';
import BranchMap from '../components/BranchMap';
import Card from '../components/Card';
import PageHeader from '../components/PageHeader';
import RiskBreakdown from '../components/RiskBreakdown';
import RunCampaignButton from '../components/RunCampaign';
import StatCard from '../components/StatCard';
import { useInterval } from '../lib/hooks';
import { useEvent } from '../lib/realtime';

const LIVE_TYPES = ['complaint_logged', 'complaint_status', 'complaint_message', 'outreach_triggered', 'outreach_outcome', 'risk_changed', 'balance_moved', 'model_retrained', 'audit_stored'];
const wholeNumber = new Intl.NumberFormat('en-IN');
const time = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short' });
const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

// Activity can span several days; a bare time would make yesterday's 12:39 pm look newer than today's 12:26 pm.
function whenLabel(at) {
  const date = new Date(at);
  const daysAgo = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86400000);
  if (daysAgo === 0) return time.format(date);
  if (daysAgo === 1) return `Yesterday, ${time.format(date)}`;
  return `${day.format(date)}, ${time.format(date)}`;
}

function signed(value) {
  return `${value > 0 ? '+' : value < 0 ? '\u2212' : ''}${Math.abs(value)}`;
}

function placeholderNote(components) {
  const names = Object.entries(components || {})
    .filter(([, component]) => component.source === 'fallback')
    .map(([name]) => name.replace(/_/g, ' '));
  if (!names.length) return null;
  const list = names.join(' and ');
  return `${list[0].toUpperCase()}${list.slice(1)} ${names.length > 1 ? 'are placeholders' : 'is a placeholder'}, not live data.`;
}

function inCrore(value) {
  return `₹${(value / 1e7).toFixed(2)} cr`;
}

function useSection(path) {
  const [state, setState] = useState({ data: null, error: false, updatedAt: null });
  const active = useRef(null);
  const load = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    try {
      const response = await client.get(path, { signal: controller.signal });
      if (!controller.signal.aborted) setState({ data: response.data, error: false, updatedAt: new Date() });
    } catch {
      if (!controller.signal.aborted) setState((previous) => ({ ...previous, error: true }));
    }
  }, [path]);

  useEffect(() => {
    load();
    return () => active.current?.abort();
  }, [load]);
  return [state, load];
}

function SectionMessage({ error, loading }) {
  return <p className="status-message" role="status">{error ? 'Data temporarily unavailable.' : loading}</p>;
}

function activityDestination(event) {
  if (event.ref?.complaintId) return '/complaints';
  if (event.ref?.customerId) return `/customers/${event.ref.customerId}`;
  return '/outreach';
}

export default function Overview() {
  const [customers, refreshCustomers] = useSection('/customers/stats');
  const [cases, refreshCases] = useSection('/complaints');
  const [activity, refreshActivity] = useSection('/activity?limit=8');
  const [sentiment, refreshSentiment] = useSection('/sentiment/market');
  const [forecast, refreshForecast] = useSection('/forecast/growth?periods=1');
  const refreshLive = () => {
    refreshCustomers();
    refreshCases();
    refreshActivity();
  };

  useInterval(refreshLive, 30000);
  useEvent(LIVE_TYPES, refreshLive);

  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    if (refreshing) return;
    invalidateApiCache(); // the Refresh button always re-reads from the server
    setRefreshing(true);
    await Promise.all([refreshCustomers(), refreshCases(), refreshActivity(), refreshSentiment(), refreshForecast()]);
    setRefreshing(false);
  };

  const stats = customers.data;
  const openComplaints = cases.data?.complaints.filter((item) => item.status !== 'resolved').length;
  const composite = sentiment.data?.composite_score;
  const growth = forecast.data?.trend_slope_customers_per_year;
  const entries = activity.data?.events;
  const marketNote = placeholderNote(sentiment.data?.components);

  return (
    <>
      <PageHeader
        title="Overview"
        action={
          <div className="flex flex-wrap items-center gap-3">
            {customers.updatedAt && <span className="text-xs text-gray-500">Updated {time.format(customers.updatedAt)}</span>}
            <button type="button" onClick={refresh} aria-busy={refreshing} className="btn-ghost control">
              <RefreshCw size={14} aria-hidden="true" className={refreshing ? 'motion-safe:animate-spin' : undefined} />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        }
      />

      <div className="metrics-grid mb-5 sm:mb-7">
        <StatCard label="Customers at critical risk" value={stats ? wholeNumber.format(stats.byRiskLevel.critical) : '—'} tone="red" live />
        <StatCard label="At-risk customer balances" value={stats ? inCrore(stats.balanceAtRisk) : '—'} sub="High and critical risk" />
        <StatCard label="Open complaints" value={openComplaints ?? '—'} sub={cases.error ? 'Complaint data unavailable' : undefined} />
        <StatCard label="Total customer balance" value={stats ? inCrore(stats.totalBalance) : '—'} sub={stats ? `${wholeNumber.format(stats.total)} customers` : undefined} />
      </div>

      <div className="overview-grid">
        <Card
          title="Customers to review"
          noPad
          action={
            <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
              <RunCampaignButton audience={{ riskLevels: ['critical'] }} label="All critical-risk customers">
                Run campaign{stats ? ` · all ${wholeNumber.format(stats.byRiskLevel.critical)} critical` : ''}
              </RunCampaignButton>
              <Link className="text-link inline-flex items-center gap-1.5 text-sm" to="/pulse">View customers <ArrowRight size={14} aria-hidden="true" /></Link>
            </div>
          }
        >
          {customers.error && <SectionMessage error />}
          {stats?.watchlist.length > 0 ? (
            <>
            <div className="table-scroll hidden sm:block" tabIndex={0} role="region" aria-label="Customers to review">
              <table className="table-modern min-w-[470px]">
                <thead><tr><th scope="col">Customer</th><th scope="col">Branch</th><th scope="col">Risk score</th><th scope="col">Recommended action</th></tr></thead>
                <tbody>
                  {stats.watchlist.map((customer) => (
                    <tr key={customer.customerId}>
                      <td><Link className="text-link" to={`/customers/${customer.customerId}`}>{customer.surname}</Link><div className="text-xs text-gray-500">{customer.accountNo}</div></td>
                      <td className="text-gray-400">{customer.branch}</td>
                      <td><RiskBadge level={customer.churnRiskLevel}><span className="whitespace-nowrap tabular-nums">{customer.churnRiskScore.toFixed(0)}/100</span><span className="capitalize">{customer.churnRiskLevel}</span></RiskBadge></td>
                      <td className="text-gray-300">{customer.recommendedAction}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-surface-edge sm:hidden">
              {stats.watchlist.map((customer) => (
                <li key={customer.customerId} className="px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Link className="text-link text-sm" to={`/customers/${customer.customerId}`}>{customer.surname}</Link>
                      <p className="text-xs text-gray-500">{customer.accountNo} · {customer.branch}</p>
                    </div>
                    <RiskBadge level={customer.churnRiskLevel}><span className="tabular-nums">{customer.churnRiskScore.toFixed(0)}/100</span><span className="capitalize">{customer.churnRiskLevel}</span></RiskBadge>
                  </div>
                  <p className="mt-1.5 text-sm text-gray-300">{customer.recommendedAction}</p>
                </li>
              ))}
            </ul>
            </>
          ) : !customers.error && <SectionMessage loading={stats ? 'No scored customers to review.' : 'Loading customers…'} />}
        </Card>

        <Card title="Risk distribution">
          {stats ? <RiskBreakdown counts={stats.byRiskLevel} total={stats.total} campaign /> : <p className="text-sm text-gray-400" role="status">{customers.error ? 'Risk distribution unavailable.' : 'Loading risk distribution…'}</p>}
          {stats && <Link className="text-link mt-5 inline-flex items-center gap-1.5 text-sm" to="/pulse?view=analytics">Retention Analytics <ArrowRight size={14} aria-hidden="true" /></Link>}
        </Card>
      </div>

      <div className="overview-grid mt-5 items-start">
        <div className="grid min-w-0 gap-4 xl:gap-5">
          <Card title="Recent activity" noPad>
            {entries?.length > 0 ? (
              <ul className="divide-y divide-surface-edge">
                {entries.map((event, index) => (
                  <li key={`${event.at}-${event.title}-${index}`}>
                    <Link className="grid gap-1 px-4 py-3 text-sm hover:bg-white/[0.05] sm:flex sm:items-start sm:justify-between sm:gap-3 sm:px-5" to={activityDestination(event)}>
                      <span>{event.title}</span>
                      <time className="shrink-0 text-xs text-gray-500 sm:pt-0.5" dateTime={event.at}>{whenLabel(event.at)}</time>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <SectionMessage error={activity.error} loading={entries ? 'No recent activity.' : 'Loading activity…'} />}
          </Card>

          <div className="grid gap-4 sm:grid-cols-2 xl:gap-5">
            <Card title="Market indicators" action={<Link className="text-link text-sm" to="/sentiment">View indicators</Link>}>
              <p className="stat-value">{composite ?? '—'} <span className="text-sm font-normal text-gray-400">/ 100</span></p>
              <p className="mt-1 text-pretty text-sm text-gray-400">{sentiment.error ? 'Market data unavailable.' : 'Composite market score'}</p>
              {marketNote && <p className="stat-detail mt-1 text-pretty">{marketNote}</p>}
            </Card>
            <Card title="Growth forecast" action={<Link className="text-link text-sm" to="/forecast">View forecast</Link>}>
              <p className="stat-value">{growth == null ? '—' : signed(growth)}</p>
              <p className="mt-1 text-pretty text-sm text-gray-400">{forecast.error ? 'Forecast unavailable.' : 'Illustrative change in new customers per year'}</p>
            </Card>
          </div>
        </div>

        <Card title="Demo branch map">
          <BranchMap />
        </Card>
      </div>
    </>
  );
}
