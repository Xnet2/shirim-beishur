// רשימת שירים חדשים לבדיקה ידנית: רק שם, זמר, תאריך וקישור לעמוד השיר. קבצים ותמונות לא נלקחים מהאתרים.
const ENT = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ' };
const clean = s => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
}).replace(/\s+/g, ' ').trim().slice(0, 200);
// לפעמים ההתחברות הראשונה נתקעת, לכן מנסים שוב מהר
const get = async (url, tries = 3) => {
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; SongListReader/1.0)' }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { final: true });
    const text = await r.text();
    return { text: () => text, json: () => JSON.parse(text) };
  } catch (e) { if (e.final || tries <= 1) throw e; return get(url, tries - 1); }
};
// "זמר - שיר" -> שני שדות
const split = (full, artist = '') => {
  full = clean(full); artist = clean(artist);
  const i = full.search(/ [-–—|] /);
  return i > 0 ? { artist: artist || full.slice(0, i), title: full.slice(i + 3).trim() } : { artist, title: full };
};

const SITES = {
  'שיר-בוט': async () => [...(await (await get('https://shir-bot.ze-kal.top/')).text()).matchAll(/<td class="song-name"><a href="(\/song\/\d+\/)">([\s\S]*?)<\/a><\/td>\s*<td class="song-artist">([\s\S]*?)<\/td>/g)]
    .map(m => ({ ...split(m[2], m[3]), url: 'https://shir-bot.ze-kal.top' + m[1] })),
  'ניגון': async () => [...(await (await get('https://nigun.pages.dev/')).text()).matchAll(/<article class="song" data-pid="(\w+)" data-title="([^"]*)" data-artist="([^"]*)" data-date="(\d{4}-\d\d-\d\d)/g)]
    .map(m => ({ ...split(m[2], m[3]), date: m[4], url: 'https://nigun.pages.dev/song/' + m[1] })),
  'חדשות המוזיקה': async () => (await (await get('https://newsmusic.blogspot.com/feeds/posts/summary?alt=json&max-results=40')).json()).feed.entry
    .map(e => ({ ...split(e.title.$t), date: e.published.$t.slice(0, 10), url: e.link.find(l => l.rel === 'alternate')?.href ?? '' }))
    .filter(s => /^https:\/\/newsmusic\.blogspot\.com\//.test(s.url)),
};

const key = s => `${s.artist} ${s.title}`.replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
let cache = { at: 0 };
export const known = new Map();
export async function suggestions() {
  if (Date.now() - cache.at < 6e5) return cache.value;
  const names = Object.keys(SITES), results = await Promise.allSettled(Object.values(SITES).map(f => f()));
  const songs = new Map(), failed = [];
  results.forEach((r, i) => {
    if (r.status === 'rejected' || !r.value.length) { failed.push(names[i]); console.error(names[i], r.reason?.message ?? 'רשימה ריקה'); return; }
    for (const s of r.value.slice(0, 40)) {
      if (!s.title) continue;
      const k = key(s), old = songs.get(k), link = { site: names[i], url: s.url };
      if (old) { if (!old.links.some(l => l.site === link.site)) old.links.push(link); old.date ||= s.date; }
      else songs.set(k, { key: k, title: s.title, artist: s.artist, date: s.date ?? '', links: [link] });
    }
  });
  const value = { songs: [...songs.values()].sort((a, b) => (b.date || '').localeCompare(a.date || '')), failed };
  for (const s of value.songs) known.set(s.key, s);
  if (!failed.length) cache = { at: Date.now(), value };
  return value;
}
