import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allow, configured, endSession, fromOurPage, guarded, passwordOk, signedIn, startSession } from './auth.js';
import { clientIp, fail, json, readBody, readJson } from './http.js';
import { mailer, mailFrom, mailReady } from './mail.js';
import { attachmentPath, hasItem, KINDS, logSent, put, readAll, readDrafts, readSent, remove, uploadPath } from './store.js';

const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/;
const clean = s => String(s || '').replace(/[\r\n"<>]/g, ' ').trim().slice(0, 200);
const ASSETS = ['logo.png', 'orbit.jpg'];
const fileOf = n => ASSETS.includes(n) ? fileURLToPath(new URL('../assets/' + n, import.meta.url)) : uploadPath(n);
/* "Asha Rao, SunOrbit"; a name that already says SunOrbit is used as it is */
const senderName = by => !by ? 'SunOrbit Consulting' : /sunorbit/i.test(by) ? by : `${by}, SunOrbit`;
const TYPE = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif' };

/* Files attached to an email: any type and any number, within what the mail service carries.
   Gmail (Google Workspace) takes emails up to about 35 MB once packed, and files grow by about a third
   when packed, so 25 MB of files is the most (Amazon SES allows a little more). Both refuse program files. */
const MB = 1024 * 1024, ATTACH_MAX = 25 * MB;
const SES_BLOCKED = new Set('ade adp app asp bas bat cer chm cmd com cpl crt csh der exe fxp gadget hlp hta inf ins isp its js jse ksh lib lnk mad maf mag mam maq mar mas mat mau mav maw mda mdb mde mdt mdw mdz msc msh msh1 msh2 mshxml msh1xml msh2xml msi msp mst ops pcd pif plg prf prg reg scf scr sct shb shs sys ps1 ps1xml ps2 ps2xml psc1 psc2 tmp url vb vbe vbs vps vsmacros vss vst vsw vws xnk'.split(' '));
const TYPES = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  txt: 'text/plain', zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
  mp4: 'video/mp4', mov: 'video/quicktime', mp3: 'audio/mpeg', dwg: 'image/vnd.dwg', dxf: 'image/vnd.dxf', kmz: 'application/vnd.google-earth.kmz'
};
const extOf = name => (/\.([a-z0-9]{1,10})$/i.exec(name || '')?.[1] || '').toLowerCase();
const ATTACH_ID = /^[0-9a-f]{24}(\.[a-z0-9]{1,10})?$/;
/* A safe file name for the client to see */
function fileName(name, ext) {
  let n = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'file';
  if (ext && !n.toLowerCase().endsWith('.' + ext)) n += '.' + ext;
  return n;
}

/* What the page needs when it opens: whether you are signed in and, if so, the saved templates */
function session(req, res) {
  const on = signedIn(req);
  json(res, 200, { configured: configured(), signedIn: on, ...(on ? { ...readAll(), mail: mailReady(), from: mailFrom() } : {}) });
}

async function login(req, res) {
  if (!fromOurPage(req)) return fail(res, 403, 'Request refused.');
  if (!configured()) return fail(res, 503, 'Set APP_PASSWORD and SESSION_SECRET in backend/.env first.');
  if (!allow('login:' + clientIp(req), 10, 9e5) || !allow('login', 200, 9e5)) return fail(res, 429, 'Too many attempts. Try again in 15 minutes.');
  const body = await readJson(req, 5000);
  if (!passwordOk(body?.password)) return fail(res, 401, 'That password is not right.');
  startSession(res); json(res, 200, { ok: true });
}

function logout(req, res) { endSession(res); json(res, 200, { ok: true }); }

function sent(req, res) { json(res, 200, readSent()); }

async function send(req, res) {
  if (!mailReady()) return fail(res, 503, 'Sending is not set up. Add the SMTP details to backend/.env.');
  const b = await readJson(req); if (!b) return fail(res, 400, 'The email is empty or too large.');
  const { to, cc = [], bcc = [], html, text, test, attachments: files = [] } = b, subject = clean(b.subject);
  const ok = a => Array.isArray(a) && a.every(x => typeof x === 'string' && ADDRESS.test(x));
  if (!ok(to) || !ok(cc) || !ok(bcc) || !to.length || to.length + cc.length + bcc.length > 10) return fail(res, 400, 'Check the addresses. One email can go to at most 10 people in To, Cc and Bcc together.');
  if (!subject || typeof html !== 'string' || !html) return fail(res, 400, 'The email is empty.');

  /* Attached files: only ones uploaded here, within what the mail service can carry */
  if (!Array.isArray(files) || files.length > 200 || !files.every(f => f && typeof f.id === 'string' && ATTACH_ID.test(f.id))) return fail(res, 400, 'Check the attached files.');
  const attached = [];
  for (const f of files) {
    const p = attachmentPath(f.id), stat = await fs.promises.stat(p).catch(() => null);
    if (!stat) return fail(res, 400, 'An attached file is missing. Remove it and attach it again.');
    const ext = extOf(f.id);
    attached.push({ filename: fileName(f.name, ext), path: p, contentType: TYPES[ext] || 'application/octet-stream', size: stat.size });
  }
  if (attached.reduce((t, f) => t + f.size, 0) > ATTACH_MAX) return fail(res, 413, 'The attached files are over 25 MB together, the most Gmail can send in one email. Remove some, or share large files as a link.');
  if (!allow('send', 60, 36e5)) return fail(res, 429, 'The limit is 60 emails an hour. Try again later.');

  /* Pictures travel inside the email, so they show without a public web address */
  const names = [...new Set([...html.matchAll(/src="cid:([\w-]+\.(?:png|jpg|gif))"/g)].map(m => m[1]))];
  if (names.some(n => !fs.existsSync(fileOf(n)))) return fail(res, 400, 'A picture in this email is missing. Upload it again.');
  const attachments = [
    ...names.map(n => ({ filename: n, cid: n, contentDisposition: 'inline', path: fileOf(n) })),
    ...attached.map(({ filename, path, contentType }) => ({ filename, path, contentType, contentDisposition: 'attachment' }))
  ];

  const by = clean(b.fromName);
  try {
    const r = await mailer().sendMail({ from: { name: senderName(by), address: mailFrom() }, to, cc, bcc, replyTo: ADDRESS.test(b.replyTo || '') ? b.replyTo : undefined, subject, html, text: String(text || ''), attachments });
    if (!test) {
      await logSent({ at: Date.now(), to, cc, bcc, subject, template: clean(b.template), by, files: attached.map(f => f.filename) }).catch(() => { });
      /* The email is out, so its draft is no longer needed */
      if (typeof b.draftId === 'string' && valid({ kind: 'drafts', id: b.draftId }) && hasItem('drafts', b.draftId)) await remove('drafts', b.draftId).catch(() => { });
    }
    json(res, 200, { ok: true, rejected: r.rejected });
  } catch (e) {
    console.error('Send failed:', e.code, e.message);
    fail(res, 502, e.code === 'EAUTH' ? 'The mail server refused the sign-in. Check SMTP_USER and SMTP_PASS.' : ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS'].includes(e.code) ? 'The mail server cannot be reached. Check SMTP_HOST and SMTP_PORT.' : e.responseCode === 552 ? 'The email is too large for the mail server. Remove some attached files.' : 'The mail server refused this email. Check the addresses and try again.');
  }
}

async function upload(req, res) {
  const b = await readBody(req, 5e6); if (!b) return fail(res, 413, 'That is too large. Pictures can be up to 5 MB.');
  const ext = b.length < 12 ? '' : b.readUInt32BE(0) === 0x89504e47 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.toString('latin1', 0, 4) === 'GIF8' ? 'gif' : '';
  if (!ext) return fail(res, 400, 'Choose a PNG, JPG or GIF picture.');
  const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
  await fs.promises.writeFile(uploadPath(name), b); json(res, 200, { name });
}

/* A file to attach to an email. The browser sends the raw file, with its name in X-File-Name. */
async function attach(req, res) {
  let name = ''; try { name = decodeURIComponent(req.headers['x-file-name'] || ''); } catch { }
  const ext = extOf(name);
  if (SES_BLOCKED.has(ext)) return fail(res, 400, `Email services do not allow .${ext} files in emails. Put it in a .zip file, or share it as a link.`);
  const b = await readBody(req, ATTACH_MAX); if (!b) return fail(res, 413, 'That file is over 25 MB, the most Gmail can send in one email. Share it as a link instead.');
  if (!b.length) return fail(res, 400, 'That file is empty.');
  const id = crypto.randomBytes(12).toString('hex') + (ext ? '.' + ext : '');
  await fs.promises.writeFile(attachmentPath(id), b);
  json(res, 200, { id, name: fileName(name, ext), size: b.length });
}

/* Opens an attached file to check it. Safe types are shown in the browser; everything else
   (and anything that could run code on this site, such as SVG or HTML) is downloaded instead. */
const VIEWABLE = new Set(['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'txt', 'csv', 'mp4', 'mov', 'mp3']);
async function viewAttachment(req, res, { id }) {
  if (!ATTACH_ID.test(id)) return fail(res, 404, 'Not found.');
  const p = attachmentPath(id), stat = await fs.promises.stat(p).catch(() => null);
  if (!stat) return fail(res, 404, 'This file is no longer on the server. Attach it again.');
  const ext = extOf(id), show = VIEWABLE.has(ext);
  const name = fileName(new URL(req.url, 'http://localhost').searchParams.get('name'), ext);
  const type = show ? (ext === 'txt' || ext === 'csv' ? TYPES[ext] + '; charset=utf-8' : TYPES[ext]) : 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'private, no-store',
    'Content-Disposition': `${show ? 'inline' : 'attachment'}; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    /* Chrome will not show a PDF under a sandbox rule; its PDF viewer cannot run code on this site anyway */
    ...(ext === 'pdf' ? {} : { 'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox" })
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(p).on('error', () => res.destroy()).pipe(res);
}

const valid = ({ kind, id }) => KINDS.includes(kind) && /^[a-z0-9-]{1,60}$/.test(id) && !(id in Object.prototype);

async function putItem(req, res, p) {
  const b = await readJson(req);
  if (!valid(p) || !b || typeof b !== 'object' || Array.isArray(b)) return fail(res, 400, 'That could not be saved.');
  if (p.kind === 'templates' && (b.id !== p.id || !(b.deleted || Array.isArray(b.blocks)))) return fail(res, 400, 'That template is not valid.');
  if (p.kind === 'drafts' && (b.id !== p.id || !b.template || !Array.isArray(b.template.blocks) || typeof b.updated !== 'number' || !Array.isArray(b.files || []))) return fail(res, 400, 'That draft could not be saved.');
  await put(p.kind, p.id, b); json(res, 200, { ok: true });
}
async function deleteItem(req, res, p) {
  if (!valid(p)) return fail(res, 404, 'Not found.');
  await remove(p.kind, p.id); json(res, 200, { ok: true });
}

/* Uploaded pictures, shown in the editor preview */
async function picture(req, res, { name }) {
  const m = /^[0-9a-f]{24}\.(png|jpg|gif)$/.exec(name);
  try {
    if (m) {
      const data = await fs.promises.readFile(uploadPath(m[0]));
      res.writeHead(200, { 'Content-Type': TYPE[m[1]], 'Cache-Control': 'public, max-age=31536000, immutable' });
      return res.end(data);
    }
  } catch { }
  res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found');
}

const health = (req, res) => json(res, 200, { ok: true });

/* method, path pattern (named groups become params), handler */
const ROUTES = [
  ['GET', /^\/health$/, health],
  ['GET', /^\/api\/session$/, session],
  ['POST', /^\/api\/login$/, login],
  ['POST', /^\/api\/logout$/, guarded(logout)],
  ['GET', /^\/api\/sent$/, guarded(sent)],
  ['GET', /^\/api\/drafts$/, guarded((req, res) => json(res, 200, readDrafts()))],
  ['POST', /^\/api\/send$/, guarded(send)],
  ['POST', /^\/api\/upload$/, guarded(upload)],
  ['POST', /^\/api\/attachments$/, guarded(attach)],
  ['GET', /^\/api\/attachments\/(?<id>[^/]+)$/, guarded(viewAttachment)],
  ['PUT', /^\/api\/(?<kind>[^/]+)\/(?<id>[^/]+)$/, guarded(putItem)],
  ['DELETE', /^\/api\/(?<kind>[^/]+)\/(?<id>[^/]+)$/, guarded(deleteItem)],
  ['GET', /^\/uploads\/(?<name>[^/]+)$/, picture]
];

export async function route(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname;
  let found = false;
  for (const [method, pattern, handler] of ROUTES) {
    const m = pattern.exec(path); if (!m) continue;
    found = true;
    if (req.method === method || (method === 'GET' && req.method === 'HEAD')) return handler(req, res, { ...m.groups });
  }
  fail(res, found ? 405 : 404, found ? 'Method not allowed.' : 'Not found.');
}
