import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

export const client = axios.create({ baseURL: BASE_URL });

/*
 * Response cache + request sharing for GETs.
 *
 * Every tab used to refetch everything on every visit and show "Loading…"
 * each time. Now:
 *   - a GET answered in the last FRESH_MS is served instantly from memory;
 *   - identical GETs that are in flight at the same time share one request
 *     (e.g. the branch list that three screens ask for);
 *   - ANY non-GET request, and any live event pushed over the WebSocket,
 *     drops the whole cache, so data never outlives a change made in the app;
 *   - a request can opt out with `{ cache: false }` (used for GETs that have
 *     side effects, like the regulatory export), or force a re-read that still
 *     refreshes the cache with `{ cache: 'refresh' }`.
 * Only successful responses are cached. Callers still get their own copy of
 * the parsed data (the cache stores the raw response; axios parses it per call).
 */
// Kept below the pages' own 30s auto-refresh timers so those still fetch fresh data.
const FRESH_MS = 25_000;
const cache = new Map(); // url -> { at, response }
const inflight = new Map(); // url -> Promise<response>
let generation = 0; // bumped on every invalidation so a slow, now-stale response is never stored

export function invalidateApiCache() {
  generation += 1;
  cache.clear();
}

const baseAdapter = axios.getAdapter(client.defaults.adapter);

const forCaller = (response, config) => ({ ...response, config });

function untilAborted(promise, signal, config) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new axios.CanceledError('canceled', config));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new axios.CanceledError('canceled', config));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

client.defaults.adapter = async (config) => {
  const method = (config.method || 'get').toLowerCase();

  if (method !== 'get') {
    try {
      return await baseAdapter(config);
    } finally {
      // Something changed on the server (or might have). Read-only POSTs such as
      // speech transcription opt out with `{ invalidate: false }`.
      if (config.invalidate !== false) invalidateApiCache();
    }
  }
  if (config.cache === false) return baseAdapter(config);

  const key = client.getUri(config);
  if (config.cache === 'refresh') cache.delete(key);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return forCaller(hit.response, config);

  let pending = inflight.get(key);
  if (!pending) {
    const startedAt = generation;
    // The shared request must not be cancelled because ONE caller's AbortController fired.
    pending = baseAdapter({ ...config, signal: undefined })
      .then((response) => {
        if (startedAt === generation) cache.set(key, { at: Date.now(), response });
        return response;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return forCaller(await untilAborted(pending, config.signal, config), config);
};

/** Warm the cache for a GET without caring about the result. */
export function prefetch(url) {
  return client.get(url).catch(() => {});
}
