// Aika — schizzi e allegati negli appunti: miniature, inserimento di ![[nome]], caricamento delle immagini, selettori di orario.
// Ciò che vive ancora in main.js arriva da initSchizzi(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, hm, pad } from '../util.js';
import { $, vault, status } from './state.js';

let _D = {};
export function initSchizzi(deps) {
  _D = deps;
}

/* ---------- schizzi nelle note ---------- */
export function skThumbs(note) {
  const { svgi } = _D;
  const names = [...String(note || '').matchAll(/!\[\[([^\]\n]+?\.(?:svg|webp|png|jpe?g|gif|pdf))\]\]/gi)].map(m => m[1]);
  return names
    .map(n =>
      /\.svg$/i.test(n)
        ? `<img class="sk" data-a="sk-edit" data-file="${esc(n)}" alt="Schizzo" title="Tocca per modificare">`
        : /\.pdf$/i.test(n)
          ? `<a class="attpdf" data-a="att" data-file="${esc(n)}">${svgi('<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5v4h4M9.5 13h5M9.5 16h5"/>')}<span>${esc(n)}</span></a>`
          : `<img class="sk att" data-a="att" data-file="${esc(n)}" alt="Foto" title="Tocca per vedere">`
    )
    .join('');
}
export function insertEmbed(name) {
  const t = $('#nt');
  if (!t) return;
  const s = '\n![[' + name + ']]\n',
    p = t.selectionStart ?? t.value.length;
  t.value = t.value.slice(0, p) + s + t.value.slice(p);
  const l = $('#sklist');
  if (l) l.innerHTML = skThumbs(t.value);
  if (/\.svg$/i.test(name)) status('Schizzo salvato: ricordati di salvare anche la voce.');
}
export function hydrate() {
  const { assetUrl, teams } = _D;
  if (!vault) return;
  document.querySelectorAll('img.sk:not([data-l])').forEach(async img => {
    img.dataset.l = '1';
    const sv = [vault, ...teams.map(t => t.v)].find(v => v && v.assetPath(img.dataset.file)) || vault,
      u = await assetUrl(sv, img.dataset.file);
    if (u) img.src = u;
    else {
      img.alt = 'Schizzo non trovato: ' + img.dataset.file;
      img.classList.add('miss');
    }
  });
}
/* scelta dell'ora sul telefono: la finestra nativa di Android taglia i pulsanti, quindi Aika usa la sua (stessa grafica dell'app) */
export const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
function timeInputs() {
  if (!coarse) return;
  document.querySelectorAll('input[type=time]:not([data-tp])').forEach(i => {
    i.dataset.tp = '1';
    i.type = 'text';
    i.readOnly = true;
    i.inputMode = 'none';
    i.classList.add('tpin');
    if (!i.placeholder) i.placeholder = '--:--';
  });
}
function timePicker(inp) {
  const [h0, m0] = (inp.value || hm(Date.now())).split(':').map(Number),
    ov = document.createElement('div');
  ov.className = 'tpov';
  const col = (n, cur, step) =>
    [...Array(n)].map((_, v) => `<button type="button" data-v="${v}" class="${v === cur ? 'on' : ''}">${pad(v)}</button>`).join('');
  ov.innerHTML = `<div class="tpbox" role="dialog" aria-label="Scegli l’ora"><div class="tpcols"><div class="tpcol" data-k="h" aria-label="Ore">${col(24, h0)}</div><div class="tpsep">:</div><div class="tpcol" data-k="m" aria-label="Minuti">${col(60, m0)}</div></div>
   <div class="tpact"><button type="button" class="ghost" data-t="now">Adesso</button><span class="edsp"></span><button type="button" class="ghost" data-t="x">Annulla</button><button type="button" data-t="ok">OK</button></div></div>`;
  document.body.appendChild(ov);
  let h = h0,
    m = m0;
  ov.querySelectorAll('.tpcol').forEach(c => {
    const on = c.querySelector('.on');
    if (on) c.scrollTop = on.offsetTop - c.clientHeight / 2 + on.offsetHeight / 2;
  });
  const done = v => {
    if (v != null) {
      inp.value = v;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }
    ov.remove();
    inp.focus({ preventScroll: true });
  };
  ov.addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (ev.target === ov) return done(null);
    if (!b) return;
    if (b.dataset.v != null) {
      const c = b.closest('.tpcol');
      c.querySelectorAll('.on').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      if (c.dataset.k === 'h') h = +b.dataset.v;
      else m = +b.dataset.v;
      return;
    }
    if (b.dataset.t === 'now') return done(hm(Date.now()));
    if (b.dataset.t === 'x') return done(null);
    done(pad(h) + ':' + pad(m));
  });
}
document.addEventListener(
  'click',
  ev => {
    const i = ev.target.closest && ev.target.closest('input.tpin');
    if (i && !i.disabled) {
      ev.preventDefault();
      timePicker(i);
    }
  },
  true
);
new MutationObserver(() => {
  hydrate();
  timeInputs();
}).observe(document.body, { childList: true, subtree: true });
