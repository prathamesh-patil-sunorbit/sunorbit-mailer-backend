/* Small helpers for plain node:http requests and responses */

export function json(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}
export const fail = (res, status, error) => json(res, status, { error });

/* Reads a request body up to a size limit; returns null when it is too large */
export async function readBody(req, max) {
  if (+req.headers['content-length'] > max) return null;
  const parts = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > max) return null; parts.push(c); }
  return Buffer.concat(parts);
}
export async function readJson(req, max = 1e6) {
  const b = await readBody(req, max); if (!b) return undefined;
  try { return JSON.parse(b.toString('utf8')); } catch { return undefined; }
}

/* The address of the person signing in. The frontend (or Nginx) in front of us appends it last. */
export const clientIp = req => (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local').split(',').pop().trim();
