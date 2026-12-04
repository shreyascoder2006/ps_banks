import { prefetch as prefetchGet } from '../api/client';

/*
 * Make tab switches feel instant.
 *
 * Pages are code-split, and each one fetches its own data when it opens. This
 * module does both ahead of time:
 *   - once the first screen is up and the browser is idle, load every page's
 *     code, then warm the cache with each page's opening data (one request at
 *     a time, so it never competes with something the user is doing);
 *   - hovering / focusing / touching a nav link does the same for that one page
 *     straight away, so the click usually finds everything ready.
 * The URLs below are exactly what each page requests on open; if a page changes
 * what it asks for, the worst case is a wasted warm-up request, never wrong data.
 */
const PAGES = {
  '/pulse': () => import('../pages/Pulse'),
  '/outreach': () => import('../pages/Outreach'),
  '/segments': () => import('../pages/Segments'),
  '/forecast': () => import('../pages/Forecast'),
  '/trends': () => import('../pages/ProductTrends'),
  '/sentiment': () => import('../pages/MarketSentiment'),
  '/complaints': () => import('../pages/Complaints'),
  '/complaints/insights': () => import('../pages/ComplaintInsights'),
  '/assistant': () => import('../pages/Assistant'),
  '/frontline': () => import('../pages/FrontlineAssist'),
  '/blockchain': () => import('../pages/Blockchain'),
  '/whatsapp': () => import('../pages/WhatsAppBot'),
};

const DATA = {
  '/overview': ['/customers/branches', '/customers/stats', '/complaints', '/activity?limit=8', '/sentiment/market', '/forecast/growth?periods=1'],
  '/pulse': ['/customers/branches', '/customers?sort=risk&order=desc&limit=25&offset=0'],
  '/outreach': ['/outreach/actions', '/outreach/effectiveness'],
  '/segments': ['/segments', '/segments/customers?segment=At-Risk&limit=15', '/segments/impact?segment=At-Risk&win_back_pct=10'],
  '/forecast': ['/forecast/growth?periods=4'],
  '/trends': ['/trends/products?max_tenure=3'],
  '/sentiment': ['/sentiment/market'],
  '/complaints': ['/complaints'],
  '/frontline': ['/assistant/languages', '/assistant/guides'],
  '/blockchain': ['/blockchain/audit/records?limit=20', '/blockchain/blocks?limit=14'],
};

const requestedChunks = new Set();

function loadChunk(path) {
  const load = PAGES[path];
  if (!load || requestedChunks.has(path)) return Promise.resolve();
  requestedChunks.add(path);
  return load().catch(() => requestedChunks.delete(path));
}

/** Prefetch one page's code and opening data (cheap to call repeatedly). */
export function prefetchRoute(path) {
  loadChunk(path);
  (DATA[path] || []).forEach(prefetchGet);
}

const saveData = () => typeof navigator !== 'undefined' && navigator.connection?.saveData;
const whenIdle = (fn) => ('requestIdleCallback' in window ? window.requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 1500));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** After the first screen is up: load every page's code while the browser is idle. */
export function prefetchPagesWhenIdle() {
  if (saveData()) return () => {};
  let cancelled = false;
  whenIdle(async () => {
    for (const path of Object.keys(PAGES)) {
      if (cancelled) return;
      await loadChunk(path);
      await pause(60);
    }
  });
  return () => { cancelled = true; };
}
