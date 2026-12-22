// Aika — funzioni di base senza stato né DOM: testo, date, durate. Testate in test/util.test.js.
export const esc = s =>
  String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const uid = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const pad = n => String(n).padStart(2, '0');
export const dkey = t => {
  const d = new Date(t);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
};
export const hm = t => {
  const d = new Date(t);
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
};
export const fromKey = k => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};
export const addDays = (t, n) => {
  const d = new Date(t);
  d.setDate(d.getDate() + n);
  return d.getTime();
};
export const monday = t => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
};
export const fdur = ms => {
  const m = Math.max(0, Math.round(ms / 60000));
  return Math.floor(m / 60) + 'h' + pad(m % 60);
};
// formattatori di data riusati: toLocaleDateString ne crea uno nuovo a ogni chiamata ed è lento sul telefono
const DTF = new Map();
export const dtf = o => {
  const k = JSON.stringify(o);
  let f = DTF.get(k);
  if (!f) DTF.set(k, (f = new Intl.DateTimeFormat('it-IT', o)));
  return f;
};
export const FDAY0 = { weekday: 'short', day: 'numeric', month: 'short' };
export const fday = (t, o) => dtf(o || FDAY0).format(new Date(t));
export const PAL = ['#2f6fde', '#d9480f', '#2b8a3e', '#ae3ec9', '#0c8599', '#c92a2a', '#5c940d', '#1864ab', '#e67700', '#495057'];
export const H = 36e5;
export const at = (t, s, plus) => {
  const d = new Date(t),
    [h, m] = String(s || '0:0')
      .split(':')
      .map(Number);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (plus || 0), h || 0, m || 0).getTime();
};
export const low = s =>
  String(s || '')
    .trim()
    .toLowerCase();
export const idTime = id => {
  const m = String(id).match(/^(\d\d)(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/);
  return m ? new Date(2000 + +m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : Date.now();
};
export const clock = ms => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(s / 3600) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
};
export const dayIdx = (ds, k) => Math.round((fromKey(k) - ds[0]) / 864e5);
export const isoWeek = t => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const w1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d - w1) / 864e5 - 3 + ((w1.getDay() + 6) % 7)) / 7);
};
// giorni e date scritti negli appunti («domani», «venerdì», «12/1»): il giorno a cui si riferiscono, o null
export const PLWD = ['domenica', 'lunedi', 'martedi', 'mercoledi', 'giovedi', 'venerdi', 'sabato'];
export const noacc = x => x.normalize('NFD').replace(/[̀-ͯ]/g, '');
export function plDate(w, ref) {
  const r = new Date(ref || Date.now());
  r.setHours(0, 0, 0, 0);
  const l = noacc(w.toLowerCase());
  if (l === 'oggi') return r;
  if (l === 'domani') return addDays(r, 1);
  if (l === 'dopodomani') return addDays(r, 2);
  const i = PLWD.indexOf(l);
  if (i >= 0) {
    let d = (i - r.getDay() + 7) % 7 || 7;
    return addDays(r, d);
  }
  const m = l.match(/^(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?$/);
  if (!m) return null;
  let y = m[3] ? +m[3] : r.getFullYear();
  if (y < 100) y += 2000;
  const d = new Date(y, +m[2] - 1, +m[1]);
  if (d.getMonth() !== +m[2] - 1) return null;
  if (!m[3] && d < addDays(r, -60)) d.setFullYear(y + 1);
  return d;
}
// sovrapposizione (in ms) tra gli intervalli [a1,b1) e [a2,b2)
export const ov = (a1, b1, a2, b2) => Math.max(0, Math.min(b1, b2) - Math.max(a1, a2));
