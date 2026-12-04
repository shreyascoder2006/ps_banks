// The bridge's small HTTP API, called by the Aurus backend:
//   GET  /health   connection state (never secrets)
//   POST /send     { to, text }   push a deferred answer into a chat
//   POST /pair     { phone }      get an 8-character code to link this bridge to WhatsApp
//   GET  /qr       the current login QR as text and SVG (fallback: link by scanning)
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';

import { normalizePhone, plausiblePhone } from './phone.js';

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(Object.assign(new Error('invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function tokenOk(req, token) {
  if (!token) return true;
  const given = Buffer.from(String(req.headers['x-bridge-token'] || ''));
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}

/**
 * `bridge` provides: status() -> object, send(to, text) -> Promise, pair(phone) -> Promise<{code}>,
 * qr() -> string|null, and optionally qrSvg() -> Promise<string|null>.
 */
export function createServer(bridge, { token = '', defaultCountryCode = '91' } = {}) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://bridge');
    try {
      if (!tokenOk(req, token)) return json(res, 401, { error: 'bad bridge token' });
      if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, bridge.status());
      if (req.method === 'GET' && url.pathname === '/qr') {
        const qr = bridge.status().registered ? null : bridge.qr();
        return json(res, 200, { qr, svg: qr && bridge.qrSvg ? await bridge.qrSvg() : null });
      }
      if (req.method === 'POST' && url.pathname === '/send') {
        const { to, text } = await readBody(req);
        if (!to || !text) return json(res, 400, { error: 'to and text are required' });
        if (!bridge.status().connected) return json(res, 503, { error: 'WhatsApp is not connected' });
        await bridge.send(String(to), String(text));
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/pair') {
        const { phone } = await readBody(req);
        const digits = normalizePhone(phone, defaultCountryCode);
        if (!plausiblePhone(digits)) return json(res, 400, { error: 'enter the WhatsApp number with its country code, e.g. 919876543210' });
        if (bridge.status().registered) return json(res, 409, { error: 'already linked', linked: true });
        const result = await bridge.pair(digits);
        return json(res, 200, result);
      }
      return json(res, 404, { error: 'not found' });
    } catch (err) {
      return json(res, err.status || 500, { error: err.message || 'bridge error' });
    }
  });
}
