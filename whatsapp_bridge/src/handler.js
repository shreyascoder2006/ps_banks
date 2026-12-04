// What happens to one incoming WhatsApp message. Kept free of the Baileys socket so it can be
// tested with a fake one: the bridge only moves bytes, the backend decides what to say.

const WRAPPERS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension',
  'documentWithCaptionMessage', 'editedMessage'];

export const OFFLINE_TEXT = 'Aurus is offline for a moment. Please send your question again in a few minutes.';

/** Peel the wrappers WhatsApp puts around disappearing, view-once and captioned messages. */
export function unwrap(message) {
  let m = message;
  for (let i = 0; m && i < 5; i += 1) {
    const key = WRAPPERS.find((k) => m[k]?.message);
    if (!key) break;
    m = m[key].message;
  }
  return m || {};
}

export const digitsOf = (jid = '') => String(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
export const isPhoneJid = (jid = '') => String(jid).endsWith('@s.whatsapp.net');
export const maskNumber = (n = '') => (n.length >= 8 ? `+${n.slice(0, 2)} ••••• ${n.slice(-4)}` : 'unknown');

/**
 * Turns a Baileys message into what the backend needs, or { skip: reason }.
 * `chatJid` is where the reply goes (it may be a privacy id ending in @lid);
 * `phone` is the sender's number when WhatsApp shares it (used for staff numbers).
 */
export function describe(msg, { answerGroups = false } = {}) {
  const key = msg?.key || {};
  const chatJid = key.remoteJid || '';
  if (!msg?.message) return { skip: 'empty' };
  if (key.fromMe) return { skip: 'from-me' };
  if (chatJid === 'status@broadcast' || chatJid.endsWith('@broadcast')) return { skip: 'status' };
  if (chatJid.endsWith('@newsletter')) return { skip: 'newsletter' };
  const group = chatJid.endsWith('@g.us');
  if (group && !answerGroups) return { skip: 'group' };

  const senderJid = group ? key.participant || '' : chatJid;
  const alt = group ? key.participantAlt : key.remoteJidAlt;
  const phoneJid = [senderJid, alt].find(isPhoneJid);
  const phone = phoneJid ? digitsOf(phoneJid) : '';

  const m = unwrap(msg.message);
  if (m.protocolMessage || m.reactionMessage || m.pollUpdateMessage || m.senderKeyDistributionMessage && Object.keys(m).length === 1) {
    return { skip: 'system' };
  }
  const text = (m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption
    || m.documentMessage?.caption || m.buttonsResponseMessage?.selectedDisplayText
    || m.listResponseMessage?.title || m.templateButtonReplyMessage?.selectedDisplayText || '').trim();

  let media = null;
  if (m.audioMessage) media = { kind: 'audio', mime: m.audioMessage.mimetype || 'audio/ogg', filename: 'voice.ogg', size: Number(m.audioMessage.fileLength || 0) };
  else if (m.documentMessage) media = { kind: 'document', mime: m.documentMessage.mimetype || '', filename: m.documentMessage.fileName || 'document', size: Number(m.documentMessage.fileLength || 0) };
  else if (m.imageMessage) media = { kind: 'image', mime: m.imageMessage.mimetype || 'image/jpeg', filename: 'image.jpg', size: 0 };
  else if (m.videoMessage) media = { kind: 'video', mime: m.videoMessage.mimetype || 'video/mp4', filename: 'video.mp4', size: 0 };
  else if (m.stickerMessage) return { skip: 'sticker' };

  if (!text && !media) return { skip: 'unsupported' };
  return {
    id: key.id,
    chatJid,
    phone,
    from: phone || digitsOf(senderJid) || senderJid,
    name: msg.pushName || '',
    text,
    media,
    group,
  };
}

/** Remembers recent message ids: WhatsApp re-delivers after reconnects, and each message gets one answer. */
export function makeDeduper(limit = 5000) {
  const seen = new Set();
  return (id) => {
    if (!id) return false;
    if (seen.has(id)) return true;
    seen.add(id);
    if (seen.size > limit) seen.delete(seen.values().next().value);
    return false;
  };
}

/**
 * The message pipeline. `deps`:
 *   send(jid, text, quoted?)        -> Promise
 *   presence(type, jid)             -> Promise   ('composing' | 'paused')
 *   markRead(keys)                  -> Promise
 *   download(msg)                   -> Promise<Buffer>
 *   forward(payload)                -> Promise<{ reply, deferred, ... }>  (POST /whatsapp/incoming)
 *   rememberChat(from, chatJid)     -> void      (so deferred answers find the chat)
 *   logger
 */
export function createHandler(deps, options = {}) {
  const { answerGroups = false, maxMediaBytes = 8 * 1024 * 1024 } = options;
  const isDuplicate = makeDeduper();
  const queues = new Map(); // one chain per chat: answers stay in order and never interleave
  const offlineNoticeAt = new Map();
  const stats = { received: 0, answered: 0, skipped: 0, failed: 0, lastMessageAt: null };

  async function handleOne(msg) {
    const info = describe(msg, { answerGroups });
    if (info.skip) {
      stats.skipped += 1;
      return { skipped: info.skip };
    }
    if (isDuplicate(info.id)) {
      stats.skipped += 1;
      return { skipped: 'duplicate' };
    }
    stats.received += 1;
    stats.lastMessageAt = new Date().toISOString();
    deps.rememberChat?.(info.from, info.chatJid);
    deps.logger?.info({ from: maskNumber(info.phone), media: info.media?.kind, chars: info.text.length }, 'message in');

    await deps.markRead?.([msg.key]).catch(() => {});
    await deps.presence?.('composing', info.chatJid).catch(() => {});

    const payload = { from: info.from, chat: info.chatJid, name: info.name, text: info.text, messageId: info.id };
    if (info.media) {
      const { kind, mime, filename, size } = info.media;
      if (['audio', 'document'].includes(kind) && size <= maxMediaBytes) {
        try {
          const buffer = await deps.download(msg);
          payload.media = { kind, mime, filename, data: Buffer.from(buffer).toString('base64') };
        } catch (err) {
          deps.logger?.warn({ err: err?.message }, 'media download failed');
          await deps.send(info.chatJid, "I couldn't download that attachment. Please send it again or type your question.", msg);
          await deps.presence?.('paused', info.chatJid).catch(() => {});
          stats.failed += 1;
          return { error: 'download' };
        }
      } else if (['audio', 'document'].includes(kind)) {
        await deps.send(info.chatJid, `That file is too large for me (limit ${Math.round(maxMediaBytes / 1048576)} MB). Please type your question.`, msg);
        await deps.presence?.('paused', info.chatJid).catch(() => {});
        return { error: 'too-large' };
      } else {
        payload.media = { kind, mime, filename, data: '' }; // the backend explains what it can read
      }
    }

    let answer;
    try {
      answer = await deps.forward(payload);
    } catch (err) {
      stats.failed += 1;
      deps.logger?.warn({ err: err?.message }, 'backend unreachable');
      const last = offlineNoticeAt.get(info.chatJid) || 0;
      if (Date.now() - last > 10 * 60 * 1000) { // at most one "offline" notice per chat every 10 minutes
        offlineNoticeAt.set(info.chatJid, Date.now());
        await deps.send(info.chatJid, OFFLINE_TEXT, msg).catch(() => {});
      }
      await deps.presence?.('paused', info.chatJid).catch(() => {});
      return { error: 'backend' };
    }

    if (answer?.reply) {
      await deps.send(info.chatJid, answer.reply, msg);
      stats.answered += 1;
    }
    // A deferred answer arrives later through POST /send; keep "typing..." on until then.
    if (!answer?.deferred) await deps.presence?.('paused', info.chatJid).catch(() => {});
    return { replied: Boolean(answer?.reply), deferred: Boolean(answer?.deferred) };
  }

  function handle(msg) {
    const chat = msg?.key?.remoteJid || 'unknown';
    const previous = queues.get(chat) || Promise.resolve();
    const next = previous.catch(() => {}).then(() => handleOne(msg)).catch((err) => {
      stats.failed += 1;
      deps.logger?.error({ err: err?.message }, 'message handling failed');
      return { error: 'internal' };
    });
    queues.set(chat, next);
    next.finally(() => { if (queues.get(chat) === next) queues.delete(chat); });
    return next;
  }

  return { handle, stats };
}
