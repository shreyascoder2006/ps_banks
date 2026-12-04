// Aurus WhatsApp bridge: links to a WhatsApp account as a "linked device" (like WhatsApp Web)
// and moves messages to and from the Aurus backend. Start with `npm start`.
//
// Linking (once): put your number in .env as PAIR_PHONE and start the bridge, or run
// `npm run pair -- 919876543210`, or use the WhatsApp Bot page in the console. Then on the
// phone: WhatsApp > Settings > Linked devices > Link a device > "Link with phone number instead".
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import pino from 'pino';
import QRCode from 'qrcode';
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
import { createHandler, maskNumber } from './handler.js';
import { normalizePhone, plausiblePhone } from './phone.js';
import { createServer } from './server.js';
import { createSession } from './session.js';

const logger = pino({ level: config.logLevel, transport: undefined, base: undefined, timestamp: pino.stdTimeFunctions.isoTime });
const quiet = pino({ level: 'warn' }); // Baileys is very chatty at info level

const QR_TIMEOUT_MS = 60000; // each login offer lives a minute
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

let session; // set in main()

async function sendText(jid, text, quoted) {
  const sock = session?.sock;
  if (!sock || !session.connected) throw new Error('WhatsApp is not connected');
  await sock.sendMessage(jid, { text }, quoted ? { quoted } : undefined);
}

const handler = createHandler({
  send: sendText,
  presence: (type, jid) => session?.sock?.sendPresenceUpdate(type, jid) ?? Promise.resolve(),
  markRead: (keys) => session?.sock?.readMessages(keys) ?? Promise.resolve(),
  download: (msg) => downloadMediaMessage(msg, 'buffer', {}, { logger: quiet, reuploadRequest: session.sock.updateMediaMessage }),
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

function printPairingCode(code, phone, minutes) {
  const line = '='.repeat(56);
  console.log(`\n${line}\n  WhatsApp pairing code for ${maskNumber(phone)}:   ${code}\n${line}`);
  console.log('  On that phone: WhatsApp > Settings > Linked devices > Link a device');
  console.log('  > "Link with phone number instead" > type the code above.');
  console.log(`  It works for about ${minutes} minutes. Need another? Use the console's WhatsApp Bot page.\n`);
}

function printQr(qr) {
  console.log('\nNot linked yet. Scan this QR in WhatsApp > Linked devices > Link a device,');
  console.log("or open the console's WhatsApp Bot page to link with a code instead.\n");
  qrcode.generate(qr, { small: true });
}

// A session that never finished linking holds nothing worth keeping. A linked one (creds.account)
// is never deleted here: only WhatsApp logging the device out moves it aside (forgetSession).
function discardUnlinked() {
  const file = path.join(config.authDir, 'creds.json');
  if (fs.existsSync(file)) {
    try {
      if (JSON.parse(fs.readFileSync(file, 'utf8')).account) return;
    } catch { // unreadable: keep it aside rather than guess
      fs.renameSync(config.authDir, `${config.authDir}.unreadable-${Date.now()}`);
      return;
    }
  }
  fs.rmSync(config.authDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

function forgetSession() {
  if (!fs.existsSync(config.authDir)) return;
  const backup = `${config.authDir}.logged-out-${Date.now()}`;
  fs.renameSync(config.authDir, backup);
  logger.warn({ backup }, 'WhatsApp logged this bridge out; the old session was moved aside. Link again with a new pairing code.');
}

// The WhatsApp Web version to announce: fetched once (a few seconds at most), else the bundled one.
let webVersion;
async function loadWebVersion() {
  const timeout = new Promise((resolve) => setTimeout(() => resolve({}), 5000).unref());
  const { version } = await Promise.race([fetchLatestBaileysVersion().catch(() => ({})), timeout]);
  webVersion = Array.isArray(version) ? version : undefined;
}

async function openAuth() {
  const { state: auth, saveCreds } = await useMultiFileAuthState(config.authDir);
  return { creds: auth.creds, keys: auth.keys, saveCreds };
}

function makeSocket(auth) {
  return makeWASocket({
    version: webVersion,
    auth: { creds: auth.creds, keys: makeCacheableSignalKeyStore(auth.keys, quiet) },
    logger: quiet,
    browser: Browsers.windows('Chrome'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    qrTimeout: QR_TIMEOUT_MS,
    getMessage: async () => undefined,
  });
}

// --- start ------------------------------------------------------------------------------------

async function main() {
  const i = process.argv.indexOf('--pair');
  if (i !== -1) {
    let phone = process.argv[i + 1] || process.env.PAIR_PHONE || '';
    if (!phone.replace(/\D/g, '')) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      phone = await rl.question('Your WhatsApp number with country code (e.g. 919876543210): ');
      rl.close();
    }
    config.pairPhone = normalizePhone(phone, config.defaultCountryCode);
  }
  if (config.pairPhone && !plausiblePhone(config.pairPhone)) {
    logger.error(`PAIR_PHONE "${config.pairPhone}" is not a full WhatsApp number; use the country code, e.g. 919876543210. Ignoring it.`);
    config.pairPhone = '';
  }

  await loadWebVersion();
  session = createSession({
    openAuth,
    makeSocket,
    discardUnlinked,
    forgetLinked: forgetSession,
    reasons: DisconnectReason,
    log: logger,
    onMessages: ({ messages, type }) => {
      if (type !== 'notify') return; // history sync and our own sends are not questions
      for (const msg of messages) handler.handle(msg);
    },
    printCode: printPairingCode,
    printQr,
    onCodeExpired: (phone) => logger.warn(`The pairing code for ${phone} was not entered in time and no longer works. Get a new one from the console's WhatsApp Bot page (or restart the bridge).`),
  }, { pairPhone: config.pairPhone, qrTimeoutMs: QR_TIMEOUT_MS });

  const server = createServer({
    status: () => ({ ...session.status(), stats: handler.stats, backendUrl: config.backendUrl }),
    qr: () => session.qr,
    qrSvg: async () => (session.qr ? QRCode.toString(session.qr, { type: 'svg', margin: 1, errorCorrectionLevel: 'L' }) : null),
    pair: (phone) => session.pair(phone),
    send: async (to, text) => {
      const jid = chatFor(to);
      await sendText(jid, text);
      await session.sock?.sendPresenceUpdate('paused', jid).catch(() => {});
    },
  }, { token: config.token, defaultCountryCode: config.defaultCountryCode });
  server.on('error', (err) => {
    logger.error({ err: err.message }, `could not listen on ${config.host}:${config.port} (is another bridge running?)`);
    process.exit(1);
  });
  server.listen(config.port, config.host, () => logger.info(`bridge API on http://${config.host}:${config.port}, backend ${config.backendUrl}`));

  await session.start();
  if (session.status().registered) logger.info('A linked session is saved; connecting to WhatsApp');

  const stop = () => {
    logger.info('stopping');
    session.stop();
    server.close();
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
