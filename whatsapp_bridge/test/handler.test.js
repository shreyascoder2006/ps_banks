import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createHandler, describe, OFFLINE_TEXT, unwrap } from '../src/handler.js';

let n = 0;
const key = (over = {}) => ({ remoteJid: '919811112222@s.whatsapp.net', fromMe: false, id: `3EB0${(n += 1)}`, ...over });
const textMsg = (text, over = {}) => ({ key: key(over), pushName: 'Asha', message: { conversation: text } });

function fakeDeps(answer = { reply: 'ok', deferred: false }) {
  const calls = { sent: [], presence: [], forwarded: [], read: 0 };
  const deps = {
    send: async (jid, text) => { calls.sent.push({ jid, text }); },
    presence: async (type, jid) => { calls.presence.push({ type, jid }); },
    markRead: async () => { calls.read += 1; },
    download: async () => Buffer.from('OggS fake voice'),
    forward: async (payload) => {
      calls.forwarded.push(payload);
      if (answer instanceof Error) throw answer;
      return typeof answer === 'function' ? answer(payload) : answer;
    },
    rememberChat: () => {},
  };
  return { deps, calls };
}

test('plain text goes to the backend and the reply comes back to the same chat', async () => {
  const { deps, calls } = fakeDeps({ reply: 'Block the card right away', deferred: false });
  const h = createHandler(deps);
  const res = await h.handle(textMsg('my debit card is stolen'));
  assert.deepEqual(res, { replied: true, deferred: false });
  assert.equal(calls.forwarded[0].from, '919811112222');
  assert.equal(calls.forwarded[0].text, 'my debit card is stolen');
  assert.equal(calls.forwarded[0].name, 'Asha');
  assert.deepEqual(calls.sent, [{ jid: '919811112222@s.whatsapp.net', text: 'Block the card right away' }]);
  assert.deepEqual(calls.presence.map((p) => p.type), ['composing', 'paused']);
});

test('disappearing and reply-style messages are unwrapped', () => {
  assert.equal(unwrap({ ephemeralMessage: { message: { extendedTextMessage: { text: 'hi' } } } }).extendedTextMessage.text, 'hi');
  const msg = { key: key(), message: { ephemeralMessage: { message: { extendedTextMessage: { text: 'what is KYC', contextInfo: {} } } } } };
  assert.equal(describe(msg).text, 'what is KYC');
});

test('privacy ids (@lid) reply to the chat but report the phone number when WhatsApp shares it', () => {
  const msg = { key: key({ remoteJid: '123456789012345@lid', remoteJidAlt: '919876543210@s.whatsapp.net' }), message: { conversation: 'hi' } };
  const info = describe(msg);
  assert.equal(info.chatJid, '123456789012345@lid');
  assert.equal(info.phone, '919876543210');
  assert.equal(info.from, '919876543210');
});

test('groups, status updates, our own messages, reactions and stickers are ignored', async () => {
  const { deps, calls } = fakeDeps();
  const h = createHandler(deps);
  const skipped = await Promise.all([
    h.handle(textMsg('hello all', { remoteJid: '1203630@g.us', participant: '919811112222@s.whatsapp.net' })),
    h.handle(textMsg('story', { remoteJid: 'status@broadcast' })),
    h.handle(textMsg('sent by me', { fromMe: true })),
    h.handle({ key: key(), message: { reactionMessage: { text: '👍' } } }),
    h.handle({ key: key(), message: { stickerMessage: {} } }),
    h.handle({ key: key(), message: null }),
  ]);
  assert.deepEqual(skipped.map((s) => s.skipped), ['group', 'status', 'from-me', 'system', 'sticker', 'empty']);
  assert.equal(calls.forwarded.length, 0);
});

test('groups are answered only when switched on', async () => {
  const { deps, calls } = fakeDeps();
  const h = createHandler(deps, { answerGroups: true });
  await h.handle(textMsg('hello all', { remoteJid: '1203630@g.us', participant: '919811112222@s.whatsapp.net' }));
  assert.equal(calls.forwarded[0].from, '919811112222');
  assert.equal(calls.sent[0].jid, '1203630@g.us');
});

