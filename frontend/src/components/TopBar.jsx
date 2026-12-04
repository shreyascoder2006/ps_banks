import { Bell, Menu, Play, Square, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useRealtime } from '../lib/realtime';
import { RiskBadge } from './Badge';
import LogoMark from './LogoMark';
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
  const [pulse, setPulse] = useState(0);
  const [askOpen, setAskOpen] = useState(false);

  useEffect(() => {
    const onState = (event) => setAskOpen(Boolean(event.detail?.open));
    window.addEventListener('aurus:ask-state', onState);
    return () => window.removeEventListener('aurus:ask-state', onState);
  }, []);
  const lastPulseAt = useRef(0);

  // The horizon sweeps once for each live event (at most one sweep a second).
  useEffect(() => subscribe((event) => {
    if (event.type === 'simulation' || Date.now() - lastPulseAt.current < 1000) return;
    lastPulseAt.current = Date.now();
    setPulse((n) => n + 1);
  }), [subscribe]);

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
      <span key={pulse} className="horizon" data-state={connected ? 'live' : 'offline'} data-pulse={pulse ? '' : undefined} aria-hidden="true" />
      <span className="horizon-glow" aria-hidden="true" />
      <button id="mobile-menu-button" type="button" className="icon-button lg:hidden" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} aria-controls="mobile-navigation" onClick={onToggleMenu}>
        {menuOpen ? <X size={17} aria-hidden="true" /> : <Menu size={17} aria-hidden="true" />}
      </button>
      <Link to="/" className="mr-auto ml-2.5 flex items-center gap-2 text-lg font-extrabold tracking-tight lg:hidden" aria-label="Aurus home">
        <LogoMark className="size-7" />
        <span className="hidden xs:inline">AURUS</span>
      </Link>
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-4">
        <span className="hidden items-center gap-2 text-xs text-gray-400 sm:inline-flex">
          <span className="relative flex size-2" aria-hidden="true">
            {connected && <span className="absolute inline-flex size-full rounded-full bg-accent opacity-60 motion-safe:animate-ping" />}
            <span className={`relative inline-flex size-2 rounded-full ${connected ? 'bg-accent' : 'bg-risk-high'}`} />
          </span>
          {connected ? 'Events connected' : 'Reconnecting'}
        </span>
        <button type="button" title="Generate simulated events and records in this local demo" onClick={changeSimulation} disabled={changingSimulation} className="btn-ghost control gap-1.5 whitespace-nowrap text-xs sm:text-sm">
          {simulation.running ? <Square size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
          {simulation.running ? 'Stop simulation' : 'Simulate activity'}
        </button>
        <div ref={panelRef} className="relative">
          <button ref={bellRef} type="button" className="icon-button relative" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={open} aria-controls="notification-panel" onClick={() => { setOpen(!open); if (!open) markAllRead(); }}>
            <Bell size={16} aria-hidden="true" />
            {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-risk-critical px-1 text-[10px] font-bold leading-4 text-canvas" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
          </button>
          <section id="notification-panel" aria-label="Notifications" hidden={!open} className="card absolute right-0 z-40 mt-2 w-[min(25rem,calc(100vw-2rem))] overflow-hidden bg-surface-raised shadow-[0_24px_60px_-20px_rgb(0_0_0/0.8)]">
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
        <button
          type="button"
          data-ask-trigger
          className="ask-trigger"
          aria-expanded={askOpen}
          aria-controls="ask-aurus-panel"
          onClick={() => window.dispatchEvent(new CustomEvent('aurus:ask', { detail: { toggle: true } }))}
        >
          <LogoMark className="size-6" />
          Ask Aurus
        </button>
      </div>
    </header>
  );
}
