// Aika — vista Tracker: calendario settimanale o giornaliero come in Toggl Track, barra del tempo in corso, Recenti,
// elenco, «Chiudi la giornata» e trascinamento dei blocchi (mouse subito, dito o pennino dopo una pressione lunga).
// Ciò che vive ancora in main.js arriva da initTracker(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, hm, fday, fromKey, dkey, addDays, monday, fdur, H, pad, clock, at } from '../util.js';
import { $, docs, view, day, setv, proj, list, status, memo, dragEnd, rpop, rDraft, tkDraft } from './state.js';

let _D = {};
export function initTracker(deps) {
  _D = deps;
}

export let tk = (() => {
  let o = {};
  try {
    o = JSON.parse(localStorage.getItem('aika-tracker')) || {};
  } catch (e) {}
  return { mode: o.mode || (window.innerWidth < 760 ? 'day' : 'week'), tab: o.tab || 'cal', color: o.color || 'progetto' };
})();
export const saveTk = () => {
  try {
    localStorage.setItem('aika-tracker', JSON.stringify(tk));
  } catch (e) {}
};
const PXH = 60; // pixel per ora: un pixel al minuto
export const ftot = ms => {
  const m = Math.max(0, Math.floor(ms / 60000));
  return Math.floor(m / 60) + 'h ' + pad(m % 60) + 'min';
};
const tkDays = () => {
  const w = tk.mode === 'week',
    a = w ? monday(fromKey(day)) : fromKey(day);
  return [...Array(w ? 7 : 1)].map((_, i) => addDays(a, i));
};
export const tkKey = () => tk.mode + ':' + dkey(tkDays()[0]);
// titoli recenti per riprendere un'attività scrivendone l'inizio
export const recent = memo(() => {
  const { isPh, visible } = _D;
  const m = new Map();
  for (const e of list('entry')
    .filter(e => !isPh(e) && e.title && (e.sessions || []).length && visible(e))
    .sort((a, b) => b.at - a.at)) {
    if (!m.has(e.title)) m.set(e.title, e.project);
    if (m.size >= 200) break;
  }
  return m;
});

