// Aurus WhatsApp bridge: links to a WhatsApp account as a "linked device" (like WhatsApp Web)
// and moves messages to and from the Aurus backend. Start with `npm start`.
//
// Linking (once): put your number in .env as PAIR_PHONE and start the bridge, or run
// `npm run pair -- 919876543210`, or use the WhatsApp Bot page in the console. Then on the
// phone: WhatsApp > Settings > Linked devices > Link a device > "Link with phone number instead".
import fs from 'node:fs';
import readline from 'node:readline/promises';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  makeWASocket,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';

import { config } from './config.js';
import { createHandler, maskNumber, digitsOf } from './handler.js';
import { createServer } from './server.js';

const logger = pino({ level: config.logLevel, transport: undefined, base: undefined, timestamp: pino.stdTimeFunctions.isoTime });
const quiet = pino({ level: 'warn' }); // Baileys is very chatty at info level

const REASONS = Object.fromEntries(Object.entries(DisconnectReason).filter(([k]) => Number.isNaN(Number(k))).map(([k, v]) => [v, k]));

const state = {
  sock: null,
  connected: false,
  registered: false,
  me: null,
  qr: null,
  qrWaiters: [],
  pairing: null,
  autoPairedThisSocket: false,
  startedAt: new Date().toISOString(),
  lastConnectedAt: null,
  lastDisconnect: null,
  reconnects: 0,
  backoffMs: 1000,
  reconnectTimer: null,
  stopping: false,
};
const chats = new Map(); // number the backend knows -> chat id to reply to (may be an @lid id)

// --- talking to the backend ---------------------------------------------------------------

async function forward(payload, attempt = 1) {
  try {
    const res = await fetch(`${config.backendUrl}/whatsapp/incoming`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(config.token ? { 'X-Bridge-Token': config.token } : {}) },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(config.backendTimeoutMs),
    });
    if (res.status === 401) throw new Error('backend rejected the bridge token: BRIDGE_TOKEN here must equal WHATSAPP_BRIDGE_TOKEN in backend/.env');
    if (!res.ok) throw new Error(`backend answered ${res.status}`);
    return await res.json();
  } catch (err) {
    const refused = err?.cause?.code === 'ECONNREFUSED' || err?.name === 'TypeError';
    if (refused && attempt < 3) { // the backend may be restarting: try twice more before giving up
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      return forward(payload, attempt + 1);
    }
    throw err;
  }
}

// --- the WhatsApp side ----------------------------------------------------------------------

async function sendText(jid, text, quoted) {
  if (!state.sock || !state.connected) throw new Error('WhatsApp is not connected');
  await state.sock.sendMessage(jid, { text }, quoted ? { quoted } : undefined);
}

const handler = createHandler({
  send: sendText,
  presence: (type, jid) => state.sock?.sendPresenceUpdate(type, jid) ?? Promise.resolve(),
  markRead: (keys) => state.sock?.readMessages(keys) ?? Promise.resolve(),
  download: (msg) => downloadMediaMessage(msg, 'buffer', {}, { logger: quiet, reuploadRequest: state.sock.updateMediaMessage }),
  forward,
  rememberChat: (from, jid) => { chats.set(from, jid); if (chats.size > 5000) chats.delete(chats.keys().next().value); },
  logger,
}, { answerGroups: config.answerGroups, maxMediaBytes: config.maxMediaBytes });

function chatFor(to) {
  const key = String(to);
  if (chats.has(key)) return chats.get(key);
  if (key.includes('@')) return key;
  const d = key.replace(/\D/g, '');
  return chats.get(d) || `${d}@s.whatsapp.net`;
}

const formatCode = (code) => (code && code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

function printPairingCode(code, phone) {
  const line = '='.repeat(52);
  console.log(`\n${line}\n  WhatsApp pairing code for ${maskNumber(phone)}:   ${code}\n${line}`);
  console.log('  On that phone: WhatsApp > Settings > Linked devices > Link a device');
  console.log('  > "Link with phone number instead" > enter the code above.');
  console.log('  The code works for about 5 minutes. A new one is printed if it expires.\n');
}

function waitForQr(timeoutMs = 30000) {
  if (state.qr) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WhatsApp did not offer a login in time; check the internet connection')), timeoutMs);
    state.qrWaiters.push(() => { clearTimeout(timer); resolve(); });
  });
}

async function pair(phone) {
  if (state.registered) return { linked: true };
  if (!state.sock) throw new Error('bridge is still starting');
  await waitForQr();
  const code = formatCode(await state.sock.requestPairingCode(phone));
  state.pairing = { code, phone: maskNumber(phone), at: new Date().toISOString() };
  printPairingCode(code, phone);
  return { code, expiresInSeconds: 300 };
}

function scheduleReconnect(delayMs) {
  clearTimeout(state.reconnectTimer);
  state.reconnects += 1;
  logger.info({ inSeconds: Math.round(delayMs / 1000) }, 'reconnecting');
  state.reconnectTimer = setTimeout(() => connect().catch((err) => {
    logger.error({ err: err.message }, 'reconnect failed');
    scheduleReconnect(Math.min(state.backoffMs *= 2, 60000));
  }), delayMs);
}

function forgetSession() {
  if (!fs.existsSync(config.authDir)) return;
  const backup = `${config.authDir}.logged-out-${Date.now()}`;
  fs.renameSync(config.authDir, backup);
  logger.warn({ backup }, 'WhatsApp logged this bridge out; the old session was moved aside. Link again with a new pairing code.');
}

