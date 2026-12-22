import './env.js';
import http from 'node:http';
import { fail } from './http.js';
import { route } from './routes.js';

/* Listens on 127.0.0.1 by default: the frontend (or Nginx) on the same machine is the only way in */
const port = +process.env.PORT || 4000, host = process.env.HOST || '127.0.0.1';

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  try { await route(req, res); }
  catch (e) { console.error(e); if (!res.headersSent) fail(res, 500, 'Something went wrong on the server.'); else res.end(); }
});
server.listen(port, host, () => console.log(`SunOrbit Mailer API on http://${host}:${port}`));
