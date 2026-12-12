const $ = id => document.getElementById(id), audio = $('audio');
let songs = [], artist = '', shown = [], current = '';

// טקסטים נכנסים כטקסט בלבד, לא כקוד
function el(name, props = {}, ...kids) {
  const n = Object.assign(document.createElement(name), props);
  n.append(...kids.filter(Boolean));
  return n;
}
const day = d => new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jerusalem' }).format(new Date(d));

function play(s) {
  if (current === s.id) return audio.paused ? audio.play() : audio.pause();
  current = s.id; audio.src = s.audio; $('now').textContent = `${s.title} - ${s.artist}`; $('player').hidden = false;
  audio.play().catch(() => {});
}
function mark() {
  document.querySelectorAll('.song').forEach(n => {
    const on = n.dataset.id === current;
    n.classList.toggle('on', on); n.querySelector('.play').textContent = on && !audio.paused ? 'עצירה' : 'השמעה';
  });
}
audio.onplay = audio.onpause = mark;
audio.onended = () => { const next = shown[shown.findIndex(s => s.id === current) + 1]; if (next) play(next); };

const pick = a => { artist = a; render(); scrollTo(0, 0); };
function render() {
  const q = $('q').value.trim(), names = [...new Set(songs.map(s => s.artist))].sort((a, b) => a.localeCompare(b, 'he'));
  $('artists').replaceChildren(...(names.length > 1 ? ['', ...names] : []).map(a => {
    const b = el('button', { onclick: () => pick(a) }, a || 'כל הזמרים'); b.setAttribute('aria-pressed', artist === a); return b;
  }));
  $('title').textContent = artist || (q ? 'תוצאות החיפוש' : 'שירים חדשים');
  shown = songs.filter(s => (!artist || s.artist === artist) && (!q || `${s.title} ${s.artist}`.includes(q)));
  $('list').replaceChildren(...shown.map(s => {
    const n = el('article', { className: 'song' },
      s.image ? el('img', { className: 'cover', src: s.image, alt: '', loading: 'lazy' }) : el('div', { className: 'cover' }, s.title),
      el('div', { className: 'info' }, el('h3', {}, s.title), el('button', { className: 'artist', onclick: () => pick(s.artist) }, s.artist), el('span', { className: 'date' }, day(s.added)),
        el('div', { className: 'acts' }, el('button', { className: 'play', onclick: () => play(s) }, 'השמעה'),
          el('a', { className: 'get', href: s.audio, download: `${s.artist} - ${s.title}.${s.audio.split('.').pop()}` }, 'הורדה'))));
    n.dataset.id = s.id; return n;
  }));
  if (!shown.length) $('list').append(el('p', { className: 'empty' }, songs.length ? 'לא נמצא שיר כזה. אפשר לנסות מילה אחרת.' : 'השירים הראשונים יעלו בקרוב.'));
  mark();
}
$('q').oninput = () => { artist = ''; render(); };
document.querySelector('.brand').onclick = e => { e.preventDefault(); $('q').value = ''; pick(''); };
fetch('songs.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : Promise.reject()).then(d => { songs = d; render(); })
  .catch(() => $('list').replaceChildren(el('p', { className: 'empty' }, 'השירים לא נטענו. כדאי לרענן את העמוד.')));
