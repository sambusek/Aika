// Aika — vista Diario: tutte le entry con filtri, viste salvate, ricerca e lettura a scorrimento.
// Filtri in state.js (df, dview, dlimit: si cambiano con setv). Ciò che vive ancora in main.js arriva da initDiario(deps).
import { esc, low, hm, fday, fromKey, dkey, addDays, fdur, H, pad } from '../util.js';
import { $, docs, day, setv, proj, sett, DF0, df, dview, dlimit, exId } from './state.js';

let _D = {};
export function initDiario(deps) {
  _D = deps;
}

export const slug = s =>
  low(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'vista';
export const views = () => sett().views || [];
export const PER = { tutto: 'Sempre', settimana: 'Ultimi 7 giorni', mese: 'Ultimi 30 giorni', anno: 'Ultimo anno', custom: 'Intervallo' };
const SOLO = {
  '': 'Tutte le entry',
  senza: 'Appunti senza orario',
  appunti: 'Con testo',
  todo: 'Con cose da fare',
  tempo: 'Con tempo',
  pianificate: 'Pianificate',
  chiusure: 'Chiusure della giornata'
};
function dRange() {
  const now = Date.now();
  if (df.per === 'settimana') return [addDays(now, -7), Infinity];
  if (df.per === 'mese') return [addDays(now, -30), Infinity];
  if (df.per === 'anno') return [addDays(now, -365), Infinity];
  if (df.per === 'custom') return [df.from ? fromKey(df.from) : -Infinity, df.to ? addDays(fromKey(df.to), 1) : Infinity];
  return [-Infinity, Infinity];
}
const dActive = () =>
  !!(df.q || df.projects.length || df.themes.length || df.ambito || df.per !== 'tutto' || df.solo || (df.fields || []).length);
export function dFiltered() {
  const { ambitoOf, dFull, fmatch, fval, isClose, notes, thOf } = _D;
  const [a, b] = dRange(),
    s = low(df.q);
  return notes()
    .filter(e => {
      if (e.start < a || e.start >= b) return false;
      if (df.projects.length && !df.projects.includes(e.project)) return false;
      if (df.ambito && low(ambitoOf(e)) !== low(df.ambito)) return false;
      if (df.themes.length) {
        const t = thOf(e);
        if (!df.themes.every(k => t.has(k))) return false;
      }
      if ((dFull || df.solo === 'appunti') && !(e.note || '').trim()) return false;
      if (df.solo === 'todo' && !/^\s*[-*+] \[ \] /m.test(e.note || '')) return false;
      if (df.solo === 'tempo' && !(e.sessions || []).length) return false;
      if (df.solo === 'senza' && ((e.sessions || []).length || e.planned || isClose(e))) return false;
      if (df.solo === 'pianificate' && !e.planned) return false;
      if (df.solo === 'chiusure' && !isClose(e)) return false;
      if ((df.fields || []).length && !df.fields.every(x => fmatch(fval(e, x.k), x.v))) return false;
      if (
        s &&
        !((e.title || '') + ' ' + (e.note || '') + ' ' + (e.tags || []).join(' ') + ' ' + proj(e.project).name).toLowerCase().includes(s)
      )
        return false;
      return true;
    })
    .sort((x, y) => y.start - x.start);
}
export function vDiario() {
  const { coarseNarrow, dExp, dFull, fieldKeys, hidden, knownAmbiti, plumbOn, projects, rdMode, svgi, themeIndex } = _D;
  const sv = views().find(v => slug(v.name) === dview);
  const themes = [...themeIndex().values()].sort((a, b) => b.es.length - a.es.length);
  const chip = (lbl, a, v) =>
    `<button type="button" class="tag on" data-a="${a}" data-v="${esc(v)}" title="Togli il filtro">${lbl} ×</button>`;
  const chips = [
    ...df.projects.map(id => chip(esc(proj(id).name), 'dfrmp', id)),
    ...df.themes.map(k => chip('#' + esc((themeIndex().get(k) || { l: k }).l), 'dfrmt', k)),
    df.ambito ? chip('ambito: ' + esc(df.ambito), 'dfrma', '') : '',
    df.per !== 'tutto' ? chip(esc(df.per === 'custom' ? (df.from || '…') + ' → ' + (df.to || '…') : PER[df.per]), 'dfrmd', '') : '',
    df.solo ? chip(esc(SOLO[df.solo]), 'dfrms', '') : '',
    ...(df.fields || []).map((x, i) => chip(esc((fieldKeys().find(y => y.k === x.k) || { l: x.k }).l) + ': ' + esc(x.v), 'dfrmf', i))
  ].join('');
  return `<div class="dhead"><h1>${sv ? esc(sv.name) : 'Diario'}<span class="mute" id="dcount"></span></h1><div class="dtools"><div class="seg ctl dmode" role="group" aria-label="Modalità del diario"><button type="button" class="${rdMode ? 'on' : ''}" data-a="dmode" data-v="r" aria-pressed="${rdMode}" title="Lettura: toccando una entry si apre in sola lettura">${svgi('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>')}<span>Lettura</span></button><button type="button" class="${rdMode ? '' : 'on'}" data-a="dmode" data-v="m" aria-pressed="${!rdMode}" title="Modifica: toccando il titolo si apre l’editor">${svgi('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>')}<span>Modifica</span></button></div><button type="button" class="dtog${dExp ? ' on' : ''}" data-a="dexp" aria-pressed="${dExp}" title="Esplora: albero delle entry per data o per progetto, con la entry aperta accanto">${svgi('<path d="M4 5h6M4 5v14h6M4 12h6"/><rect x="12" y="3" width="8" height="4" rx="1"/><rect x="12" y="10" width="8" height="4" rx="1"/><rect x="12" y="17" width="8" height="4" rx="1"/>')}<span>Esplora</span></button><button type="button" class="dtog${dFull ? ' on' : ''}" data-a="dfull" aria-pressed="${dFull}" title="Mostra solo le entry che hanno testo, foto o schizzi">${svgi('<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7M9 7h3"/>')}<span>Solo con testo</span></button><button type="button" class="dtog${plumbOn ? ' on' : ''}" data-a="plumb" aria-pressed="${plumbOn}" title="Collegamenti nel testo: progetti, @persone, date, codici, link">${svgi('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>')}<span>Collegamenti</span></button><button type="button" class="dnew" data-a="newnote">${svgi('<path d="M12 5v14M5 12h14"/>')}<span>Appunto</span></button></div></div>
   <div class="dfil">
    <input id="dq" type="search" placeholder="Cerca nel testo, nei titoli, nei tag" value="${esc(df.q)}" aria-label="Cerca">
    <select id="dfp" aria-label="Filtra per progetto"><option value="">+ Progetto</option>${projects()
      .filter(p => !df.projects.includes(p.id))
      .map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`)
      .join('')}</select>
    <select id="dft" aria-label="Filtra per tag o tema"><option value="">+ Tag / tema</option>${themes
      .filter(t => !df.themes.includes(t.k))
      .map(t => `<option value="${esc(t.k)}">${esc(t.l)} (${t.es.length})</option>`)
      .join('')}</select>
    <select id="dfa" aria-label="Filtra per ambito"><option value="">Ogni ambito</option>${knownAmbiti()
      .filter(a => !hidden().has(low(a)))
      .map(a => `<option${low(a) === low(df.ambito) ? ' selected' : ''}>${esc(a)}</option>`)
      .join('')}</select>
    <select id="dfd" aria-label="Periodo">${Object.entries(PER)
      .map(([k, l]) => `<option value="${k}"${k === df.per ? ' selected' : ''}>${l}</option>`)
      .join('')}</select>
    ${df.per === 'custom' ? `<input type="date" id="dff" value="${esc(df.from)}" aria-label="Dal"><input type="date" id="dfu" value="${esc(df.to)}" aria-label="Al">` : ''}
    <select id="dfc" aria-label="Filtra per campo"><option value="">+ Campo</option>${fieldKeys()
      .map(x => `<option value="${esc(x.k)}">${esc(x.l)}</option>`)
      .join('')}</select>
    <select id="dfs" aria-label="Quali entry">${Object.entries(SOLO)
      .map(([k, l]) => `<option value="${k}"${k === df.solo ? ' selected' : ''}>${l}</option>`)
      .join('')}</select>
   </div>
   ${chips ? `<div class="row" style="margin:4px 0 6px">${chips}</div>` : ''}
   <div class="row" style="margin-bottom:14px">${dActive() ? `<button type="button" class="ghost" data-a="dfreset">Azzera filtri</button>` : ''}${dActive() && !sv ? `<button type="button" class="ghost" data-a="dfsave">Salva come vista…</button>` : ''}${sv ? `<button type="button" class="ghost" data-a="dfupd">Aggiorna la vista</button><button type="button" class="ghost" data-a="dfdel">Elimina la vista</button>` : ''}</div>
   ${dExp && !coarseNarrow() ? `<div class="dexp"><nav class="extree" id="extree" aria-label="Esplora"></nav><div class="expane" id="expane">${exId && docs[exId] ? '' : '<div id="dres"></div>'}</div></div>` : dExp ? `<nav class="extree" id="extree" aria-label="Esplora"></nav>` : `<div class="dgrid"><div id="dres"></div><aside id="daside"></aside></div>`}`;
}
export function dFillList() {
  const {} = _D;
  const x = exId;
  setv('exId', '');
  try {
    dFill(true);
  } finally {
    setv('exId', x);
  }
}
export function dFill(inner) {
  const {
    ambChip,
    authorChip,
    coarseNarrow,
    dExp,
    dFull,
    dur,
    echo,
    edur,
    exFill,
    isClose,
    notes,
    pchip,
    phChip,
    rdMode,
    rnote,
    segs,
    shift,
    spanTxt,
    tagChips,
    thOf,
    themeIndex
  } = _D;
  if (dExp && !inner) {
    exFill();
    if (coarseNarrow() || (exId && docs[exId])) return;
  }
  const es = dFiltered(),
    shown = es.slice(0, dlimit),
    by = new Map();
  shown.forEach(e => {
    const k = dkey(e.start);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(e);
  });
  const tot = es.reduce((s, e) => s + edur(e), 0);
  $('#dcount').textContent = `${es.length} entry${tot ? ' · ' + fdur(tot) : ''}`;
  setv(
    'dIds',
    shown.map(e => e.id)
  );
  $('#dres').innerHTML =
    [...by]
      .map(
        ([
          k,
          list
        ]) => `<section class="dday"><h3><span class="lk" data-a="dfday" data-d="${k}" title="Solo questo giorno">${esc(fday(fromKey(k), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</span></h3>
     ${list
       .map(
         e => `<article class="dent${rdMode ? ' rdable' : ''}"${rdMode ? ` data-a="dread" data-id="${esc(e.id)}"` : ''}><div class="small mute dt">${(e.sessions || []).length || e.planned ? spanTxt(e, k).split(', ').join('<br>') : `<span class="ndot" style="--c:${esc(proj(e.project).color)}" title="Appunto senza orario"></span>${hm(e.at)}`}${(e.sessions || []).length ? '<br><b>' + fdur(edur(e)) + '</b>' : ''}${e.planned ? '<br>prev. ' + fdur(e.planned * H) : ''}</div>
      <div><div class="ti"${rdMode ? '' : ` data-a="edit" data-id="${esc(e.id)}"`}>${isClose(e) ? '<span class="amb">chiusura</span> ' : ''}${esc(e.title || (isClose(e) ? '' : 'Senza titolo'))}</div>
      <div>${authorChip(e)}${e.project ? pchip(proj(e.project)) + phChip(e) : ''}${ambChip(e)}${tagChips(e)}</div>${e.note ? `<div class="note">${rnote(e.note, e)}</div>` : ''}</div></article>`
       )
       .join('')}</section>`
      )
      .join('') +
      (es.length > dlimit
        ? `<div class="row" style="margin:16px 0"><button type="button" class="ghost" data-a="dmore">Mostra altre ${Math.min(60, es.length - dlimit)}</button></div>`
        : '') ||
    `<div class="empty">${dFull ? 'Nessuna entry con testo in questa selezione. <button type="button" class="ghost sm" data-a="dfull">Mostra tutte</button>' : 'Nessuna entry con questi filtri.'}</div>`;
  // a lato: percorso del tema scelto, calendario del mese, ricordi
  let side = '';
  if (df.themes.length === 1) {
    const k = df.themes[0],
      rel = new Map(),
      ps = new Set();
    es.forEach(e => {
      ps.add(e.project);
      thOf(e).forEach((l, kk) => {
        if (kk !== k) rel.set(kk, { l, n: (rel.get(kk)?.n || 0) + 1 });
      });
    });
    side += `<div class="dbox"><div style="font-weight:700">Percorso #${esc((themeIndex().get(k) || { l: k }).l)}</div><p class="small mute" style="margin:2px 0 8px">${es.length} entry in ${[...ps].filter(Boolean).length} progetti${es.length ? `, dal ${esc(fday(es[es.length - 1].start, { day: 'numeric', month: 'short', year: 'numeric' }))}` : ''}</p>
      ${
        rel.size
          ? `<div class="small mute">Temi collegati</div><div>${[...rel]
              .sort((a, b) => b[1].n - a[1].n)
              .slice(0, 12)
              .map(
                ([kk, v]) =>
                  `<button type="button" class="tag" data-a="theme" data-k="${esc(kk)}">${esc(v.l)} <span class="mute">&nbsp;${v.n}</span></button>`
              )
              .join('')}</div>`
          : ''
      }</div>`;
  }
  const d = new Date(new Date(fromKey(day)).getFullYear(), new Date(fromKey(day)).getMonth(), 1),
    y = d.getFullYear(),
    m = d.getMonth(),
    nd = new Date(y, m + 1, 0).getDate(),
    lead = (d.getDay() + 6) % 7,
    td = dkey(Date.now()),
    cnt = {},
    hrs = {};
  notes().forEach(e => {
    const k = dkey(e.start);
    cnt[k] = (cnt[k] || 0) + 1;
  });
  segs().forEach(x => {
    const k = dkey(x.start);
    hrs[k] = (hrs[k] || 0) + dur(x) / H;
  });
  const mx = Math.max(1, ...Object.values(hrs)),
    selDay = df.per === 'custom' && df.from && df.from === df.to ? df.from : '';
  side += `<div class="dbox"><div class="row" style="justify-content:space-between;margin-bottom:6px"><button type="button" class="ghost sm" data-a="mprev" aria-label="Mese precedente">‹</button><b style="text-transform:capitalize">${esc(d.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }))}</b><button type="button" class="ghost sm" data-a="mnext" aria-label="Mese successivo">›</button></div>
    <div class="cal">${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map(x => `<span class="wd">${x}</span>`).join('')}${[...Array(lead)].map(() => '<span></span>').join('')}${[
      ...Array(nd)
    ]
      .map((_, i) => {
        const k = y + '-' + pad(m + 1) + '-' + pad(i + 1),
          h = hrs[k] || 0,
          pc = h ? Math.round(18 + (h / mx) * 72) : 0;
        return `<button type="button" data-a="dfday" data-d="${k}" class="${pc > 55 ? 'dk' : ''}${k === selDay ? ' sel' : ''}${k === td ? ' td' : ''}${cnt[k] ? ' has' : ''}" style="${pc ? `background:color-mix(in srgb,var(--ink) ${pc}%,var(--bg))` : ''}" aria-label="${esc(fday(fromKey(k), { weekday: 'long', day: 'numeric', month: 'long' }))}: ${cnt[k] || 0} entry, ${fdur(h * H)}">${i + 1}</button>`;
      })
      .join('')}</div>
    <p class="small mute calhint" style="margin:6px 0 0">Più scuro = più ore registrate; un punto = ci sono entry. Tocca un giorno per vederlo.</p></div>`;
  if (!dActive())
    side += `<div class="dbox">${echo('Un mese fa', shift(Date.now(), 0, -1))}</div><div class="dbox">${echo('Un anno fa', shift(Date.now(), -1, 0))}</div>`;
  const da = $('#daside');
  if (da) da.innerHTML = side;
}
export function setDf(ch) {
  const { render } = _D;
  Object.assign(df, ch);
  setv('dlimit', 60);
  render();
}
export function openView(name) {
  const v = views().find(x => slug(x.name) === name);
  if (!v) return false;
  setv('df', { ...DF0(), ...JSON.parse(JSON.stringify(v.f)) });
  setv('dview', name);
  return true;
}
export function saveView() {
  const { modal, put } = _D;
  modal(
    `<h2>Salva vista</h2><label>Nome<input name="n" required placeholder="es. Corso Venezia · decisioni"></label><p class="small mute">La vista salva i filtri attuali e compare nel menu sotto Diario. Si sincronizza con gli altri dispositivi (è in aika.md).</p><div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      const n = f.n.trim();
      if (!n) return 'Serve un nome';
      if (views().some(v => slug(v.name) === slug(n))) return 'Esiste già una vista con questo nome';
      const st = sett();
      put({ ...st, views: [...views(), { name: n, f: JSON.parse(JSON.stringify(df)) }] });
      setTimeout(() => {
        location.hash = 'diario-' + slug(n);
      }, 0);
    }
  );
}
