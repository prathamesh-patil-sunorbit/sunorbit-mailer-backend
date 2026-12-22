/* pm2 runs both programs and restarts them after a crash or a reboot.
   Expects the two repos side by side: <folder>/backend and <folder>/frontend.
   Start:   pm2 start backend/deploy/ecosystem.config.cjs
   Reload:  pm2 reload backend/deploy/ecosystem.config.cjs

   Ports come from backend/.env, so they can be changed on a server that already runs other apps:
     PORT=4410        the backend
     WEB_PORT=3410    the frontend (Nginx or Caddy passes visitors to this one)
   frontend/.env must then say BACKEND_URL=http://127.0.0.1:<PORT>, before `npm run build`. */
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

const root = path.join(__dirname, '..', '..');
let env = {};
try { env = parseEnv(fs.readFileSync(path.join(root, 'backend', '.env'), 'utf8')); } catch { }
const webPort = env.WEB_PORT || '3000';

module.exports = {
  apps: [
    {
      name: 'sunorbit-mailer-backend',
      cwd: path.join(root, 'backend'),
      script: 'src/server.js',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '300M'
    },
    {
      name: 'sunorbit-mailer-frontend',
      cwd: path.join(root, 'frontend'),
      script: 'node_modules/next/dist/bin/next',
      args: `start -H 127.0.0.1 -p ${webPort}`,
      env: { NODE_ENV: 'production' },
      max_memory_restart: '500M'
    }
  ]
};
