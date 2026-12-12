// עמוד ניהול מקומי: פתוח רק מהמחשב הזה. פרטי האישורים נשמרים ב-private ולא עולים לאינטרנט.
import http from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir, rm, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { suggestions } from './suggest.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), DOCS = path.join(ROOT, 'docs');
const PORT = +(process.env.PORT || 8347), HOST = `127.0.0.1:${PORT}`, URL_ = `http://${HOST}/`;
const SONGS = path.join(DOCS, 'songs.json'), APPROVALS = path.join(ROOT, 'private', 'approvals.json'), HIDDEN = path.join(ROOT, 'private', 'hidden.json'), MAX = 45 * 2 ** 20;
const run = promisify(execFile);
const read = (f, d) => readFile(f, 'utf8').then(JSON.parse, e => { if (e.code === 'ENOENT') return d; throw e; });
const save = async (f, v) => { await mkdir(path.dirname(f), { recursive: true }); await writeFile(f + '.tmp', JSON.stringify(v, null, 2)); await rename(f + '.tmp', f); };
const fail = m => Object.assign(new Error(m), { user: true });
const git = (...a) => run('git', a, { cwd: ROOT, timeout: 180000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });

async function publish(message) {
  try {
    await git('add', '-A', '--', 'docs');
    if ((await git('status', '--porcelain', '--', 'docs')).stdout.trim()) await git('commit', '-q', '-m', message, '--', 'docs');
    await git('push', '-q', 'origin', 'HEAD:main');
    return true;
  } catch (e) { console.error(e.stderr || e.message); return false; }
}
function audioType(b) {
  if (b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return 'mp3';
  if (b.subarray(4, 8).toString('latin1') === 'ftyp') return 'm4a';
  throw fail('הקובץ צריך להיות שיר מסוג MP3 או M4A');
}
async function body(req) {
  const parts = []; let n = 0;
  for await (const c of req) { if ((n += c.length) > MAX) throw fail('הקובץ גדול מדי (עד 40 מגה)'); parts.push(c); }
  return Buffer.concat(parts);
}
async function add(req) {
  const f = await new Response(await body(req), { headers: { 'content-type': req.headers['content-type'] } }).formData();
  const t = k => String(f.get(k) ?? '').trim().slice(0, 200);
  const title = t('title'), artist = t('artist'), by = t('by'), date = t('date'), how = t('how');
  if (!title || !artist) throw fail('חסר שם שיר או שם זמר');
  if (t('approved') !== 'yes' || !by || !how || !/^\d{4}-\d\d-\d\d$/.test(date)) throw fail('אי אפשר להעלות בלי לסמן אישור ולמלא מי אישר, מתי ואיך');
  const file = f.get('audio');
  if (!file?.size) throw fail('חסר קובץ שיר');
  const audio = Buffer.from(await file.arrayBuffer()), ext = audioType(audio), id = Date.now().toString(36);
  const pic = f.get('image'), image = pic?.size ? Buffer.from(await pic.arrayBuffer()) : null;
  if (image && !(image[0] === 0xff && image[1] === 0xd8)) throw fail('התמונה לא נקראה');
  await mkdir(path.join(DOCS, 'files'), { recursive: true });
  await writeFile(path.join(DOCS, 'files', `${id}.${ext}`), audio);
  if (image) await writeFile(path.join(DOCS, 'files', `${id}.jpg`), image);
  await save(APPROVALS, { ...await read(APPROVALS, {}), [id]: { title, artist, by, date, how, note: String(f.get('note') ?? '').slice(0, 2000), foundAt: t('foundAt'), recorded: new Date().toISOString() } });
  await save(SONGS, [{ id, title, artist, added: new Date().toISOString(), audio: `files/${id}.${ext}`, image: image ? `files/${id}.jpg` : '' }, ...await read(SONGS, [])]);
  if (t('key')) await hideKey(t('key'));
  return publish('הוספת שיר');
}
const hideKey = async k => save(HIDDEN, [...new Set([...await read(HIDDEN, []), k])].slice(-3000));
async function hide(req) { const { key } = JSON.parse(await body(req)); if (typeof key === 'string' && key) await hideKey(key.slice(0, 400)); return true; }
async function remove(req) {
  const { id } = JSON.parse(await body(req)), songs = await read(SONGS, []), s = songs.find(x => x.id === id);
  if (!s) throw fail('השיר לא נמצא');
  await save(SONGS, songs.filter(x => x !== s));
  for (const f of [s.audio, s.image]) if (/^files\/[a-z0-9]+\.(mp3|m4a|jpg)$/.test(f)) await rm(path.join(DOCS, f), { force: true });
  return publish('הסרת שיר');
}

let queue = Promise.resolve();
const server = http.createServer(async (req, res) => {
  const send = (code, v, type = 'application/json; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-frame-options': 'DENY' }); res.end(typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v)); };
  try {
    if (req.headers.host !== HOST) return send(403, 'אין גישה', 'text/plain; charset=utf-8');
    if (req.method === 'GET') {
      if (req.url === '/') return send(200, await readFile(path.join(ROOT, 'admin', 'index.html')), 'text/html; charset=utf-8');
      if (req.url === '/suggest') { const h = new Set(await read(HIDDEN, [])), s = await suggestions(); return send(200, { ...s, songs: s.songs.filter(x => !h.has(x.key)) }); }
      if (req.url === '/list') { const a = await read(APPROVALS, {}); return send(200, (await read(SONGS, [])).map(s => ({ ...s, approval: a[s.id] }))); }
    }
    const job = { '/add': add, '/remove': remove, '/hide': hide, '/publish': () => publish('עדכון האתר') }[req.url];
    if (req.method !== 'POST' || !job) return send(404, {});
    if (req.headers.origin !== `http://${HOST}`) return send(403, {});
    const done = queue.then(() => job(req)); queue = done.catch(() => {});
    send(200, { published: await done });
  } catch (e) { if (!e.user) console.error(e); send(400, { error: e.user ? e.message : 'משהו השתבש. כדאי לנסות שוב.' }); }
});
const open = () => process.env.NO_OPEN || spawn('cmd', ['/c', 'start', '', URL_], { detached: true, stdio: 'ignore' }).unref();
server.on('error', e => { if (e.code === 'EADDRINUSE') { open(); setTimeout(() => process.exit(), 500); } else throw e; });
server.listen(PORT, '127.0.0.1', () => { console.log('עמוד הניהול פתוח בדפדפן. לסיום סוגרים את החלון הזה.'); open(); });
