// The WhatsApp link: one connection at a time, reconnects, and linking with a pairing code.
//
// Why linking by code needs care:
// - An unlinked connection gets a login offer from WhatsApp about once a minute, six times, and
//   is then closed (408). A pairing code belongs to the connection that asked for it and dies with
//   it, so every code request starts a fresh connection: the code gets the whole ~6 minutes.
// - Asking for a code saves the number as `creds.me` before the phone has confirmed anything. If
//   that connection closes, the next one would try to log in as a device WhatsApp never linked.
//   A session with `me` but no `account` (written only when a link completes) is therefore
//   thrown away and a clean one started.
// - A code whose connection closed is removed from the status, so nobody types a dead code.
// - PAIR_PHONE asks for a code once per start, not on every reconnect: many requests in a row
//   make WhatsApp refuse new links for a while ("Couldn't link device. Try again later").
import { digitsOf, maskNumber } from './handler.js';

export const LOGIN_OFFERS = 6;

const iso = () => new Date().toISOString();
export const formatCode = (code) => (code && code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

/**
 * deps:
 *   openAuth() -> Promise<{ creds, keys, saveCreds }>   the saved session (Baileys multi-file state)
 *   makeSocket(auth) -> Baileys socket
 *   discardUnlinked() -> void   delete a session that never finished linking (never a linked one)
 *   forgetLinked() -> void      move a logged-out session aside
 *   reasons                     Baileys DisconnectReason
 *   log                         pino-style logger
 *   onMessages(upsert), printCode(code, phone, minutes), printQr(qr), onCodeExpired(maskedPhone)
 */
export function createSession(deps, options = {}) {
  const {
    openAuth, makeSocket, discardUnlinked, forgetLinked, reasons, log,
    onMessages = () => {}, printCode = () => {}, printQr = () => {}, onCodeExpired = () => {},
  } = deps;
  const pairPhone = options.pairPhone || '';
  const qrTimeoutMs = options.qrTimeoutMs ?? 60000;
  const delays = { restart: 1500, unlinked: 2000, loggedOut: 2000, replaced: 60000, forbidden: 300000, ...options.delays };
  const reasonName = Object.fromEntries(Object.entries(reasons).filter(([k]) => Number.isNaN(Number(k))).map(([k, v]) => [v, k]));

  const state = {
    connected: false,
    registered: false, // a finished link is saved (creds.account), whether or not it is online now
    me: null,
    qr: null,
    pairing: null, // { code, phone (masked), requestedAt, expiresAt } while a code can still be typed
    pairingExpiredAt: null,
    startedAt: iso(),
    lastConnectedAt: null,
    lastDisconnect: null,
    reconnects: 0,
    backoffMs: 1000,
    stopping: false,
  };
  const retired = new WeakSet(); // connections replaced on purpose: their events are ignored
  const firstOfferAt = new WeakMap();
  let sock = null;
  let generation = 0;
  let reconnectTimer = null;
  let waiters = [];
  let pairingTask = null;
  let codeSock = null; // the connection the shown code belongs to
  let autoPaired = false;

  function schedule(ms) {
    clearTimeout(reconnectTimer);
    state.reconnects += 1;
    log.info({ inSeconds: Math.round(ms / 1000) }, 'reconnecting');
    reconnectTimer = setTimeout(() => connect().catch((err) => {
      log.error({ err: err.message }, 'reconnect failed');
      schedule(Math.min(state.backoffMs *= 2, 60000));
    }), ms);
  }

  function retire(s) {
    if (!s) return;
    retired.add(s);
    if (sock === s) { sock = null; state.connected = false; }
    Promise.resolve().then(() => s.end(undefined)).catch(() => {});
  }

  function settleWaiters(err) {
    for (const w of waiters.splice(0)) (err ? w.reject(err) : w.resolve());
  }

  function waitForOffer(s, ms = 30000) {
    if (state.qr && sock === s) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const w = {
        resolve: () => { clearTimeout(timer); resolve(); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      };
      const timer = setTimeout(() => {
        waiters = waiters.filter((x) => x !== w);
        reject(new Error('WhatsApp did not offer a login within 30 seconds; check the internet connection and try again'));
      }, ms);
      waiters.push(w);
    });
  }

  async function connect({ fresh = false } = {}) {
    const gen = ++generation;
    clearTimeout(reconnectTimer);
    const current = () => gen === generation && !state.stopping;
    if (fresh) discardUnlinked();
    let auth = await openAuth();
    if (!current()) return null; // a newer connect() took over while this one was loading
    if (auth.creds.me && !auth.creds.account) {
      log.info('Discarded a pairing that was never finished; a new code is needed.');
      discardUnlinked();
      auth = await openAuth();
      if (!current()) return null;
    }
    state.qr = null;
    state.registered = Boolean(auth.creds.account);
    const s = makeSocket(auth);
    sock = s;

    s.ev.on('creds.update', async () => {
      if (retired.has(s)) return;
      await auth.saveCreds();
      if (auth.creds.account) state.registered = true;
    });
    s.ev.on('connection.update', (update) => {
      if (retired.has(s)) return;
      onUpdate(s, auth, update).catch((err) => log.error({ err: err.message }, 'connection update failed'));
    });
    s.ev.on('messages.upsert', (upsert) => {
      if (!retired.has(s)) onMessages(upsert);
    });
    return s;
  }

  async function requestCode(s, phone) {
    const code = formatCode(await s.requestPairingCode(phone));
    if (retired.has(s) || sock !== s) throw new Error('the WhatsApp connection closed while asking for a code; try again');
    const expiresAt = new Date((firstOfferAt.get(s) ?? Date.now()) + LOGIN_OFFERS * qrTimeoutMs - 15000);
    state.pairing = { code, phone: maskNumber(phone), requestedAt: iso(), expiresAt: expiresAt.toISOString() };
    state.pairingExpiredAt = null;
    codeSock = s;
    printCode(code, phone, Math.max(1, Math.floor((expiresAt - Date.now()) / 60000)));
    return { code, phone: state.pairing.phone, expiresAt: state.pairing.expiresAt, expiresInSeconds: Math.round((expiresAt - Date.now()) / 1000) };
  }

  async function onUpdate(s, auth, { connection, lastDisconnect, qr }) {
    if (qr) {
      state.qr = qr;
      if (!firstOfferAt.has(s)) firstOfferAt.set(s, Date.now());
      settleWaiters();
      if (pairPhone && !state.registered && !autoPaired && !pairingTask) {
        autoPaired = true;
        await requestCode(s, pairPhone).catch((err) => log.error({ err: err.message }, 'could not get a pairing code'));
      } else if (!pairPhone && !state.pairing) {
        printQr(qr);
      }
    }
    if (connection === 'open') {
      state.connected = true;
      state.registered = true;
      state.qr = null;
      state.pairing = null;
      state.pairingExpiredAt = null;
      codeSock = null;
      state.backoffMs = 1000;
      state.lastConnectedAt = iso();
      state.me = maskNumber(digitsOf(s.user?.id));
      log.info({ as: state.me }, 'WhatsApp connected; answering messages');
    }
    if (connection === 'close') {
      state.connected = false;
      state.qr = null;
      if (sock === s) sock = null;
      const code = lastDisconnect?.error?.output?.statusCode;
      const reason = reasonName[code] || lastDisconnect?.error?.message || 'unknown';
      state.lastDisconnect = { code, reason, at: iso() };
      const linked = Boolean(auth.creds.account);
      settleWaiters(new Error(`the connection to WhatsApp closed (${reason}); try again`));
      if (codeSock === s) {
        codeSock = null;
        if (!linked && state.pairing) {
          const { phone } = state.pairing;
          state.pairing = null;
          state.pairingExpiredAt = iso();
          onCodeExpired(phone);
        }
      }
      if (state.stopping) return;

      if (code === reasons.loggedOut) {
        log.warn({ code, reason }, 'WhatsApp logged this bridge out');
        state.registered = false;
        if (linked) forgetLinked(); else discardUnlinked();
        schedule(delays.loggedOut);
      } else if (code === reasons.restartRequired) {
        log.info(linked ? 'Linked. Reconnecting as the new device.' : 'WhatsApp asked for a restart');
        if (linked) { state.registered = true; state.pairing = null; }
        schedule(delays.restart);
      } else if (code === reasons.connectionReplaced) {
        log.error('Another copy of this bridge (or WhatsApp Web with the same session) took over. Close the other one; retrying in 60 s.');
        schedule(delays.replaced);
      } else if (code === reasons.forbidden) {
        log.error('WhatsApp refused this account (403). It may be restricted; check the phone. Retrying in 5 minutes.');
        schedule(delays.forbidden);
      } else if (!linked) {
        log.info({ code, reason }, 'still waiting to be linked; opening a fresh connection');
        schedule(delays.unlinked);
      } else {
        log.warn({ code, reason }, 'WhatsApp connection closed');
        schedule(state.backoffMs);
        state.backoffMs = Math.min(state.backoffMs * 2, 60000);
      }
    }
  }

  /** A pairing code for `phone` (digits with country code) on a fresh connection. */
  function pair(phone) {
    if (state.registered) return Promise.resolve({ linked: true });
    if (pairingTask) return pairingTask; // a double click gets the same code
    pairingTask = (async () => {
      if (state.stopping) throw new Error('the bridge is stopping');
      retire(sock);
      state.pairing = null;
      codeSock = null;
      const s = await connect({ fresh: true });
      if (!s) throw new Error('the bridge is stopping');
      await waitForOffer(s);
      return requestCode(s, phone);
    })().catch((err) => {
      if (!sock && !state.stopping) schedule(delays.unlinked); // never leave the bridge without a connection
      throw err;
    }).finally(() => { pairingTask = null; });
    return pairingTask;
  }

  function stop() {
    state.stopping = true;
    clearTimeout(reconnectTimer);
    settleWaiters(new Error('the bridge is stopping'));
    const s = sock;
    sock = null;
    try { s?.end(undefined); } catch { /* already closed */ }
  }

  function status() {
    return {
      connected: state.connected,
      registered: state.registered,
      me: state.me,
      pairing: state.pairing,
      pairingExpiredAt: state.pairingExpiredAt,
      qrAvailable: Boolean(state.qr),
      startedAt: state.startedAt,
      lastConnectedAt: state.lastConnectedAt,
      lastDisconnect: state.lastDisconnect,
      reconnects: state.reconnects,
    };
  }

  return {
    start: () => connect(),
    pair,
    stop,
    status,
    get sock() { return sock; },
    get connected() { return state.connected; },
    get qr() { return state.registered ? null : state.qr; },
  };
}
