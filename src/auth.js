import crypto from 'node:crypto';
import { fail } from './http.js';

const WEEK = 7 * 86400, NAME = 'so_mail';

/* Throws when .env is incomplete, so the tool never runs with a weak password */
export function config() {
  const { APP_PASSWORD: password = '', SESSION_SECRET: secret = '' } = process.env;
  if (password.length < 5 || secret.length < 32) throw new Error('Set APP_PASSWORD (5+ characters) and SESSION_SECRET (32+ characters) in backend/.env, then restart.');
  return { password, secret };
}
export const configured = () => { try { config(); return true; } catch { return false; } };

const sign = t => { const { password, secret } = config(); return crypto.createHmac('sha256', secret).update(t + '|' + password).digest('hex'); };
const sha = s => crypto.createHash('sha256').update(String(s)).digest();

export const passwordOk = p => crypto.timingSafeEqual(sha(p), sha(config().password));

function readCookie(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === NAME) return part.slice(i + 1).trim();
  }
  return '';
}
export function signedIn(req) {
  if (!configured()) return false;
  const m = /^(\d+)\.([0-9a-f]{64})$/.exec(readCookie(req));
  return !!m && +m[1] > Date.now() && crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(sign(m[1])));
}
const cookie = (value, maxAge) => `${NAME}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${process.env.HTTPS === '1' ? '; Secure' : ''}`;
export function startSession(res) { const t = String(Date.now() + WEEK * 1000); res.setHeader('Set-Cookie', cookie(t + '.' + sign(t), WEEK)); }
export function endSession(res) { res.setHeader('Set-Cookie', cookie('', 0)); }

/* Changes must come from our own page: other sites cannot add this header */
export const fromOurPage = req => req.headers['x-mailer'] === '1';

/* Wraps a route: checks the origin and the sign-in */
export const guarded = handler => async (req, res, params) => {
  if (req.method !== 'GET' && !fromOurPage(req)) return fail(res, 403, 'Request refused.');
  if (!signedIn(req)) return fail(res, 401, 'Please sign in again.');
  return handler(req, res, params);
};

const hits = new Map();
export function allow(key, max, ms) {
  const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); if (hits.size > 5000) hits.clear();
  if (a.length >= max) { hits.set(key, a); return false; }
  a.push(now); hits.set(key, a); return true;
}
