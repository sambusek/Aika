// Aika — vista Report: riepilogo come in Toggl (filtri, ore per giorno, distribuzione, dettaglio), stampa/PDF,
// esportazioni Markdown e CSV. Stato del report: rp (periodo), rpx (raggruppamenti), rfil (filtri).
// Ciò che vive ancora in main.js arriva da initReport(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, low, hm, fday, fromKey, dkey, addDays, monday, fdur, H, isoWeek, clock } from '../util.js';
import { day, ctx, NOP, proj, list } from './state.js';

let _D = {};
export function initReport(deps) {
  _D = deps;
}
export let rp = { per: 'week', off: 0, proj: '', from: '', to: '' };
/* ---------- REPORT: riepilogo come in Toggl (filtri, ore per giorno, distribuzione, dettaglio) ---------- */
export const DIMS = [
  ['progetto', 'Progetti'],
  ['committente', 'Committenti'],
  ['ambito', 'Ambiti'],
  ['tag', 'Tag'],
  ['descrizione', 'Descrizioni'],
  ['giorno', 'Giorni'],
  ['persona', 'Persone']
];
export let rpx = (() => {
    let o = {};
    try {
      o = JSON.parse(localStorage.getItem('aika-report')) || {};
    } catch (e) {}
    return { slice: o.slice || 'progetto', by: o.by || 'progetto', sub: o.sub ?? 'descrizione' };
  })(),
  ropen = new Set();
export const rfil = { clients: [], projects: [], tags: [], ambiti: [], q: '' };
export const saveRpx = () => {
  try {
    localStorage.setItem('aika-report', JSON.stringify(rpx));
  } catch (e) {}
};
export function range() {
  const now = Date.now(),
    d = new Date(now);
  const g = new Date(fromKey(day));
  if (rp.per === 'week') {
    const a = monday(fromKey(day));
    return [a, addDays(a, 7)];
  }
  if (rp.per === 'month') {
    return [new Date(g.getFullYear(), g.getMonth(), 1).getTime(), new Date(g.getFullYear(), g.getMonth() + 1, 1).getTime()];
  }
  if (rp.per === 'year') {
    return [new Date(g.getFullYear(), 0, 1).getTime(), new Date(g.getFullYear() + 1, 0, 1).getTime()];
  }
  const a = rp.from ? fromKey(rp.from) : addDays(monday(now), -28),
    b = rp.to ? addDays(fromKey(rp.to), 1) : addDays(monday(now), 7);
  return [a, Math.max(b, a + 864e5)];
}
export const rMatch = x => {
  const { ambitoOf } = _D;
  const e = x.e || x,
    p = proj(x.project);
  if (rfil.projects.length && !rfil.projects.includes(x.project || '')) return false;
  if (rfil.clients.length && !rfil.clients.includes(p.client || '')) return false;
  if (rfil.tags.length && !(e.tags || []).some(t => rfil.tags.includes(t)) && !(rfil.tags.includes('') && !(e.tags || []).length))
    return false;
  if (rfil.ambiti.length && !rfil.ambiti.includes(x.amb || ambitoOf(e))) return false;
  if (rfil.q) {
    const h = low((x.title || e.title || '') + ' ' + (e.note || ''));
    if (
      !low(rfil.q)
        .split(/\s+/)
        .filter(Boolean)
        .every(w => h.includes(w))
    )
      return false;
  }
  return true;
};
export function reportData() {
  const { inSpan, isClose, notes, plans, segs, thOf } = _D;
  const [a, b] = range(),
    now = Date.now();
  const es = segs()
    .filter(x => x.start < b && (x.end || now) > a && rMatch(x))
    .map(x => ({ ...x, ms: inSpan(x, a, b, now) }))
    .filter(x => x.ms > 0);
  const ps = plans().filter(p => {
    const t = fromKey(p.date);
    return t >= a && t < b && rMatch(p);
  });
  const ns = notes().filter(e => !isClose(e) && e.note && e.start >= a && e.start < b && rMatch(e));
  const T = es.reduce((s, x) => s + x.ms, 0),
    P = ps.reduce((s, p) => s + p.hours, 0) * H;
  const th = new Map();
  ns.forEach(e => thOf(e).forEach((l, k) => th.set(k, { l, n: (th.get(k)?.n || 0) + 1 })));
  const elapsed = Math.max(1, Math.round((Math.min(b, addDays(fromKey(dkey(now)), 1)) - a) / 864e5));
  return { a, b, es, ps, ns, T, P, th, elapsed: a > now ? Math.round((b - a) / 864e5) : elapsed };
}
export const group = (list, by, val) => {
  const { gby } = _D;
  const m = new Map();
  list.forEach(x => {
    const g = gby(x, by);
    const o = m.get(g.k) || { g, v: 0, items: [] };
    o.v += val(x);
    o.items.push(x);
    m.set(g.k, o);
  });
  return [...m.values()].sort((p, q) => q.v - p.v);
};
const hdec = ms => {
  const h = ms / H;
  return (h >= 10 ? h.toFixed(1) : h.toFixed(2)).replace(/\.?0+$/, '').replace('.', ',') + ' h';
};

