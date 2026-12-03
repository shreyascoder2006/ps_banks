import React, { useEffect, useMemo } from 'react';
import { DashboardLinkContext, makeDashboardLink } from './dashboardLink';
import Explainable from './Explainable';
import Hero from './Hero';
import HowItWorks from './HowItWorks';
import Pillars from './Pillars';
import Problem from './Problem';
import SiteFooter from './SiteFooter';
import './landing.css';

/**
 * Public landing page for Bank Pulse, served at "/" and "/welcome".
 * Console CTAs route through DashboardLinkContext directly to the workspace pages
 * (with Overview mounted at "/overview").
 */
export default function Landing() {
  const value = useMemo(() => makeDashboardLink(true), []);

  useEffect(() => {
    const previous = document.title;
    document.title = 'Bank Pulse — Retention intelligence for banks';
    document.documentElement.classList.add('landing-active');
    return () => {
      document.title = previous;
      document.documentElement.classList.remove('landing-active');
    };
  }, []);

  return (
    <DashboardLinkContext.Provider value={value}>
      <main className="landing-root flex min-h-screen flex-col">
        <Hero />
        <Problem />
        <Pillars />
        <Explainable />
        <HowItWorks />
        <SiteFooter />
      </main>
    </DashboardLinkContext.Provider>
  );
}
