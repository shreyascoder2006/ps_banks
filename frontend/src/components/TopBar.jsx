import { Bell, Menu, Play, Square, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useRealtime } from '../lib/realtime';
import { RiskBadge } from './Badge';
import { useToast } from './Toast';

function targetFor(alert) {
  if (alert.ref?.complaintId) return '/complaints';
  if (alert.ref?.customerId) return `/customers/${alert.ref.customerId}`;
  if (alert.ref?.actionId) return '/outreach';
  return '/overview';
}

export default function TopBar({ menuOpen, onToggleMenu }) {
  const { alerts, unread, connected, simulation, subscribe, toggleSimulation, markAllRead, clearAlerts } = useRealtime();
  const toast = useToast();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [changingSimulation, setChangingSimulation] = useState(false);
  const panelRef = useRef(null);
  const bellRef = useRef(null);
  const lastToastAt = useRef(0);

  useEffect(() => subscribe((event) => {
    if (!['critical', 'high'].includes(event.severity) || Date.now() - lastToastAt.current < 2500) return;
    lastToastAt.current = Date.now();
    toast(event.title, event.severity === 'critical' ? 'error' : 'info', 4500);
  }), [subscribe, toast]);

  useEffect(() => {
    if (!open) return undefined;
    const onClick = (event) => {
      if (!panelRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      bellRef.current?.focus();
    };
    document.addEventListener('pointerdown', onClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => { setOpen(false); }, [pathname]);

  const changeSimulation = async () => {
    setChangingSimulation(true);
    try {
      await toggleSimulation();
    } catch {
      toast('The simulation setting could not be changed. Try again.', 'error');
    } finally {
      setChangingSimulation(false);
    }
  };

  return (
    <header className="workspace-bar">
      <button id="mobile-menu-button" type="button" className="icon-button lg:hidden" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} aria-controls="mobile-navigation" onClick={onToggleMenu}>
        {menuOpen ? <X size={17} aria-hidden="true" /> : <Menu size={17} aria-hidden="true" />}
      </button>
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-4">
        <span className="hidden items-center gap-2 text-xs text-gray-400 sm:inline-flex">
          <span className={`size-2 rounded-full ${connected ? 'bg-risk-low' : 'bg-risk-high'}`} aria-hidden="true" />
          {connected ? 'Events connected' : 'Reconnecting'}
        </span>
        <button type="button" title="Generate simulated events and records in this local demo" onClick={changeSimulation} disabled={changingSimulation} className="btn-ghost control gap-1.5 whitespace-nowrap text-xs sm:text-sm">
          {simulation.running ? <Square size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
          {simulation.running ? 'Stop simulation' : 'Simulate activity'}
        </button>
        <div ref={panelRef} className="relative">
          <button ref={bellRef} type="button" className="icon-button relative" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={open} aria-controls="notification-panel" onClick={() => { setOpen(!open); if (!open) markAllRead(); }}>
            <Bell size={16} aria-hidden="true" />
            {unread > 0 && <span className="absolute right-0 top-0 min-w-4 rounded bg-risk-critical px-0.5 text-[10px] font-bold text-canvas" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
          </button>
          <section id="notification-panel" aria-label="Notifications" hidden={!open} className="card absolute right-0 z-40 mt-2 w-[min(25rem,calc(100vw-2rem))] bg-surface-raised">
            <div className="card-heading">
              <h2>Notifications ({alerts.length})</h2>
              {alerts.length > 0 && <button type="button" className="btn-ghost control" onClick={clearAlerts}>Clear all</button>}
            </div>
            <div className="max-h-[60dvh] divide-y divide-surface-edge overflow-y-auto p-1">
              {alerts.length === 0 ? <p className="status-message">No notifications yet.</p> : alerts.map((alert) => (
                <Link key={alert.id} to={targetFor(alert)} className="flex items-start gap-2.5 px-4 py-3 hover:bg-white/[0.04]" onClick={() => setOpen(false)}>
                  <RiskBadge level={alert.severity}>{alert.severity}</RiskBadge>
                  <span className="min-w-0 text-sm">
                    <span className="block text-white">{alert.title}</span>
                    <span className="text-xs text-gray-500">{new Date(alert.at).toLocaleTimeString()}</span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </header>
  );
}
