import fs from 'node:fs';
import path from 'node:path';

/* Templates, settings and the sent list live in one JSON file.
   To move to a database later, only this file has to change. */
const DATA = path.resolve(process.env.DATA_DIR || 'data');
const UPLOADS = path.join(DATA, 'uploads');
const ATTACHMENTS = path.join(DATA, 'attachments');
const FILE = path.join(DATA, 'store.json');

function open() {
  fs.mkdirSync(UPLOADS, { recursive: true });
  fs.mkdirSync(ATTACHMENTS, { recursive: true });
  const db = { templates: {}, settings: {}, drafts: {}, sent: [] };
  if (fs.existsSync(FILE)) Object.assign(db, JSON.parse(fs.readFileSync(FILE, 'utf8')));
  return { db, queue: Promise.resolve() };
}
let store;
const state = () => (store ??= open());

/* Writes happen one after another, and the file is swapped in whole */
function flush() {
  const s = state();
  const p = s.queue.then(async () => { await fs.promises.writeFile(FILE + '.tmp', JSON.stringify(s.db)); await fs.promises.rename(FILE + '.tmp', FILE); });
  s.queue = p.catch(e => console.error('Could not save:', e.message));
  return p;
}
/* Full path of an uploaded picture; path.basename keeps it inside the uploads folder */
export const uploadPath = name => { state(); return path.join(UPLOADS, path.basename(name)); };
/* Full path of a file attached to an email */
export const attachmentPath = id => { state(); return path.join(ATTACHMENTS, path.basename(id)); };

export const KINDS = ['templates', 'settings', 'drafts'];
export const readAll = () => { const { templates, settings } = state().db; return { templates, settings }; };
export const readSent = () => state().db.sent.slice(0, 200);
/* Emails saved to finish later, newest first */
export const readDrafts = () => Object.values(state().db.drafts).sort((a, b) => b.updated - a.updated);
export const hasItem = (kind, id) => Object.hasOwn(state().db[kind], id);
export async function put(kind, id, value) { state().db[kind][id] = value; await flush(); }
export async function remove(kind, id) { delete state().db[kind][id]; await flush(); }
export async function logSent(entry) { const { db } = state(); db.sent.unshift(entry); db.sent.length = Math.min(db.sent.length, 1000); await flush(); }
