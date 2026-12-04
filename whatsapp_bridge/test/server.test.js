import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createServer } from '../src/server.js';

async function withServer(bridge, options, fn) {
  const server = createServer(bridge, options);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}

const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

function fakeBridge(over = {}) {
  const sent = [];
  return {
    sent,
    status: () => ({ connected: true, registered: true, ...over }),
    qr: () => 'qr-data',
    send: async (to, text) => { sent.push({ to, text }); },
    pair: async (phone) => ({ code: 'ABCD-EFGH', phone }),
  };
}

test('health and send work, and a token is required when one is set', async () => {
  const bridge = fakeBridge();
  await withServer(bridge, { token: 's3cret' }, async (base) => {
    assert.equal((await fetch(`${base}/health`)).status, 401);
    const ok = await fetch(`${base}/health`, { headers: { 'X-Bridge-Token': 's3cret' } });
    assert.equal((await ok.json()).connected, true);
    const sent = await post(`${base}/send`, { to: '919811112222', text: 'hello' }, { 'X-Bridge-Token': 's3cret' });
    assert.equal(sent.status, 200);
    assert.deepEqual(bridge.sent, [{ to: '919811112222', text: 'hello' }]);
  });
});

test('send is refused clearly while WhatsApp is disconnected', async () => {
  await withServer(fakeBridge({ connected: false }), {}, async (base) => {
    const res = await post(`${base}/send`, { to: '9198', text: 'hi' });
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /not connected/);
  });
});

test('pairing validates the number and refuses when already linked', async () => {
  await withServer(fakeBridge({ registered: false }), {}, async (base) => {
    assert.equal((await post(`${base}/pair`, { phone: '12345' })).status, 400);
    const res = await post(`${base}/pair`, { phone: '+91 98765 43210' });
    assert.deepEqual(await res.json(), { code: 'ABCD-EFGH', phone: '919876543210' });
    const local = await post(`${base}/pair`, { phone: '98765 43210' }); // no country code typed
    assert.equal((await local.json()).phone, '919876543210');
  });
  await withServer(fakeBridge({ registered: false }), { defaultCountryCode: '' }, async (base) => {
    assert.equal((await (await post(`${base}/pair`, { phone: '9876543210' })).json()).phone, '9876543210');
  });
  await withServer(fakeBridge(), {}, async (base) => {
    assert.equal((await post(`${base}/pair`, { phone: '919876543210' })).status, 409);
  });
});

test('the login QR is served as SVG only while unlinked', async () => {
  const bridge = { ...fakeBridge({ registered: false }), qrSvg: async () => '<svg>qr</svg>' };
  await withServer(bridge, {}, async (base) => {
    assert.deepEqual(await (await fetch(`${base}/qr`)).json(), { qr: 'qr-data', svg: '<svg>qr</svg>' });
  });
  await withServer({ ...fakeBridge(), qrSvg: async () => '<svg>qr</svg>' }, {}, async (base) => {
    assert.deepEqual(await (await fetch(`${base}/qr`)).json(), { qr: null, svg: null });
  });
});

test('bad JSON and unknown paths get clean errors', async () => {
  await withServer(fakeBridge(), {}, async (base) => {
    const bad = await fetch(`${base}/send`, { method: 'POST', body: '{nope' });
    assert.equal(bad.status, 400);
    assert.equal((await fetch(`${base}/nothing`)).status, 404);
  });
});
