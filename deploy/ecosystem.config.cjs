/* pm2 runs both programs and restarts them after a crash or a reboot.
   Expects the two repos side by side: <folder>/backend and <folder>/frontend.
   Start:   pm2 start backend/deploy/ecosystem.config.cjs
   Reload:  pm2 reload backend/deploy/ecosystem.config.cjs */
const path = require('node:path');
const root = path.join(__dirname, '..', '..');

module.exports = {
  apps: [
    {
      name: 'mailer-backend',
      cwd: path.join(root, 'backend'),
      script: 'src/server.js',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '300M'
    },
    {
      name: 'mailer-frontend',
      cwd: path.join(root, 'frontend'),
      script: 'node_modules/next/dist/bin/next',
      args: 'start -H 127.0.0.1 -p 3000',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '500M'
    }
  ]
};