// ore per giorno (o per settimana / mese se il periodo è lungo), con il pianificato come contorno
function rBars(d) {
  const { MESI, inSpan } = _D;
  const nd = Math.round((d.b - d.a) / 864e5),
    unit = nd <= 31 ? 'd' : nd <= 190 ? 'w' : 'm',
    bk = [];
  for (let t = d.a; t < d.b;) {
    const n =
      unit === 'd'
        ? addDays(t, 1)
        : unit === 'w'
          ? addDays(t, 7)
          : new Date(new Date(t).getFullYear(), new Date(t).getMonth() + 1, 1).getTime();
    bk.push({ a: t, b: Math.min(n, d.b), v: 0, p: 0 });
    t = n;
  }
  d.es.forEach(x =>
    bk.forEach(k => {
      k.v += inSpan(x, k.a, k.b, Date.now());
    })
  );
  d.ps.forEach(p => {
    const t = fromKey(p.date),
      k = bk.find(k => t >= k.a && t < k.b);
    if (k) k.p += p.hours * H;
  });
  const mx = Math.max(H, ...bk.map(k => Math.max(k.v, k.p))),
    step = [1, 2, 4, 5, 10, 20, 25, 50, 100, 200, 500].find(s => mx / H / s <= 5) || 1000,
    top = Math.ceil(mx / H / step) * step * H;
  const W = 760,
    Hh = 330,
    L = 40,
    B = 34,
    bw = (W - L) / bk.length,
    y = v => Hh - B - (v / top) * (Hh - B - 22);
  const lbl = k =>
    unit === 'd'
      ? nd <= 7
        ? `<tspan font-weight="600">${esc(new Date(k.a).toLocaleDateString('it-IT', { weekday: 'short' }))}</tspan> ${new Date(k.a).getDate()}`
        : new Date(k.a).getDate()
      : unit === 'w'
        ? fday(k.a, { day: 'numeric', month: 'short' })
        : MESI[new Date(k.a).getMonth()];
  const every = Math.ceil(bk.length / (unit === 'd' && nd > 7 ? 16 : 14));
  return `<svg class="rbars" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Ore per ${unit === 'd' ? 'giorno' : unit === 'w' ? 'settimana' : 'mese'}">
   ${[...Array(Math.round(top / H / step) + 1)]
     .map((_, i) => {
       const v = i * step * H;
       return `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="ax">${i * step}h</text>`;
     })
     .join('')}
   ${bk
     .map((k, i) => {
       const x = L + i * bw,
         w = Math.max(2, bw * 0.62),
         cx = x + (bw - w) / 2;
       return `<g><title>${esc(fday(k.a, { weekday: 'short', day: 'numeric', month: 'short' }))}${unit !== 'd' ? ' →' : ''}: ${fdur(k.v)}${k.p ? ` (previste ${fdur(k.p)})` : ''}</title>
     ${k.p ? `<rect x="${cx - 1}" y="${y(k.p)}" width="${w + 2}" height="${y(0) - y(k.p)}" class="pl" rx="3"/>` : ''}
     ${k.v ? `<rect x="${cx}" y="${y(k.v)}" width="${w}" height="${y(0) - y(k.v)}" class="bv" rx="3"/>` : ''}
     ${k.v && bw >= 22 ? `<text x="${cx + w / 2}" y="${y(k.v) - 6}" text-anchor="middle" class="vl">${hdec(k.v)}</text>` : ''}
     ${i % every === 0 ? `<text x="${x + bw / 2}" y="${Hh - 12}" text-anchor="middle" class="ax">${lbl(k)}</text>` : ''}</g>`;
     })
     .join('')}
   <line x1="${L}" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="base"/></svg>`;
}

