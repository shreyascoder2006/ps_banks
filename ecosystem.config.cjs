// Keeps the Aurus services running and restarts them if they stop (pm2).
//   npm install -g pm2
//   pm2 start ecosystem.config.cjs      (from the repo root)
//   pm2 logs  |  pm2 status  |  pm2 restart all  |  pm2 stop all
// Ollama runs on its own (the Ollama app on Windows/macOS, or `ollama serve`).
// The console UI (frontend) and the Email Sequencing module are started as usual.
const path = require('node:path');

const win = process.platform === 'win32';
const python = path.join(__dirname, 'backend', '.venv', win ? 'Scripts' : 'bin', win ? 'python.exe' : 'python');

module.exports = {
  apps: [
    {
      name: 'aurus-api',
      cwd: path.join(__dirname, 'backend'),
      script: python,
      args: '-m uvicorn app.main:app --host 127.0.0.1 --port 8000',
      interpreter: 'none',
      env: { PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }, // Hindi/Marathi text in logs on Windows
      autorestart: true,
      restart_delay: 3000,
      max_restarts: 50,
    },
    {
      name: 'aurus-whatsapp',
      cwd: path.join(__dirname, 'whatsapp_bridge'),
      script: 'src/index.js',
      autorestart: true,
      restart_delay: 5000,
      exp_backoff_restart_delay: 2000,
      max_restarts: 100,
      kill_timeout: 3000,
    },
  ],
};