// orario di inizio del tempo in corso, modificabile mentre scorre (come in Toggl)
function rPop(r) {
  const v = rDraft || { h: hm(r.start), d: dkey(r.start) };
  return `<div class="tkpop" role="dialog" aria-label="Inizio del tempo in corso"><div class="grid2"><label>Inizio<input type="time" id="rstart" value="${esc(v.h)}"></label><label>Giorno<input type="date" id="rday" value="${esc(v.d)}" max="${dkey(Date.now())}"></label></div>
  <div class="row"><span class="small mute">Indietro di</span>${[5, 15, 30, 60].map(m => `<button type="button" class="ghost sm" data-a="rback" data-v="${m}">${m < 60 ? m + ' min' : '1 h'}</button>`).join('')}</div>
  <div class="row" style="justify-content:space-between"><span class="small mute">Fine: in corso.</span><button type="button" class="sm" data-a="rok">Applica</button></div></div>`;
}
// l'orario scritto resta una bozza finché non si conferma (Applica, Invio, clic fuori, uscita dal campo):
// niente salvataggi a metà mentre si digita e niente valori persi se la vista si ridisegna
export function rDraftTime() {
  if (!rDraft || !rDraft.h || !rDraft.d) return null;
  const t = new Date(rDraft.d + 'T' + rDraft.h).getTime();
  return isNaN(t) ? null : t;
}
export function rCommit() {
  const { running } = _D;
  const ns = rDraftTime(),
    r = running();
  setv('rDraft', null);
  if (ns == null || !r) return;
  if (Math.floor(ns / 60000) === Math.floor(r.start / 60000)) return;
  setRunStart(ns);
}
export function setRunStart(ns) {
  const { put, running } = _D;
  const r = running();
  if (!r) return;
  const e = docs[r.id];
  if (!e) return;
  const ss = e.sessions || [],
    i = ss.findIndex(s => !s[1]);
  if (i < 0) return;
  if (!(ns < Date.now())) return status('L’inizio deve essere prima di adesso.');
  const prev = ss[i - 1];
  if (prev && ns < prev[1]) return status(`L’inizio non può andare prima della fine della sessione precedente (${hm(prev[1])}).`);
  const old = ss[i][0];
  put({
    ...e,
    sessions: ss.map((x, j) => (j === i ? [ns, null] : x)),
    ...(i === 0 || Math.floor(e.at / 60000) === Math.floor(old / 60000) ? { at: ns } : {})
  });
  status('Inizio spostato alle ' + hm(ns) + (dkey(ns) !== dkey(Date.now()) ? ' di ' + fday(ns) : '') + '.');
}
function tkTop() {
  const { I_FOLD, I_NOTE, I_PLUS, aligning, inSlot, projPick, running, sph, svgi } = _D;
  if (aligning)
    return `<section class="tktop tkalign" aria-busy="true"><span class="spin"></span><span><b>Controllo il tempo in corso…</b><span class="small mute"> sugli altri dispositivi potrebbe essere cambiato</span></span></section>`;
  const r = running();
  if (!r) setv('rpop', false);
  const side = `<div class="tkside"><button type="button" class="iconb" data-a="new" title="Aggiungi tempo a posteriori" aria-label="Aggiungi tempo a posteriori">${svgi(I_PLUS)}</button><button type="button" class="iconb" data-a="newnote" title="Appunto senza orario" aria-label="Appunto senza orario">${svgi(I_NOTE)}</button><button type="button" class="iconb" data-a="phnew" title="Segnaposto: tempo non lavorativo, senza progetto (non conta nelle ore)" aria-label="Segnaposto non lavorativo">${svgi('<rect x="4" y="5" width="16" height="14" rx="2" stroke-dasharray="3 2.5"/><path d="M8 15l8-6"/>')}</button></div>`;
  if (r) {
    const p = proj(r.project),
      sl = sph(r) === 'lavoro' && inSlot(Date.now());
    return `<section class="tktop on"><button type="button" class="tkwhat" data-a="edit" data-id="${esc(r.id)}"><b>${esc(r.title || 'Senza titolo')}</b><span class="pj" style="--c:${esc(p.color)}">${esc(p.name)}${p.client ? `<i> • ${esc(p.client)}</i>` : ''}</span></button>
     <span class="tkpopw"><button type="button" class="tktime" id="elapsed" data-a="rpop" title="Cambia l’orario di inizio" aria-expanded="${rpop}">0:00:00</button>${rpop ? rPop(r) : ''}</span><button type="button" class="playb stop" data-a="stop" aria-label="Ferma il tempo" title="Ferma"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/></svg></button>${side}
     ${sl ? `<p class="tkwarn">Stai lavorando nella fascia protetta “${esc(sl.s.name)}”.</p>` : ''}</section>`;
  }
  return `<form class="tktop" data-f="start"><input name="t" class="tkin" list="tkrec" value="${esc(tkDraft.t)}" placeholder="Su cosa stai lavorando?" aria-label="Attività" autocomplete="off">
   <span class="tkproj" title="Progetto">${svgi(I_FOLD)}${projPick(tkDraft.p)}</span>
   <span class="tktime mute">0:00:00</span><button class="playb" aria-label="Avvia il tempo" title="Avvia"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6.5v11l9-5.5z" fill="currentColor"/></svg></button>${side}
   <datalist id="tkrec">${[...recent().keys()].map(t => `<option value="${esc(t)}">`).join('')}</datalist></form>`;
}