async function connect() {
  const { state: auth, saveCreds } = await useMultiFileAuthState(config.authDir);
  let version;
  try {
    ({ version } = await fetchLatestBaileysVersion());
  } catch {
    version = undefined; // fall back to the version Baileys ships with
  }
  state.qr = null;
  state.autoPairedThisSocket = false;
  state.registered = Boolean(auth.creds.registered);

  const sock = makeWASocket({
    version,
    auth: { creds: auth.creds, keys: makeCacheableSignalKeyStore(auth.keys, quiet) },
    logger: quiet,
    browser: Browsers.windows('Chrome'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    qrTimeout: 60000, // each login offer lives a minute: time to type a pairing code
    getMessage: async () => undefined,
  });
  state.sock = sock;

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      state.qr = qr;
      state.qrWaiters.splice(0).forEach((fn) => fn());
      if (config.pairPhone && !state.registered && !state.autoPairedThisSocket) {
        state.autoPairedThisSocket = true;
        try {
          const code = formatCode(await sock.requestPairingCode(config.pairPhone));
          state.pairing = { code, phone: maskNumber(config.pairPhone), at: new Date().toISOString() };
          printPairingCode(code, config.pairPhone);
        } catch (err) {
          logger.error({ err: err.message }, 'could not get a pairing code');
        }
      } else if (!config.pairPhone && !state.pairing) {
        console.log('\nNot linked yet. Scan this QR in WhatsApp > Linked devices > Link a device,');
        console.log('or set PAIR_PHONE in .env (or open the console\'s WhatsApp Bot page) to link with a code instead.\n');
        qrcode.generate(qr, { small: true });
      }
    }
    if (connection === 'open') {
      state.connected = true;
      state.registered = true;
      state.qr = null;
      state.pairing = null;
      state.backoffMs = 1000;
      state.lastConnectedAt = new Date().toISOString();
      state.me = maskNumber(digitsOf(sock.user?.id));
      logger.info({ as: state.me }, 'WhatsApp connected; answering messages');
    }
    if (connection === 'close') {
      state.connected = false;
      if (state.sock === sock) state.sock = null;
      const code = lastDisconnect?.error?.output?.statusCode;
      const reason = REASONS[code] || lastDisconnect?.error?.message || 'unknown';
      state.lastDisconnect = { code, reason, at: new Date().toISOString() };
      logger.warn({ code, reason }, 'WhatsApp connection closed');
      if (state.stopping) return;
      if (code === DisconnectReason.loggedOut) {
        state.registered = false;
        forgetSession();
        scheduleReconnect(2000);
      } else if (code === DisconnectReason.restartRequired) {
        scheduleReconnect(500); // normal right after linking
      } else if (code === DisconnectReason.connectionReplaced) {
        logger.error('Another copy of this bridge (or WhatsApp Web with the same session) took over. Close the other one; retrying in 60 s.');
        scheduleReconnect(60000);
      } else if (code === DisconnectReason.forbidden) {
        logger.error('WhatsApp refused this account (403). It may be restricted; check the phone. Retrying in 5 minutes.');
        scheduleReconnect(300000);
      } else {
        scheduleReconnect(state.backoffMs);
        state.backoffMs = Math.min(state.backoffMs * 2, 60000);
      }
    }
  });

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return; // history sync and our own sends are not questions
    for (const msg of messages) handler.handle(msg);
  });
}

function status() {
  return {
    connected: state.connected,
    registered: state.registered,
    me: state.me,
    pairing: state.pairing,
    qrAvailable: Boolean(state.qr),
    startedAt: state.startedAt,
    lastConnectedAt: state.lastConnectedAt,
    lastDisconnect: state.lastDisconnect,
    reconnects: state.reconnects,
    stats: handler.stats,
    backendUrl: config.backendUrl,
  };
}

// --- start ------------------------------------------------------------------------------------

async function main() {
  const i = process.argv.indexOf('--pair');
  if (i !== -1) {
    let phone = (process.argv[i + 1] || config.pairPhone || '').replace(/\D/g, '');
    if (!phone) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      phone = (await rl.question('Your WhatsApp number with country code (e.g. 919876543210): ')).replace(/\D/g, '');
      rl.close();
    }
    config.pairPhone = phone;
  }

  const server = createServer({
    status,
    qr: () => state.qr,
    pair,
    send: async (to, text) => {
      const jid = chatFor(to);
      await sendText(jid, text);
      await state.sock?.sendPresenceUpdate('paused', jid).catch(() => {});
    },
  }, { token: config.token });
  server.on('error', (err) => {
    logger.error({ err: err.message }, `could not listen on ${config.host}:${config.port} (is another bridge running?)`);
    process.exit(1);
  });
  server.listen(config.port, config.host, () => logger.info(`bridge API on http://${config.host}:${config.port}, backend ${config.backendUrl}`));

  await connect();

  const stop = () => {
    state.stopping = true;
    logger.info('stopping');
    clearTimeout(state.reconnectTimer);
    server.close();
    try { state.sock?.end(undefined); } catch { /* already closed */ }
    setTimeout(() => process.exit(0), 500);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

process.on('unhandledRejection', (err) => logger.error({ err: err?.message || String(err) }, 'unhandled rejection (kept running)'));
process.on('uncaughtException', (err) => logger.error({ err: err?.message || String(err) }, 'uncaught exception (kept running)'));

main().catch((err) => {
  logger.error({ err: err.message }, 'bridge failed to start');
  process.exit(1);
});