// ciambella della distribuzione
function rDonut(d) {
  const gs = group(d.es, rpx.slice, x => x.ms),
    T = d.T || 1,
    R = 90,
    r = 58,
    C = 130;
  let acc = 0;
  const top = gs.slice(0, 9),
    rest = gs.slice(9).reduce((s, o) => s + o.v, 0);
  if (rest) top.push({ g: { k: '~', label: 'Altri', color: '#9a9a94' }, v: rest });
  const arc = (a0, a1) => {
    const p = (a, rr) => [C + rr * Math.sin(a), C - rr * Math.cos(a)],
      [x0, y0] = p(a0, R),
      [x1, y1] = p(a1, R),
      [x2, y2] = p(a1, r),
      [x3, y3] = p(a0, r),
      l = a1 - a0 > Math.PI ? 1 : 0;
    return `M${x0} ${y0}A${R} ${R} 0 ${l} 1 ${x1} ${y1}L${x2} ${y2}A${r} ${r} 0 ${l} 0 ${x3} ${y3}Z`;
  };
  const segs2 = top
    .map(o => {
      const a0 = (acc / T) * 2 * Math.PI;
      acc += o.v;
      const a1 = Math.min((acc / T) * 2 * Math.PI, 2 * Math.PI - 1e-4),
        m = (a0 + a1) / 2,
        pc = (o.v / T) * 100;
      return `<path d="${arc(a0, a1)}" fill="${esc(o.g.color)}" class="sl"><title>${esc(o.g.label)}: ${fdur(o.v)} (${pc.toFixed(1).replace('.', ',')}%)</title></path>${pc >= 4 ? `<text x="${C + (R + 22) * Math.sin(m)}" y="${C - (R + 22) * Math.cos(m) + 4}" text-anchor="middle" class="pc">${pc.toFixed(1).replace('.', ',')}%</text>` : ''}`;
    })
    .join('');
  return `<svg class="rdonut" viewBox="0 0 260 260" role="img" aria-label="Distribuzione">${d.T ? segs2 : `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="var(--line)" stroke-width="${R - r}"/>`}
   <text x="${C}" y="${C + 2}" text-anchor="middle" class="tot" style="font-size:${clock(d.T).length > 8 ? 19 : 24}px">${clock(d.T)}</text><text x="${C}" y="${C + 22}" text-anchor="middle" class="ax">${esc((DIMS.find(x => x[0] === rpx.slice) || [])[1] || '').toUpperCase()}</text></svg>
   <div class="rleg">${top.map(o => `<span><i style="background:${esc(o.g.color)}"></i>${esc(o.g.label)} <b>${((o.v / T) * 100).toFixed(1).replace('.', ',')}%</b></span>`).join('')}</div>`;
}

