import {
  BarChart3, ClipboardCheck, Compass, Headphones, LayoutDashboard, LineChart,
  ListChecks, MessageCircle, MessageSquare, Scale, TrendingUp, Users,
} from 'lucide-react';
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { prefetchPagesWhenIdle, prefetchRoute } from '../lib/prefetch';
import AskAurus from './AskAurus';
import LogoMark from './LogoMark';
import StoryMode, { TourStartButton } from './StoryMode';
import TopBar from './TopBar';

const NAV_GROUPS = [
  { items: [{ to: '/overview', label: 'Overview', icon: LayoutDashboard, end: true }] },
  { title: 'Customer management', items: [
    { to: '/pulse', label: 'Customer Retention', icon: Users },
    { to: '/outreach', label: 'Follow-ups', icon: ListChecks },
    { to: '/segments', label: 'Customer Segments', icon: Compass },
  ] },
  { title: 'Analytics', items: [
    { to: '/forecast', label: 'Growth Forecast', icon: TrendingUp },
    { to: '/trends', label: 'Product Adoption', icon: BarChart3 },
    { to: '/sentiment', label: 'Market Indicators', icon: LineChart },
  ] },
  { title: 'Operations', items: [
    { to: '/complaints', label: 'Complaints', icon: MessageSquare },
    { to: '/assistant', label: 'Policy Help', icon: Scale },
    { to: '/frontline', label: 'Language Support', icon: Headphones },
    { to: '/whatsapp', label: 'WhatsApp Bot', icon: MessageCircle },
    { to: '/blockchain', label: 'Audit Trail', icon: ClipboardCheck },
  ] },
];

function WorkspaceNav({ label, onActivate }) {
  return (
    <nav aria-label={label} className="workspace-nav">
      {NAV_GROUPS.map((group) => (
        <div className="nav-group" key={group.title || 'overview'}>
          {group.title && <p className="nav-group-title">{group.title}</p>}
          {group.items.map(({ to, label: name, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className="workspace-link"
              onClick={onActivate}
              onMouseEnter={() => prefetchRoute(to)}
              onFocus={() => prefetchRoute(to)}
              onTouchStart={() => prefetchRoute(to)}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{name}</span>
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

export default function Layout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const main = useRef(null);
  const previousPath = useRef(pathname);

  useEffect(() => prefetchPagesWhenIdle(), []);

  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo(0, 0);
    if (previousPath.current !== pathname) {
      main.current?.focus({ preventScroll: true });
      previousPath.current = pathname;
    }
  }, [pathname]);

  return (
    <div className="workspace">
      <a href="#main-content" className="skip-link">Skip to content</a>
      <aside className="workspace-rail">
        <Link to="/" className="workspace-brand" aria-label="Aurus home">
          <LogoMark className="size-8" />
          <span className="brand-word">AURUS</span>
        </Link>
        <WorkspaceNav label="Main navigation" />
        <div className="rail-foot">
          <TourStartButton />
        </div>
      </aside>
      <div className="workspace-main">
        <TopBar menuOpen={menuOpen} onToggleMenu={() => setMenuOpen((open) => !open)} />
        <div id="mobile-navigation" className="mobile-navigation" hidden={!menuOpen} onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setMenuOpen(false);
            document.getElementById('mobile-menu-button')?.focus();
          }
        }}>
          <WorkspaceNav label="Mobile navigation" onActivate={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            setMenuOpen(false);
            main.current?.focus({ preventScroll: true });
          }} />
          <div className="border-t border-white/[0.07] px-4 py-3">
            <TourStartButton onStart={() => setMenuOpen(false)} />
          </div>
        </div>
        <main ref={main} id="main-content" className="workspace-content" tabIndex={-1}>
          <StoryMode />
          <Suspense fallback={<p className="status-message" role="status">Loading page…</p>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <AskAurus />
    </div>
  );
}
