import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createSession } from '../src/session.js';
import { normalizePhone, plausiblePhone } from '../src/phone.js';

const REASONS = { connectionClosed: 428, connectionLost: 408, timedOut: 408, loggedOut: 401, connectionReplaced: 440, restartRequired: 515, forbidden: 403 };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// A stand-in for a Baileys socket: offers a login as soon as it exists, like WhatsApp does.
class FakeSocket {
  constructor(auth) {
    this.auth = auth;
    this.listeners = {};
    this.ended = false;
    this.codeRequests = [];
    this.ev = { on: (name, fn) => { (this.listeners[name] ||= []).push(fn); } };
    setImmediate(() => { if (!this.ended && !auth.creds.account) this.offer(); });
  }
  emit(name, value) { for (const fn of this.listeners[name] || []) fn(value); }
  offer() { this.emit('connection.update', { qr: `2@ref-${Math.random()}` }); }
  async requestPairingCode(phone) {
    this.codeRequests.push(phone);
    this.auth.creds.me = { id: `${phone}@s.whatsapp.net`, name: '~' }; // what Baileys saves before the phone confirms
    this.emit('creds.update', {});
    return 'ABCD1234';
  }
  close(statusCode) {
    this.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode } } } });
  }
  end() { if (!this.ended) { this.ended = true; this.close(REASONS.connectionClosed); } }
  linkedByPhone() { // the phone typed the code: pair-success, then WhatsApp asks for a restart
    Object.assign(this.auth.creds, { registered: true, account: { details: 'signed' } });
    this.emit('creds.update', {});
    this.close(REASONS.restartRequired);
  }
  open(id = '919876543210:7@s.whatsapp.net') { this.user = { id }; this.emit('connection.update', { connection: 'open' }); }
}

function fakeWhatsApp(savedCreds = null) {
  const disk = { creds: savedCreds };
  const sockets = [];
  const logs = [];
  const log = { info: (...a) => logs.push(['info', ...a]), warn: (...a) => logs.push(['warn', ...a]), error: (...a) => logs.push(['error', ...a]) };
  const deps = {
    openAuth: async () => {
      const creds = disk.creds ? structuredClone(disk.creds) : { noiseKey: `key-${Math.random()}` };
      return { creds, keys: {}, saveCreds: async () => { disk.creds = structuredClone(creds); } };
    },
    makeSocket: (auth) => { const s = new FakeSocket(auth); sockets.push(s); return s; },
    discardUnlinked: () => { if (!disk.creds?.account) disk.creds = null; },
    forgetLinked: () => { disk.creds = null; },
    reasons: REASONS,
    log,
    expired: [],
  };
  deps.onCodeExpired = (phone) => deps.expired.push(phone);
  return { disk, sockets, logs, deps };
}

const fast = { delays: { restart: 5, unlinked: 5, loggedOut: 5 } };

test('a code is asked for on a fresh connection and shown with its expiry', async () => {
  const wa = fakeWhatsApp();
  const session = createSession(wa.deps, fast);
  await session.start();
  await tick(5);
  const first = wa.sockets[0];

  const res = await session.pair('919876543210');
  assert.equal(res.code, 'ABCD-1234');
  assert.equal(res.phone, '+91 ••••• 3210');
  assert.ok(res.expiresInSeconds > 240 && res.expiresInSeconds <= 360, `expires in ${res.expiresInSeconds}s`);
  assert.equal(first.ended, true, 'the old connection is retired');
  assert.equal(wa.sockets.length, 2);
  assert.deepEqual(wa.sockets[1].codeRequests, ['919876543210']);
  assert.equal(session.status().pairing.code, 'ABCD-1234');
  assert.equal(session.status().registered, false);
  assert.equal(wa.sockets.length, 2, 'retiring the old connection does not start another');
  session.stop();
});

test('a code whose connection closes is cleared, and the next connection starts clean', async () => {
  const wa = fakeWhatsApp();
  const session = createSession(wa.deps, fast);
  await session.start();
  await session.pair('919876543210');
  assert.ok(wa.disk.creds.me, 'asking for a code saved the number');

  wa.sockets[1].close(REASONS.timedOut); // all six login offers used up
  assert.equal(session.status().pairing, null);
  assert.ok(session.status().pairingExpiredAt);
  assert.deepEqual(wa.deps.expired, ['+91 ••••• 3210']);
  await tick(30);
  assert.equal(wa.sockets.length, 3, 'a fresh connection replaces it');
  assert.equal(wa.sockets[2].auth.creds.me, undefined, 'the unfinished pairing is not reused');
  assert.equal(session.status().qrAvailable, true);
  session.stop();
});

