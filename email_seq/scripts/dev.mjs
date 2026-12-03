#!/usr/bin/env node
/**
 * One command to run the Email Sequencing module for local development:
 *
 *     cd email_seq && npm run dev
 *
 *   1. creates backend/.env and frontend/.env from the examples if they are missing
 *      (with freshly generated secrets, so nothing has to be edited to get started),
 *   2. checks that MongoDB and Redis are reachable and, if not, says exactly what to run,
 *   3. starts the API (http://localhost:5000) and the UI (http://localhost:5174),
 *      waits until the API answers, and stops both when you press Ctrl+C.
 *
 * Flags:  --no-check   skip the MongoDB/Redis reachability check
 * No dependencies beyond Node itself; works on Windows, macOS and Linux.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BACKEND_ENV = join(ROOT, 'backend', '.env');
const FRONTEND_ENV = join(ROOT, 'frontend', '.env');
const isWindows = process.platform === 'win32';
const skipCheck = process.argv.includes('--no-check');

const c = (code, s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = (s) => c(1, s);
const green = (s) => c(32, s);
const red = (s) => c(31, s);
const dim = (s) => c(2, s);

// ── 1. env files ──────────────────────────────────────────────────────────────
function ensureEnvFiles() {
  if (!existsSync(BACKEND_ENV)) {
    let text = readFileSync(join(ROOT, 'backend', '.env.example'), 'utf8');
    const secrets = {
      JWT_SECRET: randomBytes(36).toString('hex'),
      JWT_REFRESH_SECRET: randomBytes(36).toString('hex'),
      ENCRYPTION_KEY: randomBytes(16).toString('hex'), // exactly 32 characters, as the API requires
    };
    for (const [key, value] of Object.entries(secrets)) {
      text = text.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`);
    }
    writeFileSync(BACKEND_ENV, text);
    console.log(`${green('✔')} created backend/.env with generated secrets ${dim('(add your SMTP_* details there to send real mail)')}`);
  }
  if (!existsSync(FRONTEND_ENV) && existsSync(join(ROOT, 'frontend', '.env.example'))) {
    copyFileSync(join(ROOT, 'frontend', '.env.example'), FRONTEND_ENV);
    console.log(`${green('✔')} created frontend/.env`);
  }
}

function envValue(key, fallback = '') {
  const match = readFileSync(BACKEND_ENV, 'utf8').match(new RegExp(`^${key}=(.*)$`, 'm'));
  return match ? match[1].trim().replace(/^["']|["']$/g, '') : fallback;
}

// ── 2. dependencies are reachable ─────────────────────────────────────────────
const canConnect = (host, port, timeout = 1500) =>
  new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(timeout, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });

function target(url, defaultPort) {
  try {
    const u = new URL(url);
    if (u.protocol.endsWith('srv:')) return null; // Atlas "+srv" URLs resolve via DNS: nothing to probe
    return { host: u.hostname, port: Number(u.port) || defaultPort };
  } catch {
    return null;
  }
}

async function checkServices() {
  const wanted = [
    { name: 'MongoDB', key: 'MONGO_URI', t: target(envValue('MONGO_URI', 'mongodb://localhost:27017'), 27017) },
    { name: 'Redis', key: 'REDIS_URL', t: target(envValue('REDIS_URL', 'redis://localhost:6379'), 6379) },
  ];
  const missing = [];
  for (const { name, key, t } of wanted) {
    if (!t) continue;
    if (await canConnect(t.host, t.port)) console.log(`${green('✔')} ${name} is reachable at ${t.host}:${t.port}`);
    else missing.push({ name, key, ...t });
  }
  if (!missing.length) return;

  console.error(`\n${red('✖')} ${bold(missing.map((m) => m.name).join(' and '))} ${missing.length > 1 ? 'are' : 'is'} not running:`);
  for (const m of missing) console.error(`    ${m.name}: nothing is listening on ${m.host}:${m.port}`);
  console.error(`
The Email Sequencing module stores data in MongoDB and runs its send queue on Redis.
Start them with ONE of these:

  ${bold('A) Docker')}  (Docker Desktop on Windows/macOS)
      docker compose up -d            ${dim('# run from the email_seq folder; starts MongoDB 7 and Redis 7')}

  ${bold('B) Installed locally')}  start the MongoDB and Redis services you already have

  ${bold('C) Hosted, no install')}  free tiers of MongoDB Atlas and Upstash Redis:
      put their connection strings in backend/.env  ${dim('(MONGO_URI=..., REDIS_URL=...)')}

Then run ${bold('npm run dev')} again.  ${dim('(--no-check skips this test)')}
`);
  process.exit(1);
}

// ── 3. run API + UI ───────────────────────────────────────────────────────────
const children = [];

function run(label, color, workspace) {
  const child = spawn('npm', ['run', 'dev', `--workspace=${workspace}`], { cwd: ROOT, shell: true, env: process.env });
  children.push(child);
  const prefix = c(color, `[${label}]`);
  const pipe = (stream, out) => {
    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) if (line.trim()) out.write(`${prefix} ${line}\n`);
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (shuttingDown) return;
    console.error(`\n${red('✖')} ${label} stopped (exit code ${code}). Scroll up for the reason, fix it and run npm run dev again.`);
    shutdown(code || 1);
  });
}

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (child.exitCode !== null || !child.pid) continue;
    if (isWindows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 300);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

async function waitForApi(url, seconds = 90) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline && !shuttingDown) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

async function main() {
  if (!existsSync(join(ROOT, 'node_modules'))) {
    console.log('Installing dependencies (first run only)…');
    const install = spawnSync('npm', ['install'], { cwd: ROOT, shell: true, stdio: 'inherit', env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: '1' } });
    if (install.status !== 0) process.exit(install.status || 1);
  }
  ensureEnvFiles();
  if (!skipCheck) await checkServices();

  const port = envValue('PORT', '5000');
  const apiPrefix = envValue('API_PREFIX', '/api');
  run('api', '36', 'backend');
  run('ui ', '35', 'frontend');

  if (await waitForApi(`http://localhost:${port}${apiPrefix}/health/ping`)) {
    console.log(`\n${green('✔')} ${bold('Email Sequencing is running')}`);
    console.log(`    API  http://localhost:${port}${apiPrefix}`);
    console.log(`    UI   http://localhost:5174   ${dim('← "Run campaign" in ps_banks sends you here')}`);
    console.log(dim('    Press Ctrl+C to stop.\n'));
  } else if (!shuttingDown) {
    console.error(`\n${red('✖')} The API did not answer within 90 seconds. Check the [api] lines above.`);
  }
}

main();