function tkBar(ds, tot, base) {
  const { CBY, I_CAL, closeOf, svgi } = _D;
  const a = ds[0],
    b = ds[ds.length - 1],
    td = dkey(Date.now()),
    cur = ds.some(t => dkey(t) === td),
    w = tk.mode === 'week',
    nar = window.innerWidth < 600;
  const lbl = w
    ? fday(a, { day: 'numeric', month: 'short' }) + ' – ' + fday(b, { day: 'numeric', month: 'short', year: nar ? undefined : 'numeric' })
    : fday(
        a,
        nar ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
      );
  const ck = w ? (cur ? td : '') : day,
    c = ck && closeOf(ck);
  const segb = (act, v, on, l, ic) =>
    `<button type="button" class="${on ? 'on' : ''}" data-a="${act}" data-v="${v}" aria-pressed="${on}" title="${l}">${ic ? svgi(ic) : ''}<span>${l}</span></button>`;
  return `<div class="tkbar"><div class="tknav ctl"><button type="button" class="ghost" data-a="tkprev" aria-label="${w ? 'Settimana' : 'Giorno'} precedente">‹</button><button type="button" class="tkdate" data-a="tkpick">${svgi(I_CAL)}<span>${esc(lbl)}</span></button><input type="date" id="dpick" class="vh" value="${day}" tabindex="-1" aria-label="Vai alla data"><button type="button" class="ghost" data-a="tknext" aria-label="${w ? 'Settimana' : 'Giorno'} successivo">›</button></div>${cur ? '' : '<button type="button" class="ghost ctlb" data-a="dtoday">Oggi</button>'}
   <div class="tktot"><span>${nar ? 'Totale' : w ? 'Totale settimana' : 'Totale giorno'}</span><b${base != null ? ` data-base="${base}" data-fmt="tot"` : ''}>${ftot(tot)}</b></div>
   <div class="tkctl">
    <div class="seg ctl" role="group" aria-label="Periodo">${segb('tkmodeset', 'day', !w, 'Giorno')}${segb('tkmodeset', 'week', w, 'Settimana')}</div>
    <div class="seg ctl" role="group" aria-label="Vista">${segb('tktab', 'cal', tk.tab === 'cal', 'Calendario', '<rect x="4" y="5.5" width="16" height="14" rx="1.5"/><path d="M4 9.5h16M9.5 9.5v10M14.5 9.5v10"/>')}${segb('tktab', 'list', tk.tab === 'list', 'Elenco', '<path d="M9 7h11M9 12h11M9 17h11M4.5 7h1M4.5 12h1M4.5 17h1"/>')}</div>
    <label class="tkcby ctl" title="Colora i blocchi per">${svgi('<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><circle cx="12" cy="16" r="3"/>')}<select id="tkcby" aria-label="Colora i blocchi per">${CBY.map(([v, l]) => `<option value="${v}"${tk.color === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    ${ck ? `<button type="button" class="ghost ctlb tkclose${c ? ' done' : ''}" data-a="closeday" data-d="${ck}" title="${c ? 'Giornata chiusa: rileggi o modifica' : 'Chiudi la giornata'}">${svgi(c ? '<path d="M5 12.5l4.5 4.5L19 7.5"/>' : '<path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5A6.5 6.5 0 0 1 12 3.5z"/>')}<span>${c ? 'Chiusa' : 'Chiudi la giornata'}</span></button>` : ''}
   </div></div>`;
}
// striscia dei progetti del periodo, larga quanto il tempo di ciascuno
function tkStrip(ss) {
  const { cgroup } = _D;
  const by = new Map();
  ss.forEach(x => {
    const g = cgroup(x),
      o = by.get(g.k) || { g, ms: 0 };
    o.ms += x.ms;
    by.set(g.k, o);
  });
  const tot = [...by.values()].reduce((s, v) => s + v.ms, 0);
  if (!tot) return '';
  return `<div class="tkstrip">${[...by.values()]
    .sort((p, q) => q.ms - p.ms)
    .map(
      ({ g, ms }) =>
        `<button type="button" style="flex:${Math.max(ms / tot, 0.04)} 1 0;--c:${esc(g.color)}" ${g.by === 'progetto' ? (g.k ? `data-a="dfproj" data-id="${esc(g.k)}"` : '') : g.k ? `data-a="tkcol" data-by="${g.by}" data-k="${esc(g.k)}"` : ''} title="${esc(g.label)}${g.sub ? ' • ' + esc(g.sub) : ''}: ${fdur(ms)}${g.by !== 'progetto' && g.k ? ' — tocca per cambiare colore' : ''}"><span>${esc(g.label)}${g.sub ? `<i> • ${esc(g.sub)}</i>` : ''} <i>${fdur(ms)}</i></span></button>`
    )
    .join('')}</div>`;
}

function tkGrid(ds) {
  const { authorChip, cgroup, closeOf, inSpan, isLoose, mySigla, notes, phs, plans, running, segs } = _D;
  const now = Date.now(),
    td = dkey(now),
    r = running();
  const head = ds
    .map(t => {
      const k = dkey(t),
        t1 = addDays(t, 1),
        ms = segs().reduce((s, x) => s + inSpan(x, t, t1, now), 0),
        d = new Date(t),
        runs = r && r.start >= t && r.start < t1;
      return `<button type="button" class="tkdh${k === td ? ' td' : ''}" data-a="tkday" data-d="${k}" title="${esc(fday(t, { weekday: 'long', day: 'numeric', month: 'long' }))}"><span class="n">${d.getDate()}</span><span class="w"><b>${esc(d.toLocaleDateString('it-IT', { weekday: 'short' }))}${closeOf(k) ? ' ✓' : ''}</b><small${runs ? ` data-base="${ms - inSpan(r, t, t1, now)}"` : ''}>${clock(ms)}</small></span></button>`;
    })
    .join('');
  const cols = ds.map(t => {
    const k = dkey(t),
      t1 = addDays(t, 1),
      y = v => ((v - t) / H) * PXH;
    const ss = [...segs(), ...phs()]
      .filter(x => x.start < t1 && (x.end || now) > t)
      .map(x => ({ ...x, a: Math.max(x.start, t), b: Math.min(x.end || now, t1) }));
    const ps = plans()
      .filter(p => p.date === k && !(p.e.sessions || []).length)
      .map(p => ({ ...p, a: p.at, b: Math.min(t1, p.at + p.hours * H), plan: 1 }));
    const bl = [...ps, ...ss].sort((p, q) => p.a - q.a || q.b - p.b);
    bl.forEach(x => (x.bv = Math.max(x.b, x.a + 60000)));
    // corsie: solo i blocchi che si sovrappongono si dividono la colonna
    let cl = [],
      end = 0;
    const lay = () => {
      const ends = [];
      cl.forEach(x => {
        let i = ends.findIndex(e => e <= x.a);
        if (i < 0) {
          i = ends.length;
          ends.push(0);
        }
        ends[i] = x.bv;
        x.lane = i;
      });
      cl.forEach(x => (x.L = ends.length));
      cl = [];
    };
    bl.forEach(x => {
      if (cl.length && x.a >= end) lay();
      cl.push(x);
      end = Math.max(end, x.bv);
    });
    lay();
    // altezza minima 22px, ma mai oltre l'inizio del blocco seguente nella stessa corsia: blocchi consecutivi si impilano senza sovrapporsi
    bl.forEach(x => {
      const nx = bl.filter(o => o !== x && o.lane === x.lane && o.L === x.L && o.a >= x.b).reduce((m, o) => Math.min(m, o.a), Infinity);
      x.hmax = nx < Infinity ? Math.max(6, y(nx) - y(x.a) - 1) : Infinity;
    });
    const blocks = bl
      .map(x => {
        if (x.ph) {
          const top = y(x.a),
            h = Math.max(Math.min(22, x.hmax), y(x.b) - top);
          return `<div class="tb ph${h < 16 ? ' xxs' : h < 40 ? ' xs' : h < 80 ? ' sm' : ''}" data-a="edit" data-id="${esc(x.id)}" data-i="${x.i}" style="top:${top}px;height:${h}px;left:calc(${x.lane} * 100% / ${x.L});width:calc(100% / ${x.L} - 3px)" title="${esc((x.title || 'Segnaposto') + ' · ' + hm(x.start) + '–' + hm(x.end) + ' · non conta nelle ore')}"><b>${esc(x.title || 'Segnaposto')}</b><span class="du">${clock(x.end - x.start)}</span><i class="rs" title="Trascina per cambiare la fine"></i></div>`;
        }
        const p = proj(x.project),
          gc = cgroup(x).color,
          top = y(x.a),
          h = Math.max(Math.min(22, x.hmax), y(x.b) - top),
          run = !x.plan && x.end === null,
          full = x.plan ? 0 : (x.end || now) - x.start;
        return `<div class="tb${x.plan ? ' plan' : ''}${run ? ' run' : ''}${h < 16 ? ' xxs' : h < 40 ? ' xs' : h < 80 ? ' sm' : ''}" data-a="edit" data-id="${esc(x.id)}" data-i="${x.plan ? '' : x.i}" style="top:${top}px;height:${h}px;left:calc(${x.lane} * 100% / ${x.L});width:calc(100% / ${x.L} - 3px);--c:${esc(gc)}" title="${esc((x.title || p.name) + ' · ' + (x.plan ? 'previste ' + fdur(x.hours * H) : hm(x.start) + '–' + (x.end ? hm(x.end) : 'in corso')))}">
       <b>${!x.plan && x.e.vault && x.e.author && x.e.author !== mySigla(x.e) ? authorChip(x.e) : ''}${esc(x.title || (x.plan ? 'Pianificato' : p.name))}</b><span class="pj">${esc(p.name)}${p.client ? `<i> • ${esc(p.client)}</i>` : ''}</span>
       <span class="du"${run ? ' data-clock="1"' : ''}>${x.plan ? 'previste ' + fdur(x.hours * H) : clock(full)}</span>${!x.plan && x.e.note ? '<em class="nn" title="Ha appunti"></em>' : ''}${!x.plan && !run ? '<i class="rs" title="Trascina per cambiare la fine"></i>' : ''}</div>`;
      })
      .join('');
    const nts = notes()
      .filter(e => isLoose(e) && dkey(e.at) === k)
      .map(e => {
        const tt = e.title || (e.note || '').split('\n')[0].slice(0, 60) || 'Appunto';
        return `<button type="button" class="tn" data-a="edit" data-id="${esc(e.id)}" style="top:${y(e.at) - 9}px;--c:${esc(cgroup(e).color)}" title="Appunto delle ${hm(e.at)}: ${esc(tt)}"><i></i><span>${esc(tt)}</span></button>`;
      })
      .join('');
    return `<div class="tkcol${k === td ? ' td' : ''}" data-d="${k}" data-t0="${t}">${blocks}${nts}${k === td ? `<div class="tknow" style="top:${y(now)}px"></div>` : ''}</div>`;
  });
  const hours = [...Array(24)].map((_, h) => `<span style="top:${h * PXH}px">${h ? pad(h) + ':00' : ''}</span>`).join('');
  return `<div class="tkscroll" id="tkscroll"><div class="tkgrid" style="--n:${ds.length}"><div class="tkhead"><div class="tkcorner"></div>${head}</div>
   <div class="tkbody" style="height:${24 * PXH}px;--px:${PXH}px"><div class="tkrail">${hours}</div>${cols.join('')}</div></div></div>`;
}

function tkRow(e, k) {
  const { ambChip, authorChip, pchip, rnote, spanTxt, tagChips } = _D;
  const p = proj(e.project),
    run = (e.sessions || []).some(s => !s[1]),
    d = (e.sessions || []).filter(([a]) => dkey(a) === k).reduce((s, [a, b]) => s + ((b || Date.now()) - a), 0);
  return `<div class="entry" data-a="edit" data-id="${esc(e.id)}" tabindex="0">
   <div class="t">${(e.sessions || []).length || e.planned ? spanTxt(e, k).split(', ').join('<br>') : `<span class="ndot" style="--c:${esc(proj(e.project).color)}" title="Appunto senza orario"></span>${hm(e.at)}`}</div>
   <div><div class="ti">${authorChip(e)}${esc(e.title || 'Senza titolo')}${e.planned ? ` <span class="small mute">· previste ${fdur(e.planned * H)}</span>` : ''}</div>${pchip(p)}${p.client ? `<span class="small mute"> • ${esc(p.client)}</span>` : ''}${ambChip(e)}${tagChips(e)}${e.note ? `<div class="note clip">${rnote(e.note, e)}</div>` : ''}</div>
   <div class="d"><span${run ? ' data-run="1"' : ''}>${(e.sessions || []).length ? clock(d) : ''}</span>${run ? '' : `<button type="button" class="ghost res" data-a="resume" data-id="${esc(e.id)}" aria-label="Riprendi il tempo" title="Riprendi">▶</button>`}</div></div>`;
}
function tkList(ds) {
  const { closeOf, inSpan, isClose, notes, rnote, segs } = _D;
  const now = Date.now(),
    first = e => {
      const s = e.sessions || [];
      return s.length ? s[0][0] : e.at;
    };
  const out = ds
    .slice()
    .reverse()
    .map(t => {
      const k = dkey(t),
        t1 = addDays(t, 1);
      const es = notes()
        .filter(e => !isClose(e) && ((e.sessions || []).some(([a]) => dkey(a) === k) || (!(e.sessions || []).length && dkey(e.at) === k)))
        .sort((a, b) => first(b) - first(a));
      if (!es.length) return '';
      const ms = segs().reduce((s, x) => s + inSpan(x, t, t1, now), 0),
        c = closeOf(k);
      return `<section class="tkday"><h3><span>${esc(fday(t, { weekday: 'long', day: 'numeric', month: 'long' }))}</span><span>${clock(ms)}</span></h3>${es.map(e => tkRow(e, k)).join('')}${c ? `<div class="entry" data-a="closeday" data-d="${k}" tabindex="0"><div class="t">${hm(c.at)}</div><div><div class="ti">Chiusura della giornata</div><div class="note clip">${rnote(c.note)}</div></div><div></div></div>` : ''}</section>`;
    })
    .join('');
  return out || '<div class="empty">Nessuna entry in questo periodo.</div>';
}

export function vTracker() {
  const { inSpan, running, segs } = _D;
  const ds = tkDays(),
    now = Date.now(),
    a = ds[0],
    b = addDays(ds[ds.length - 1], 1),
    r = running();
  const ss = segs()
      .filter(x => x.start < b && (x.end || now) > a)
      .map(x => ({ ...x, ms: inSpan(x, a, b, now) })),
    tot = ss.reduce((s, x) => s + x.ms, 0);
  const base = r && r.start >= a && r.start < b ? tot - inSpan(r, a, b, now) : null;
  return `<div class="tkstick">${tkTop()}${tkBar(ds, tot, base)}${tk.tab === 'list' ? '' : tkStrip(ss)}</div>${tk.tab === 'list' ? tkStrip(ss) : ''}${tk.tab === 'list' ? tkList(ds) : tkGrid(ds)}`;
}

export function closeDay(k, pre) {
  const { closeOf, del, mdBar, modal, nbForget, newId, put } = _D;
  const c = closeOf(k);
  modal(
    `<h2>Chiudi la giornata</h2><p class="small mute" style="margin:0">${esc(fday(fromKey(k), { weekday: 'long', day: 'numeric', month: 'long' }))}</p>${mdBar()}<textarea name="c" id="nt" data-id="${esc(c ? c.id : 'chiusura-' + k)}" style="min-height:160px" placeholder="Cosa lascio in sospeso, cosa riprendo domani, cosa è andato bene. Anche qui puoi usare [[temi]] e #tag.">${esc(pre != null ? pre : c && c.note)}</textarea>
   <div class="row"><button>${c ? 'Aggiorna' : 'Chiudi la giornata'}</button><button type="button" class="ghost" data-a="close">Annulla</button>${c ? `<span class="small mute">Chiusa alle ${hm(c.at)}</span>` : ''}</div>`,
    f => {
      const txt = (f.c || '').trim(),
        now = Date.now();
      nbForget('chiusura-' + k);
      if (c) {
        if (txt) put({ ...c, note: txt });
        else del(c.id);
      } else if (txt) {
        const t = k === dkey(now) ? now : at(fromKey(k), '20:00');
        put({
          id: newId(t),
          kind: 'entry',
          at: t,
          sessions: [],
          title: 'Chiusura della giornata',
          project: '',
          tags: [],
          note: txt,
          tipo: 'chiusura'
        });
      }
    }
  );
}

// posizione iniziale del calendario: dalla prima attività del periodo, o da poco prima di adesso
// calendario del tracker alto quanto lo spazio sotto la barra fissa, così le intestazioni dei giorni restano visibili
export function fitTk() {
  const st = document.querySelector('.tkstick'),
    sc = $('#tkscroll');
  if (!st || !sc) return;
  if (getComputedStyle(st).position !== 'sticky') {
    sc.style.maxHeight = '';
    return;
  }
  const top = sc.getBoundingClientRect().top + scrollY - st.getBoundingClientRect().top - scrollY;
  sc.style.maxHeight = Math.max(320, innerHeight - top - 16) + 'px';
}
addEventListener('resize', () => fitTk());
export function tkScrollTo(sc) {
  const { segs } = _D;
  const ds = tkDays(),
    now = Date.now(),
    a = ds[0],
    b = addDays(ds[ds.length - 1], 1);
  let h = 24;
  segs().forEach(x => {
    if (x.start < b && (x.end || now) > a) {
      const d0 = fromKey(dkey(Math.max(x.start, a)));
      h = Math.min(h, (Math.max(x.start, a) - d0) / H);
    }
  });
  if (h === 24) h = 8;
  const tdc = ds.findIndex(t => dkey(t) === dkey(now));
  if (tdc >= 0) {
    const hn = (now - fromKey(dkey(now))) / H;
    if (hn - h > (sc.clientHeight - 60) / PXH) h = hn - 4;
  }
  sc.scrollTop = Math.max(0, (Math.floor(h) - 0.4) * PXH);
  const c = sc.querySelector('.tkcol.td');
  if (c && sc.scrollWidth > sc.clientWidth) sc.scrollLeft = Math.max(0, c.offsetLeft - 56);
}

/* trascinare nel calendario: spostare un blocco (anche su un altro giorno), allungarlo o accorciarlo, disegnarne uno nuovo.
   Col mouse si trascina subito; col dito o col pennino si tiene premuto un attimo. */
let drag = null;
const SNAP = 5 * 60000,
  snap = (t, s) => Math.round(t / (s || SNAP)) * (s || SNAP);
const colT = (col, y) => +col.dataset.t0 + ((y - col.getBoundingClientRect().top) / PXH) * H;
document.addEventListener('pointerdown', ev => {
  const { HOLD, buzz } = _D;
  if (view !== 'tracker' || tk.tab !== 'cal' || ev.button > 0 || drag) return;
  const col = ev.target.closest('.tkcol');
  if (!col || ev.target.closest('.tn')) return;
  const blk = ev.target.closest('.tb');
  if (blk) {
    if (blk.classList.contains('plan') || blk.dataset.i === '') return;
    const e = docs[blk.dataset.id],
      i = +blk.dataset.i,
      s = e && (e.sessions || [])[i];
    if (!s) return;
    const kind = ev.target.closest('.rs') ? 'resize' : 'move';
    if (kind === 'resize' && !s[1]) return;
    drag = {
      kind,
      id: e.id,
      i,
      s0: s[0],
      s1: s[1],
      x0: ev.clientX,
      y0: ev.clientY,
      el: blk,
      col,
      top0: parseFloat(blk.style.top),
      h0: parseFloat(blk.style.height),
      touch: ev.pointerType !== 'mouse',
      live: false
    };
    if (!drag.touch) {
      if (kind === 'resize') {
        drag.live = true;
        blk.classList.add('drag');
        ev.preventDefault();
      }
    } else
      drag.timer = setTimeout(() => {
        if (drag && !drag.live) {
          drag.live = true;
          blk.classList.add('drag');
          buzz(25);
        }
      }, HOLD);
    return;
  }
  drag = {
    kind: 'new',
    col,
    x0: ev.clientX,
    y0: ev.clientY,
    a: snap(colT(col, ev.clientY), 15 * 60000),
    touch: ev.pointerType !== 'mouse',
    live: false
  };
});
document.addEventListener('pointermove', ev => {
  const { DEAD } = _D;
  const d = drag;
  if (!d) return;
  const dx = ev.clientX - d.x0,
    dy = ev.clientY - d.y0;
  if (!d.live) {
    if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
    if (d.touch) {
      clearTimeout(d.timer);
      drag = null;
      return;
    }
    d.live = true;
    if (d.el) d.el.classList.add('drag');
  }
  ev.preventDefault();
  // col dito, dopo la pressione lunga, serve uno spostamento deciso prima di cambiare qualcosa (un tremolio non sposta)
  if (d.touch && !d.moved) {
    if (Math.abs(dx) < DEAD && Math.abs(dy) < DEAD) return;
    d.moved = true;
  }
  const dt = (dy / PXH) * H;
  if (d.kind === 'move') {
    const cols = [...document.querySelectorAll('.tkcol')],
      c0 = cols.indexOf(d.col);
    let ci = cols.findIndex(c => {
      const r = c.getBoundingClientRect();
      return ev.clientX >= r.left && ev.clientX < r.right;
    });
    if (ci < 0) ci = c0 + (d.dd || 0);
    d.dd = ci - c0;
    const sh = snap(dt);
    d.na = addDays(d.s0, d.dd) + sh;
    d.nb = d.s1 ? addDays(d.s1, d.dd) + sh : null;
    if (d.el.parentNode !== cols[ci]) cols[ci].appendChild(d.el);
    d.el.style.top = d.top0 + (sh / H) * PXH + 'px';
    d.el.querySelector('.du').textContent = hm(d.na) + ' – ' + (d.nb ? hm(d.nb) : '…');
  } else if (d.kind === 'resize') {
    d.nb = Math.max(d.s0 + SNAP, snap(d.s1 + dt));
    d.el.style.height = Math.max(22, d.h0 + ((d.nb - d.s1) / H) * PXH) + 'px';
    d.el.querySelector('.du').textContent = hm(d.s0) + ' – ' + hm(d.nb) + ' · ' + clock(d.nb - d.s0);
  } else {
    const t = snap(colT(d.col, ev.clientY), 15 * 60000);
    d.lo = Math.min(d.a, t);
    d.hi = Math.max(d.a, t);
    if (d.hi - d.lo < 15 * 60000) d.hi = d.lo + 15 * 60000;
    if (!d.g) {
      d.g = document.createElement('div');
      d.g.className = 'tb ghost';
      d.col.appendChild(d.g);
    }
    const t0 = +d.col.dataset.t0;
    Object.assign(d.g.style, {
      top: ((d.lo - t0) / H) * PXH + 'px',
      height: ((d.hi - d.lo) / H) * PXH + 'px',
      left: 0,
      width: 'calc(100% - 3px)'
    });
    d.g.innerHTML = `<span class="du">${hm(d.lo)} – ${hm(d.hi)}</span>`;
  }
});
// il blocco dello scorrimento durante un trascinamento si attiva solo quando il dito è su un calendario: un ascoltatore
// touchmove non passivo sempre attivo costringe Chrome a gestire ogni scorrimento sul thread principale (scatti sul telefono)
const tmBlock = ev => {
  const { pdrag } = _D;
  if ((drag && drag.live) || (typeof pdrag !== 'undefined' && pdrag && pdrag.live)) ev.preventDefault();
};
let tmOn = false;
const tmGuard = on => {
  if (on === tmOn) return;
  tmOn = on;
  if (on) document.addEventListener('touchmove', tmBlock, { passive: false });
  else document.removeEventListener('touchmove', tmBlock, { passive: false });
};
document.addEventListener(
  'pointerdown',
  ev => {
    if (ev.pointerType === 'touch' && ev.target.closest && ev.target.closest('.tkcol .tb,.pbody .pbar')) tmGuard(true);
  },
  true
);
['pointerup', 'pointercancel'].forEach(t =>
  document.addEventListener(
    t,
    () => {
      if (tmOn)
        setTimeout(() => {
          if (!drag && !(typeof _D.pdrag !== 'undefined' && _D.pdrag)) tmGuard(false);
        }, 0);
    },
    true
  )
);
document.addEventListener('contextmenu', ev => {
  const { pdrag } = _D;
  if ((drag && drag.live) || (typeof pdrag !== 'undefined' && pdrag && pdrag.live)) ev.preventDefault();
});
document.addEventListener('pointerup', () => {
  const { editEntry, put, render, undoToast } = _D;
  const d = drag;
  if (!d) return;
  drag = null;
  clearTimeout(d.timer);
  if (!d.live) {
    if (d.kind === 'new') {
      setv('dragEnd', Date.now());
      editEntry(null, true, { start: d.a, end: d.a + 30 * 60000 });
    }
    return;
  }
  setv('dragEnd', Date.now());
  if (d.kind === 'new') {
    d.g && d.g.remove();
    editEntry(null, true, { start: d.lo, end: d.hi });
    return;
  }
  const e = docs[d.id];
  if (!e || (d.touch && !d.moved)) {
    render();
    return;
  }
  const na = d.kind === 'move' ? d.na : d.s0,
    nb = d.kind === 'move' ? d.nb : d.nb;
  if (na == null || (na === d.s0 && nb === d.s1)) {
    render();
    return;
  }
  const ss = e.sessions.map((s, j) => (j === d.i ? [na, s[1] ? nb : null] : s));
  put({
    ...e,
    sessions: ss,
    ...(d.i === 0 || Math.floor(e.at / 60000) === Math.floor(d.s0 / 60000) ? { at: Math.min(...ss.map(x => x[0])) } : {})
  });
  undoToast(
    `${d.kind === 'resize' ? 'Nuova fine' : 'Spostato'}: ${hm(na)}–${nb ? hm(nb) : 'in corso'}${dkey(na) !== dkey(d.s0) ? ' di ' + fday(na) : ''}`,
    e
  );
});
document.addEventListener('pointercancel', () => {
  const { render } = _D;
  if (!drag) return;
  const d = drag;
  drag = null;
  clearTimeout(d.timer);
  if (d.live) {
    d.g && d.g.remove();
    render();
  }
});
// dopo un trascinamento il clic non apre la entry
document.addEventListener(
  'click',
  ev => {
    if (Date.now() - dragEnd < 350 && ev.target.closest('.tkcol')) {
      ev.stopPropagation();
      ev.preventDefault();
    }
  },
  true
);
