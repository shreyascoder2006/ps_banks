import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const flag = (name, fallback) => ['1', 'true', 'yes', 'on'].includes(String(process.env[name] ?? fallback).trim().toLowerCase());

export const config = {
  backendUrl: (process.env.BACKEND_URL || 'http://127.0.0.1:8000').replace(/\/+$/, ''),
  // Shared secret with the backend (WHATSAPP_BRIDGE_TOKEN in backend/.env). Sent on every
  // call to the backend and required on every call to this bridge when set.
  token: process.env.BRIDGE_TOKEN || '',
  host: process.env.BRIDGE_HOST || '127.0.0.1',
  port: Number(process.env.BRIDGE_PORT || 3100),
  // Your WhatsApp number with country code, digits only (e.g. 919876543210). When set and this
  // bridge is not linked yet, it prints an 8-character pairing code at start-up.
  pairPhone: (process.env.PAIR_PHONE || '').replace(/\D/g, ''),
  authDir: path.resolve(root, process.env.AUTH_DIR || 'auth_session'),
  answerGroups: flag('ANSWER_GROUPS', 'false'),
  maxMediaBytes: Number(process.env.MAX_MEDIA_MB || 8) * 1024 * 1024,
  backendTimeoutMs: Number(process.env.BACKEND_TIMEOUT_SECONDS || 90) * 1000,
  logLevel: process.env.LOG_LEVEL || 'info',
};