function rTable(d) {
  const { gby, svgi } = _D;
  const gs = group(d.es, rpx.by, x => x.ms),
    T = d.T || 1,
    pl = new Map();
  d.ps.forEach(p => {
    const k = gby(p, rpx.by).k;
    pl.set(k, (pl.get(k) || 0) + p.hours * H);
  });
  const hasP = d.ps.length > 0;
  const row = (o, lvl, key) => {
    const open = ropen.has(key),
      canOpen = lvl === 0 && rpx.sub && rpx.sub !== rpx.by;
    return `<div class="rtr lvl${lvl}${open ? ' open' : ''}"${canOpen ? ` data-a="rtog" data-k="${esc(key)}" role="button" tabindex="0" aria-expanded="${open}"` : ''}>
     <span class="rtn">${canOpen ? `<span class="chev">${svgi('<path d="M9 6l6 6-6 6"/>')}</span>` : '<span class="chev"></span>'}${lvl === 0 || rpx.sub !== 'descrizione' ? `<i style="background:${esc(o.g.color)}"></i>` : ''}<span class="rtl"><span class="lb" style="${lvl === 0 && o.g.by === 'progetto' ? `--c:${esc(o.g.color)}` : ''}">${esc(o.g.label)}</span><span class="rts mute">${o.g.sub ? `<span class="rsb">${esc(o.g.sub)}</span>` : ''}${lvl === 0 ? `<span class="rcn">(${o.items.length})</span>` : ''}</span></span></span>
     <span class="rtd">${clock(o.v)}</span><span class="rtp"><span class="pbarx"><i style="width:${(o.v / T) * 100}%;background:${esc(o.g.color)}"></i></span><span class="pcv">${((o.v / T) * 100).toFixed(2).replace('.', ',')}%</span></span>${hasP ? `<span class="rtd mute">${lvl === 0 && pl.get(o.g.k) ? fdur(pl.get(o.g.k)) : ''}</span>` : ''}</div>
     ${
       open
         ? group(o.items, rpx.sub, x => x.ms)
             .map(s => row(s, 1, key + '|' + s.g.k))
             .join('')
         : ''
     }`;
  };
  const sel = (id, v, opts) =>
    `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}"${v === k ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  return `<div class="rcard"><div class="rch"><h2>Dettaglio</h2><span class="edsp"></span><label class="rsel">Raggruppa per ${sel('rby', rpx.by, DIMS)}</label><label class="rsel">e poi ${sel('rsub', rpx.sub, [['', '—'], ...DIMS])}</label></div>
   <div class="rtable"><div class="rtr rth"><span>${esc((DIMS.find(x => x[0] === rpx.by) || [])[1])}${rpx.sub ? ' | ' + esc((DIMS.find(x => x[0] === rpx.sub) || [])[1]) : ''}</span><span class="rtd">Durata</span><span class="rtp">%</span>${hasP ? '<span class="rtd">Previste</span>' : ''}</div>
   ${gs.map(o => row(o, 0, o.g.k)).join('') || '<div class="empty">Nessun tempo registrato con questi filtri.</div>'}</div></div>`;
}

function rChips() {
  const { I_FOLD, svgi } = _D;
  const n = k => rfil[k].length,
    c = (k, l, ic) =>
      `<button type="button" class="rchip${n(k) ? ' on' : ''}" data-a="rfil" data-k="${k}">${svgi(ic)}${l}${n(k) ? ` · ${n(k)}` : ''}</button>`;
  return `<div class="rchips">${c('clients', 'Committente', '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-4 4-6 7-6s6 2 7 6"/>')}${c('projects', 'Progetto', I_FOLD)}${c('tags', 'Tag', '<path d="M4 12V5a1 1 0 0 1 1-1h7l8 8-8 8z"/><circle cx="8.5" cy="8.5" r="1.3"/>')}${c('ambiti', 'Ambito', '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 3 2.5 13 0 16"/>')}
   <label class="rq">${svgi('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>')}<input type="search" id="rq" value="${esc(rfil.q)}" placeholder="Descrizione o appunti" aria-label="Filtra per descrizione"></label>
   ${['clients', 'projects', 'tags', 'ambiti'].some(n) || rfil.q ? '<button type="button" class="link" data-a="rclear">Togli i filtri</button>' : ''}</div>`;
}
export function rFilterDialog(k) {
  const { NOC, dur, knownAmbiti, modal, render, segs } = _D;
  const [a, b] = range(),
    now = Date.now(),
    inR = segs().filter(x => x.start < b && (x.end || now) > a);
  let items;
  if (k === 'projects')
    items = list('project')
      .map(p => ({ v: p.id, l: p.name, s: p.client, c: p.color }))
      .concat([{ v: '', l: 'Senza progetto', c: NOC }]);
  else if (k === 'clients')
    items = [...new Set(list('project').map(p => p.client || ''))].map(c => ({ v: c, l: c || 'Senza committente' }));
  else if (k === 'tags')
    items = [...new Set(list('entry').flatMap(e => e.tags || []))].map(t => ({ v: t, l: '#' + t })).concat([{ v: '', l: 'Senza tag' }]);
  else items = knownAmbiti().map(x => ({ v: x, l: x }));
  const used = new Map();
  inR.forEach(x => {
    const v = k === 'projects' ? x.project || '' : k === 'clients' ? proj(x.project).client || '' : k === 'ambiti' ? x.amb : null;
    if (v != null) used.set(v, (used.get(v) || 0) + dur(x));
    if (k === 'tags') ((x.tags || []).length ? x.tags : ['']).forEach(t => used.set(t, (used.get(t) || 0) + dur(x)));
  });
  items.sort((p, q) => (used.get(q.v) || 0) - (used.get(p.v) || 0) || String(p.l).localeCompare(String(q.l)));
  const title = { projects: 'Progetto', clients: 'Committente', tags: 'Tag', ambiti: 'Ambito' }[k];
  modal(
    `<h2>Filtra per ${title.toLowerCase()}</h2><input type="search" id="rfq" placeholder="Cerca" autocomplete="off" aria-label="Cerca">
   <div class="rflist">${items.map((it, i) => `<label class="rfi" data-l="${esc(low(it.l + ' ' + (it.s || '')))}"><input type="checkbox" name="v${i}" value="${esc(it.v)}"${rfil[k].includes(it.v) ? ' checked' : ''}>${it.c ? `<i style="background:${esc(it.c)}"></i>` : ''}<span>${esc(it.l)}${it.s ? ` <span class="mute">• ${esc(it.s)}</span>` : ''}</span><span class="mute small">${used.get(it.v) ? fdur(used.get(it.v)) : ''}</span></label>`).join('')}</div>
   <div class="row"><button>Applica</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      rfil[k] = Object.keys(f)
        .filter(n => /^v\d+$/.test(n))
        .map(n => f[n]);
      ropen.clear();
      render();
    }
  );
}

