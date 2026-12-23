// Aika — Esplora (albero delle entry per data o committente/progetto, nota accanto) e lettura delle entry in sola lettura.
// Ciò che vive ancora in main.js arriva da initEsplora(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, hm, fday, fdur, pad } from '../util.js';
import { $, docs, setv, proj, dIds, exId } from './state.js';

let _D = {};
export function initEsplora(deps) {
  _D = deps;
}

/* ---------- LETTURA del diario: la entry si apre in sola lettura, si scorre tra le entry senza rischiare di aprire l'editor ---------- */
export let rdList = [],
  exIds = [];
/* ---------- Esplora: albero delle entry (per data o per committente/progetto) e vista nota accanto ---------- */
export let exOpenSet = (() => {
    try {
      const v = JSON.parse(localStorage.getItem('aika-exopen'));
      return v ? new Set(v) : null;
    } catch (e) {
      return null;
    }
  })(),
  exAll = new Set();
export const coarseNarrow = () => window.innerWidth <= 900;
export function exSetId(id) {
  setv('exId', id || '');
  try {
    sessionStorage.setItem('aika-exid', exId);
  } catch (e) {}
}
const MESIL = [
  'gennaio',
  'febbraio',
  'marzo',
  'aprile',
  'maggio',
  'giugno',
  'luglio',
  'agosto',
  'settembre',
  'ottobre',
  'novembre',
  'dicembre'
];
function exTree(es) {
  const { exGroup } = _D;
  // nodi: {k,l,n,kids|items}
  if (exGroup === 'progetto') {
    const cl = new Map();
    for (const e of es) {
      const p = e.project ? proj(e.project) : null,
        c = (p && p.client) || (p ? 'Senza committente' : 'Senza progetto'),
        pk = e.project || '-';
      if (!cl.has(c)) cl.set(c, new Map());
      const m = cl.get(c);
      if (!m.has(pk)) m.set(pk, { k: 'p' + pk, l: p ? p.name : 'Senza progetto', c: p && p.color, items: [] });
      m.get(pk).items.push(e);
    }
    return [...cl]
      .sort((a, b) => a[0].localeCompare(b[0], 'it'))
      .map(([c, m]) => ({ k: 'c' + c, l: c, kids: [...m.values()].sort((a, b) => a.l.localeCompare(b.l, 'it')) }));
  }
  const ys = new Map();
  for (const e of es) {
    const d = new Date(e.start),
      y = d.getFullYear(),
      mk = y + '-' + pad(d.getMonth() + 1);
    if (!ys.has(y)) ys.set(y, new Map());
    const m = ys.get(y);
    if (!m.has(mk)) m.set(mk, { k: 'm' + mk, l: MESIL[d.getMonth()], items: [] });
    m.get(mk).items.push(e);
  }
  return [...ys]
    .sort((a, b) => b[0] - a[0])
    .map(([y, m]) => ({ k: 'y' + y, l: String(y), kids: [...m.values()].sort((a, b) => b.k.localeCompare(a.k)) }));
}
function exIsOpen(k) {
  if (exOpenSet) return exOpenSet.has(k);
  const n = new Date(),
    y = n.getFullYear(),
    mk = y + '-' + pad(n.getMonth() + 1);
  return k === 'y' + y || k === 'm' + mk;
}
export function exToggle(k) {
  const { lsSet } = _D;
  if (!exOpenSet) {
    exOpenSet = new Set();
    const n = new Date();
    exOpenSet.add('y' + n.getFullYear());
    exOpenSet.add('m' + n.getFullYear() + '-' + pad(n.getMonth() + 1));
  }
  exOpenSet.has(k) ? exOpenSet.delete(k) : exOpenSet.add(k);
  lsSet('aika-exopen', JSON.stringify([...exOpenSet]));
}
const exCount = n => (n.items ? n.items.length : n.kids.reduce((s, x) => s + exCount(x), 0));
function exLeaf(e) {
  const { MESI, exGroup } = _D;
  const d = new Date(e.start),
    lab =
      exGroup === 'progetto'
        ? `${d.getDate()} ${MESI[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + String(d.getFullYear()).slice(2) : ''}`
        : pad(d.getDate());
  return `<a class="exl${e.id === exId ? ' on' : ''}" data-a="exopen" data-id="${esc(e.id)}" href="#diario" title="${esc((e.title || 'Senza titolo') + (e.project ? ' · ' + proj(e.project).name : ''))}"><span class="exd">${lab}</span>${exGroup === 'data' && e.project ? `<span class="exdot" style="--c:${esc(proj(e.project).color)}"></span>` : ''}<span class="ext">${esc(e.title || 'Senza titolo')}</span>${(e.note || '').trim() ? '' : '<span class="exe" title="Senza appunti"></span>'}</a>`;
}
function exNode(n, lev) {
  const { svgi } = _D;
  const op = exIsOpen(n.k),
    cnt = exCount(n);
  let inner = '';
  if (op) {
    if (n.kids) inner = n.kids.map(x => exNode(x, lev + 1)).join('');
    else {
      const lim = exAll.has(n.k) ? n.items.length : 150;
      inner =
        n.items.slice(0, lim).map(exLeaf).join('') +
        (n.items.length > lim
          ? `<button type="button" class="link small exmore" data-a="exall" data-k="${esc(n.k)}">Mostra tutte (${n.items.length})</button>`
          : '');
    }
  }
  return `<div class="exn lev${lev}${op ? ' open' : ''}"><button type="button" class="exh" data-a="extog" data-k="${esc(n.k)}" aria-expanded="${op}"><span class="exar">${svgi('<path d="M9 6l6 6-6 6"/>')}</span>${n.c ? `<span class="exdot" style="--c:${esc(n.c)}"></span>` : ''}<span class="ext">${esc(n.l)}</span><span class="exc">${cnt}</span></button>${op ? `<div class="exk">${inner}</div>` : ''}</div>`;
}
export function exFill() {
  const { dFiltered, exGroup } = _D;
  const t = $('#extree');
  if (!t) return;
  const es = dFiltered();
  exIds = es.map(e => e.id);
  $('#dcount') && ($('#dcount').textContent = `${es.length} entry`);
  const keep = t.scrollTop;
  t.innerHTML =
    `<div class="exhead"><div class="seg ctl exg" role="group" aria-label="Raggruppa"><button type="button" class="${exGroup === 'data' ? 'on' : ''}" data-a="exg" data-v="data">Per data</button><button type="button" class="${exGroup === 'progetto' ? 'on' : ''}" data-a="exg" data-v="progetto">Per progetto</button></div></div>` +
    (es.length
      ? exTree(es)
          .map(n => exNode(n, 0))
          .join('')
      : '<p class="small mute" style="padding:8px">Nessuna entry con questi filtri.</p>');
  t.scrollTop = keep;
  exPane();
}
export function exPane() {
  const { dFillList, svgi } = _D;
  const p = $('#expane');
  if (!p) return;
  const e = exId && docs[exId];
  if (!e) {
    if (!$('#dres')) {
      p.innerHTML = '<div id="dres"></div>';
      dFillList();
    }
    return;
  }
  const p0 = e.project ? proj(e.project) : null,
    i = exIds.indexOf(e.id),
    pv = i > 0 ? exIds[i - 1] : '',
    nx = i >= 0 && i < exIds.length - 1 ? exIds[i + 1] : '';
  const nav = (t, l, ic) =>
    `<button type="button" class="ghost sm" data-a="exopen" data-id="${esc(t)}" aria-label="${l}"${t ? '' : ' disabled'}>${svgi(ic)}</button>`;
  p.innerHTML = `<div class="exbar"><span class="crumbs small">${p0 ? `${p0.client ? `<span>${esc(p0.client)}</span><i>/</i>` : ''}<span>${esc(p0.name)}</span><i>/</i>` : ''}<span>${esc(fday(e.start || e.at, { day: 'numeric', month: 'short', year: 'numeric' }))}</span></span><span class="edsp"></span>
    ${nav(pv, 'Entry più recente', '<path d="M15 5l-7 7 7 7"/>')}${nav(nx, 'Entry precedente', '<path d="M9 5l7 7-7 7"/>')}<button type="button" class="ghost sm" data-a="edit" data-id="${esc(e.id)}" title="Modifica (e)">${svgi('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>')}<span>Modifica</span></button><button type="button" class="ghost sm" data-a="exclose" title="Torna all’elenco" aria-label="Chiudi la entry">${svgi('<path d="M6 6l12 12M18 6L6 18"/>')}</button></div>
    ${rdArticle(e)}`;
  document.querySelectorAll('#extree .exl').forEach(a => a.classList.toggle('on', a.dataset.id === exId));
}
function rdWhen(e) {
  const { edur, spanTxt } = _D;
  const ss = e.sessions || [],
    run = ss.some(x => !x[1]);
  return ss.length
    ? `${esc(fday(ss[0][0], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${esc(spanTxt(e))}${run ? ' · in corso' : ' · ' + fdur(edur(e))}`
    : `${esc(fday(e.at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${hm(e.at)}`;
}
function rdArticle(e, when) {
  const { ambChip, authorChip, citedHtml, isClose, pchip, phChip, rnote, tagChips } = _D;
  return `<article class="rdbody"><div class="small mute">${when || rdWhen(e)}</div><h1>${isClose(e) ? '<span class="amb">chiusura</span> ' : ''}${esc(e.title || (isClose(e) ? '' : 'Senza titolo'))}</h1>
    <div class="rdchips">${authorChip(e)}${e.project ? pchip(proj(e.project)) + phChip(e) : ''}${ambChip(e)}${tagChips(e)}</div>
    ${e.note ? `<div class="note rdnote">${rnote(e.note, e)}</div>` : '<p class="mute">Nessun appunto.</p>'}${citedHtml(e.id)}</article>`;
}
export function readEntry(id, list) {
  const { edur, modal, spanTxt, svgi } = _D;
  const e = docs[id];
  if (!e) return;
  setv('rdCur', id);
  if (list) rdList = list;
  else if (!rdList.includes(id)) rdList = dIds;
  const L = rdList,
    i = L.indexOf(id),
    n = L.length,
    pv = i > 0 ? L[i - 1] : '',
    nx = i >= 0 && i < n - 1 ? L[i + 1] : '';
  const ss = e.sessions || [],
    run = ss.some(x => !x[1]);
  const when = ss.length
    ? `${esc(fday(ss[0][0], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${esc(spanTxt(e))}${run ? ' · in corso' : ' · ' + fdur(edur(e))}`
    : `${esc(fday(e.at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${hm(e.at)}`;
  const nav = (t, l, ic) =>
    `<button type="button" class="ghost sm" data-a="rdnav" data-id="${esc(t)}" aria-label="${l}"${t ? '' : ' disabled'}>${svgi(ic)}</button>`;
  modal(
    `<div class="rd">
   <div class="edtop"><button type="button" class="ghost edback" data-a="close" title="Torna al diario (Esc)">${svgi('<path d="M15 5l-7 7 7 7"/>')}<span>Diario</span></button><span class="edsp"></span>
    ${nav(pv, 'Entry più recente', '<path d="M15 5l-7 7 7 7"/>')}<span class="small mute">${i >= 0 ? i + 1 + ' di ' + n : ''}</span>${nav(nx, 'Entry precedente', '<path d="M9 5l7 7-7 7"/>')}
    <button type="button" data-a="edit" data-id="${esc(e.id)}">${svgi('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>')} Modifica</button></div>
   ${rdArticle(e, when)}</div>`,
    null
  );
  $('#ov').classList.add('full', 'reading');
  $('#box').scrollTop = 0;
  const r = $('#box').querySelector('.rd');
  let x0 = null,
    y0 = 0;
  r.addEventListener(
    'touchstart',
    ev => {
      const t = ev.touches[0];
      x0 = t.clientX;
      y0 = t.clientY;
    },
    { passive: true }
  );
  r.addEventListener(
    'touchend',
    ev => {
      if (x0 == null) return;
      const t = ev.changedTouches[0],
        dx = t.clientX - x0,
        dy = t.clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) {
        const to = dx < 0 ? nx : pv;
        if (to) readEntry(to);
      }
    },
    { passive: true }
  );
  const f = r.querySelector('.edback');
  f && f.focus({ preventScroll: true });
}