test('the same message delivered twice is answered once', async () => {
  const { deps, calls } = fakeDeps();
  const h = createHandler(deps);
  const msg = textMsg('hi');
  await h.handle(msg);
  assert.deepEqual(await h.handle(msg), { skipped: 'duplicate' });
  assert.equal(calls.sent.length, 1);
});

test('voice notes are downloaded and sent as base64 audio', async () => {
  const { deps, calls } = fakeDeps();
  const h = createHandler(deps);
  await h.handle({ key: key(), message: { audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true, fileLength: 9000 } } });
  const media = calls.forwarded[0].media;
  assert.equal(media.kind, 'audio');
  assert.equal(Buffer.from(media.data, 'base64').toString(), 'OggS fake voice');
});

test('a PDF keeps its caption as the question; oversized files are declined without downloading', async () => {
  const { deps, calls } = fakeDeps();
  let downloads = 0;
  deps.download = async () => { downloads += 1; return Buffer.from('%PDF-1.4'); };
  const h = createHandler(deps, { maxMediaBytes: 1000 });
  await h.handle({ key: key(), message: { documentWithCaptionMessage: { message: { documentMessage: { mimetype: 'application/pdf', fileName: 'loan.pdf', caption: 'explain the charges', fileLength: 500 } } } } });
  assert.equal(calls.forwarded[0].text, 'explain the charges');
  assert.equal(calls.forwarded[0].media.filename, 'loan.pdf');
  await h.handle({ key: key(), message: { documentMessage: { mimetype: 'application/pdf', fileName: 'big.pdf', fileLength: 5000 } } });
  assert.equal(downloads, 1);
  assert.match(calls.sent.at(-1).text, /too large/);
});

test('images are passed on without bytes so the backend can explain what it reads', async () => {
  const { deps, calls } = fakeDeps();
  await createHandler(deps).handle({ key: key(), message: { imageMessage: { mimetype: 'image/jpeg' } } });
  assert.deepEqual(calls.forwarded[0].media, { kind: 'image', mime: 'image/jpeg', filename: 'image.jpg', data: '' });
});

test('a failed media download tells the customer instead of going silent', async () => {
  const { deps, calls } = fakeDeps();
  deps.download = async () => { throw new Error('410 gone'); };
  const res = await createHandler(deps).handle({ key: key(), message: { audioMessage: { mimetype: 'audio/ogg', fileLength: 10 } } });
  assert.deepEqual(res, { error: 'download' });
  assert.match(calls.sent[0].text, /couldn't download/);
  assert.equal(calls.forwarded.length, 0);
});

test('backend down: one polite notice per chat, not one per message', async () => {
  const { deps, calls } = fakeDeps(new Error('ECONNREFUSED'));
  const h = createHandler(deps);
  await h.handle(textMsg('hi'));
  await h.handle(textMsg('hello?'));
  assert.deepEqual(calls.sent.map((s) => s.text), [OFFLINE_TEXT]);
  assert.equal(h.stats.failed, 2);
});

test('deferred answers keep "typing..." on; the answer arrives later through /send', async () => {
  const { deps, calls } = fakeDeps({ reply: 'Got it, looking that up for you...', deferred: true });
  const res = await createHandler(deps).handle(textMsg('write a poem about savings'));
  assert.deepEqual(res, { replied: true, deferred: true });
  assert.deepEqual(calls.presence.map((p) => p.type), ['composing']);
});

test('messages from one chat are answered in order even when the backend is slow for the first', async () => {
  const order = [];
  const { deps } = fakeDeps(async (payload) => {
    if (payload.text === 'first') await new Promise((r) => setTimeout(r, 50));
    order.push(payload.text);
    return { reply: payload.text };
  });
  const h = createHandler(deps);
  await Promise.all([h.handle(textMsg('first')), h.handle(textMsg('second'))]);
  assert.deepEqual(order, ['first', 'second']);
});

test('one bad message does not stop the next one', async () => {
  const { deps, calls } = fakeDeps();
  let first = true;
  deps.send = async (jid, text) => {
    if (first) { first = false; throw new Error('socket hiccup'); }
    calls.sent.push({ jid, text });
  };
  const h = createHandler(deps);
  assert.deepEqual(await h.handle(textMsg('one')), { error: 'internal' });
  assert.deepEqual(await h.handle(textMsg('two')), { replied: true, deferred: false });
});