test('an unfinished pairing saved by an older run is thrown away at start', async () => {
  const wa = fakeWhatsApp({ noiseKey: 'old', me: { id: '919876543210@s.whatsapp.net', name: '~' }, pairingCode: 'ABCD1234' });
  const session = createSession(wa.deps, fast);
  await session.start();
  assert.equal(wa.sockets[0].auth.creds.me, undefined);
  assert.notEqual(wa.sockets[0].auth.creds.noiseKey, 'old');
  assert.equal(session.status().registered, false);
  session.stop();
});

test('a linked session is kept and pairing is refused', async () => {
  const linked = { noiseKey: 'kept', me: { id: '919876543210:7@s.whatsapp.net' }, account: { details: 'signed' } };
  const wa = fakeWhatsApp(linked);
  const session = createSession(wa.deps, fast);
  await session.start();
  assert.equal(wa.sockets[0].auth.creds.noiseKey, 'kept');
  assert.equal(session.status().registered, true);
  assert.deepEqual(await session.pair('919876543210'), { linked: true });
  assert.equal(wa.sockets.length, 1);
  wa.deps.discardUnlinked(); // even if called, a linked session survives
  assert.equal(wa.disk.creds.noiseKey, 'kept');
  session.stop();
});

test('typing the code links the bridge: restart, then online', async () => {
  const wa = fakeWhatsApp();
  const session = createSession(wa.deps, fast);
  await session.start();
  await session.pair('919876543210');
  wa.sockets[1].linkedByPhone();
  await tick(0);
  assert.equal(session.status().registered, true);
  assert.equal(session.status().pairing, null);
  await tick(30);
  assert.equal(wa.sockets.length, 3);
  assert.ok(wa.sockets[2].auth.creds.account, 'the restart logs in with the new link');
  wa.sockets[2].open();
  assert.equal(session.status().connected, true);
  assert.equal(session.status().me, '+91 ••••• 3210');
  assert.equal(session.qr, null);
  session.stop();
});

test('PAIR_PHONE asks for a code once per start, not on every reconnect', async () => {
  const wa = fakeWhatsApp();
  const session = createSession(wa.deps, { ...fast, pairPhone: '919876543210' });
  await session.start();
  await tick(5);
  assert.deepEqual(wa.sockets[0].codeRequests, ['919876543210']);
  assert.equal(session.status().pairing.code, 'ABCD-1234');
  wa.sockets[0].close(REASONS.timedOut);
  await tick(30);
  assert.equal(wa.sockets.length, 2);
  assert.deepEqual(wa.sockets[1].codeRequests, []);
  assert.equal(session.status().pairing, null);
  session.stop();
});

test('a double click gets one code, and old connections stay quiet', async () => {
  const wa = fakeWhatsApp();
  const session = createSession(wa.deps, fast);
  await session.start();
  const [a, b] = await Promise.all([session.pair('919876543210'), session.pair('919876543210')]);
  assert.equal(a, b);
  assert.equal(wa.sockets.length, 2);
  wa.sockets[0].close(REASONS.timedOut); // a late event from the retired connection
  await tick(30);
  assert.equal(wa.sockets.length, 2, 'no reconnect for a retired connection');
  assert.equal(session.status().pairing.code, 'ABCD-1234', 'the live code is untouched');
  session.stop();
});

test('a connection that closes before offering a login fails the request quickly and recovers', async () => {
  const wa = fakeWhatsApp();
  wa.deps.makeSocket = (auth) => {
    const s = new FakeSocket(auth);
    s.offer = () => s.close(REASONS.connectionLost); // network drops before WhatsApp offers a login
    wa.sockets.push(s);
    return s;
  };
  const session = createSession(wa.deps, fast);
  await session.start();
  await assert.rejects(session.pair('919876543210'), /closed/);
  await tick(30);
  assert.ok(wa.sockets.length >= 3, 'keeps reconnecting');
  session.stop();
});

test('numbers are normalised the way WhatsApp expects', () => {
  assert.equal(normalizePhone('9876543210'), '919876543210');
  assert.equal(normalizePhone('+91 98765 43210'), '919876543210');
  assert.equal(normalizePhone('098765 43210'), '919876543210');
  assert.equal(normalizePhone('0091 9876543210'), '919876543210');
  assert.equal(normalizePhone('+44 7700 900123'), '447700900123');
  assert.equal(normalizePhone('9876543210', ''), '9876543210', 'no default country when switched off');
  assert.equal(normalizePhone('9876543210', '1'), '19876543210');
  assert.ok(plausiblePhone('919876543210'));
  assert.ok(!plausiblePhone('12345'));
  assert.ok(!plausiblePhone('0919876543210'));
  assert.ok(!plausiblePhone(''));
});