// esportazione PDF: la pagina del report in versione da stampa (il browser la salva come PDF)
let rprint = null;
export function rPdfDialog() {
  const { close, modal, render } = _D;
  const [a, b] = range(),
    o = rprint || {};
  modal(
    `<h2>Esporta il report in PDF</h2>
   <label>Titolo<input name="t" value="${esc(o.t || 'Report ore')}"></label>
   <label>Sottotitolo (facoltativo)<input name="s" value="${esc(o.s || '')}" placeholder="Es. per Il Prisma, commessa Salesforce"></label>
   <div class="grid2"><label class="swt"><input type="checkbox" name="g" checked> <span>Grafici</span></label><label class="swt"><input type="checkbox" name="x" checked> <span>Dettaglio completo (con il secondo livello aperto)</span></label>
   <label class="swt"><input type="checkbox" name="n"${d0Notes() ? ' checked' : ''}> <span>Sintesi degli appunti</span></label><label class="swt"><input type="checkbox" name="e"> <span>Elenco di tutte le voci</span></label></div>
   <p class="small mute" style="margin:0">Si apre la finestra di stampa: scegli «Salva come PDF». Periodo e filtri sono quelli attivi nel report (${esc(fday(a, { day: 'numeric', month: 'short' }))} – ${esc(fday(b - 1, { day: 'numeric', month: 'short', year: 'numeric' }))}).</p>
   <div class="row"><button>Crea il PDF</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      rprint = { t: f.t.trim() || 'Report ore', s: f.s.trim(), g: !!f.g, x: !!f.x, n: !!f.n, e: !!f.e };
      close();
      const old = document.title;
      document.title = `${rprint.t} ${dkey(a)} – ${dkey(b - 1)}`;
      document.body.classList.add('printing');
      render();
      const done = () => {
        document.title = old;
        document.body.classList.remove('printing');
        rprint = { ...rprint, on: false };
        render();
        window.removeEventListener('afterprint', done);
      };
      window.addEventListener('afterprint', done);
      setTimeout(() => window.print(), 120);
    }
  );
}
const d0Notes = () => reportData().ns.length > 0;
function rPrintHead(d) {
  const f = [];
  if (rfil.clients.length) f.push('committente: ' + rfil.clients.map(x => x || 'nessuno').join(', '));
  if (rfil.projects.length) f.push('progetto: ' + rfil.projects.map(id => proj(id).name).join(', '));
  if (rfil.tags.length) f.push('tag: ' + rfil.tags.map(t => (t ? '#' + t : 'nessuno')).join(', '));
  if (rfil.ambiti.length) f.push('ambito: ' + rfil.ambiti.join(', '));
  if (rfil.q) f.push('testo: “' + rfil.q + '”');
  if (ctx !== 'completo') f.push('contesto: ' + ctx);
  return `<header class="phead1"><div><h1>${esc(rprint.t)}</h1>${rprint.s ? `<p class="psub">${esc(rprint.s)}</p>` : ''}<p class="pmeta">${esc(fday(d.a, { day: 'numeric', month: 'long', year: 'numeric' }))} – ${esc(fday(d.b - 1, { day: 'numeric', month: 'long', year: 'numeric' }))}${f.length ? ' · ' + esc(f.join(' · ')) : ''}</p></div><div class="pgen">Aika · creato il ${esc(fday(Date.now(), { day: 'numeric', month: 'long', year: 'numeric' }))} alle ${hm(Date.now())}</div></header>`;
}
function rEntries(d) {
  const by = new Map();
  d.es.forEach(x => {
    const k = dkey(x.start);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(x);
  });
  return `<div class="rcard pentries"><div class="rch"><h2>Voci</h2></div><table class="ptab"><thead><tr><th>Data</th><th>Orario</th><th>Progetto</th><th>Attività</th><th class="r">Durata</th></tr></thead><tbody>${[
    ...by
  ]
    .sort((p, q) => (p[0] < q[0] ? -1 : 1))
    .map(([k, xs]) =>
      xs
        .sort((p, q) => p.start - q.start)
        .map(
          (x, i) =>
            `<tr><td>${i ? '' : esc(fday(fromKey(k), { weekday: 'short', day: 'numeric', month: 'short' }))}</td><td>${hm(x.start)}–${x.end ? hm(x.end) : '…'}</td><td>${esc(proj(x.project).name)}</td><td>${esc(x.title || '')}</td><td class="r">${clock(x.ms)}</td></tr>`
        )
        .join('')
    )
    .join('')}<tr class="ptot"><td colspan="4">Totale</td><td class="r">${clock(d.T)}</td></tr></tbody></table></div>`;
}
export function vReport() {
  const { I_CAL, edur, pchip, rnote, svgi } = _D;
  const d = reportData();
  if (rprint && document.body.classList.contains('printing')) {
    const keep = new Set(ropen);
    if (rprint.x) group(d.es, rpx.by, x => x.ms).forEach(o => ropen.add(o.g.k));
    const html = `${rPrintHead(d)}<div class="rkpis"><div><span>Ore totali</span><b>${clock(d.T)}</b></div>${d.P ? `<div><span>Previste</span><b>${fdur(d.P)}</b></div>` : ''}<div><span>Media giornaliera</span><b>${(d.T / d.elapsed / H).toFixed(2).replace('.', ',')} ore</b></div><div><span>Voci</span><b>${d.es.length}</b></div></div>
     ${rprint.g ? `<div class="rgrid"><div class="rcard"><div class="rch"><h2>Durata per ${Math.round((d.b - d.a) / 864e5) <= 31 ? 'giorno' : Math.round((d.b - d.a) / 864e5) <= 190 ? 'settimana' : 'mese'}</h2></div>${rBars(d)}</div><div class="rcard"><div class="rch"><h2>Distribuzione per ${esc(((DIMS.find(x => x[0] === rpx.slice) || [])[1] || '').toLowerCase())}</h2></div>${rDonut(d)}</div></div>` : ''}
     ${rTable(d)}${rprint.e ? rEntries(d) : ''}${
       rprint.n && d.ns.length
         ? `<div class="rcard"><div class="rch"><h2>Sintesi degli appunti</h2></div>${group(d.ns, 'progetto', () => 1)
             .map(
               o =>
                 `<h3 style="margin:14px 0 4px">${esc(o.g.label)}</h3>${o.items
                   .sort((x, y) => x.start - y.start)
                   .map(
                     e =>
                       `<div class="step"><div class="small"><b>${esc(fday(e.start))}</b></div><div><div style="font-weight:600">${esc(e.title || 'Senza titolo')}</div><div class="note">${rnote(e.note, e)}</div></div></div>`
                   )
                   .join('')}`
             )
             .join('')}</div>`
         : ''
     }`;
    ropen.clear();
    keep.forEach(k => ropen.add(k));
    return `<div class="rprint">${html}</div>`;
  }

  const wo = Math.round((monday(fromKey(day)) - monday(Date.now())) / (7 * 864e5)),
    lbl =
      rp.per === 'week'
        ? (wo === 0
            ? 'Questa settimana'
            : wo === -1
              ? 'Settimana scorsa'
              : fday(d.a, { day: 'numeric', month: 'short' }) +
                ' – ' +
                fday(d.b - 1, { day: 'numeric', month: 'short', year: 'numeric' })) +
          ' · S' +
          isoWeek(d.a)
        : rp.per === 'month'
          ? new Date(d.a).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
          : rp.per === 'year'
            ? String(new Date(d.a).getFullYear())
            : fday(d.a, { day: 'numeric', month: 'short' }) + ' – ' + fday(d.b - 1, { day: 'numeric', month: 'short', year: 'numeric' });
  const ah = d.T / d.elapsed;
  return `<div class="rtop"><h1>Report</h1><span class="edsp"></span><div class="ract"><button type="button" data-a="rpdf">Esporta PDF</button><button type="button" class="ghost" data-a="prisma">Report Prisma</button><button type="button" class="ghost" data-a="utopen">Foglio ore UT</button><button type="button" class="ghost" data-a="cmd">Copia testo</button><button type="button" class="ghost" data-a="ccsv">Copia CSV</button><button type="button" class="ghost" data-a="dcsv">Scarica CSV</button></div></div>
   <div class="tkbar rbar"><div class="tknav">${rp.per === 'custom' ? `<input type="date" id="rfrom" value="${rp.from}" aria-label="Dal"><span>–</span><input type="date" id="rto" value="${rp.to}" aria-label="Al">` : `<button type="button" class="ghost sm" data-a="rprev" aria-label="Precedente">‹</button><span class="tkdate">${svgi(I_CAL)}<span>${esc(lbl)}</span></span><button type="button" class="ghost sm" data-a="rnext" aria-label="Successivo">›</button>`}</div>
    <select id="rper" aria-label="Periodo" style="width:auto"><option value="week"${rp.per === 'week' ? ' selected' : ''}>Settimana</option><option value="month"${rp.per === 'month' ? ' selected' : ''}>Mese</option><option value="year"${rp.per === 'year' ? ' selected' : ''}>Anno</option><option value="custom"${rp.per === 'custom' ? ' selected' : ''}>Intervallo</option></select>
    ${rChips()}</div>
   <div class="rkpis"><div><span>Ore totali</span><b>${clock(d.T)}</b></div><div><span>Previste</span><b>${d.P ? fdur(d.P) : '–'}</b></div><div><span>Media giornaliera</span><b>${(ah / H).toFixed(2).replace('.', ',')} ore</b></div><div><span>Appunti · temi</span><b>${d.ns.length} · ${d.th.size}</b></div></div>
   <div class="rgrid"><div class="rcard"><div class="rch"><h2>Durata per ${Math.round((d.b - d.a) / 864e5) <= 31 ? 'giorno' : Math.round((d.b - d.a) / 864e5) <= 190 ? 'settimana' : 'mese'}</h2>${d.P ? '<span class="small mute">riquadro chiaro: previste</span>' : ''}</div>${rBars(d)}</div>
    <div class="rcard"><div class="rch"><h2>Distribuzione</h2><span class="edsp"></span><label class="rsel">per <select id="rslice">${DIMS.filter(
      x => x[0] !== 'giorno'
    )
      .map(([k, l]) => `<option value="${k}"${rpx.slice === k ? ' selected' : ''}>${l}</option>`)
      .join('')}</select></label></div>${rDonut(d)}</div></div>
   ${rTable(d)}
   <div class="rcard"><div class="rch"><h2>Sintesi degli appunti</h2></div>
   ${
     d.th.size
       ? `<div style="margin-bottom:8px">${[...d.th]
           .sort((a, b) => b[1].n - a[1].n)
           .map(
             ([k, v]) =>
               `<button type="button" class="tag" data-a="theme" data-k="${esc(k)}">${esc(v.l)} <span class="mute">&nbsp;${v.n}</span></button>`
           )
           .join('')}</div>`
       : ''
   }
   ${
     group(d.ns, 'progetto', () => 1)
       .map(
         o =>
           `<h3 style="margin:18px 0 4px">${pchip(o.g.k ? proj(o.g.k) : NOP)}</h3>${o.items
             .sort((x, y) => x.start - y.start)
             .map(
               e =>
                 `<div class="step"><div class="small"><b>${esc(fday(e.start))}</b>${(e.sessions || []).length ? ' · ' + fdur(edur(e)) : ''}</div><div><div style="font-weight:500;cursor:pointer" data-a="edit" data-id="${esc(e.id)}">${esc(e.title || 'Senza titolo')}</div><div class="note clip">${rnote(e.note, e)}</div></div></div>`
             )
             .join('')}`
       )
       .join('') || '<div class="empty">Nessun appunto nel periodo.</div>'
   }</div>`;
}
export function reportMd() {
  const d = reportData(),
    gs = group(d.es, rpx.by, x => x.ms);
  let s = `# Report ${fday(d.a, { day: 'numeric', month: 'long', year: 'numeric' })} – ${fday(d.b - 1, { day: 'numeric', month: 'long', year: 'numeric' })}\n\nOre ${fdur(d.T)}${d.P ? ` · previste ${fdur(d.P)}` : ''}${ctx !== 'completo' ? ` · contesto: ${ctx}` : ''}\n\n## Per ${((DIMS.find(x => x[0] === rpx.by) || [])[1] || '').toLowerCase()}\n`;
  gs.forEach(o => {
    s += `- ${o.g.label}: ${fdur(o.v)} (${((o.v / (d.T || 1)) * 100).toFixed(1).replace('.', ',')}%)\n`;
    if (rpx.sub && rpx.sub !== rpx.by) group(o.items, rpx.sub, x => x.ms).forEach(q => (s += `  - ${q.g.label}: ${fdur(q.v)}\n`));
  });
  if (d.th.size) s += `\n## Temi\n${[...d.th.values()].map(v => `${v.l} (${v.n})`).join(', ')}\n`;
  if (d.ns.length) {
    s += '\n## Appunti\n';
    group(d.ns, 'progetto', () => 1).forEach(o => {
      s += `\n### ${o.g.label}\n`;
      o.items.forEach(e => (s += `- ${fday(e.start)} — ${e.title || 'Senza titolo'}: ${e.note.replace(/\s+/g, ' ').trim()}\n`));
    });
  }
  return s;
}
export function reportCsv() {
  const d = reportData();
  const c = v => '"' + String(v).replace(/"/g, '""') + '"';
  return (
    'entry;data;inizio;fine;progetto;committente;ambito;attivita;tag;ore;appunti\n' +
    d.es
      .map(e =>
        [
          e.id,
          dkey(e.start),
          hm(e.start),
          e.end ? hm(e.end) : '',
          proj(e.project).name,
          proj(e.project).client || '',
          e.amb,
          e.title || '',
          (e.tags || []).join(' '),
          (e.ms / H).toFixed(2).replace('.', ','),
          (e.note || '').replace(/\s+/g, ' ')
        ]
          .map(c)
          .join(';')
      )
      .join('\n')
  );
}
