// Aika — vista Planner: timeline per progetti con quattro livelli di zoom (come Toggl Plan), trascinamento delle barre.
// Ciò che vive ancora in main.js arriva da initPlanner(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, fday, fromKey, dkey, addDays, monday, fdur, H, dayIdx } from '../util.js';
import { docs, view, day, setv, proj, list, dragEnd } from './state.js';

let _D = {};
export function initPlanner(deps) {
  _D = deps;
}

/* ---------- PLANNER: timeline per progetti con quattro livelli di zoom, come Toggl Plan ---------- */
const ZOOMS = [
  ['week', 'Settimana', 110],
  ['month', 'Mese', 44],
  ['q', '3 mesi', 15],
  ['year', 'Anno', 4]
];
export let pz = (() => {
  let o = {};
  try {
    o = JSON.parse(localStorage.getItem('aika-planner')) || {};
  } catch (e) {}
  return { zoom: ZOOMS.some(z => z[0] === o.zoom) ? o.zoom : 'week' };
})();
export const savePz = () => {
  try {
    localStorage.setItem('aika-planner', JSON.stringify(pz));
  } catch (e) {}
};
// giorni dell'intervallo visibile: settimana, ~mese, 13 settimane o anno, sempre da lunedì
export function pRange() {
  const d = new Date(fromKey(day));
  let a, n;
  if (pz.zoom === 'week') {
    a = monday(fromKey(day));
    n = 7;
  } else if (pz.zoom === 'month') {
    const m1 = new Date(d.getFullYear(), d.getMonth(), 1).getTime(),
      m2 = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
    a = monday(m1);
    n = Math.round((monday(m2 - 1) + 7 * 864e5 - a) / 864e5);
  } else if (pz.zoom === 'q') {
    a = monday(new Date(d.getFullYear(), d.getMonth(), 1).getTime());
    n = 91;
  } else {
    a = monday(new Date(d.getFullYear(), 0, 1).getTime());
    n = Math.round((monday(new Date(d.getFullYear(), 11, 31).getTime()) + 7 * 864e5 - a) / 864e5);
  }
  const ds = [];
  for (let i = 0, t = a; i < n; i++, t = addDays(t, 1)) ds.push(t);
  return ds;
}
export const pShift = s => _D.shiftPer(pz.zoom, s);
export const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

export function vPlanner() {
  const { I_CAL, edur, inSpan, plans, projects, segs, svgi, visible } = _D;
  const ds = pRange(),
    D = ds.length,
    a = ds[0],
    b = addDays(ds[D - 1], 1),
    now = Date.now(),
    td = dkey(now),
    zw = ZOOMS.find(z => z[0] === pz.zoom)[2];
  const k0 = dkey(a),
    k1 = dkey(ds[D - 1]);
  // pianificazioni che toccano l'intervallo (una barra per entry, anche se dura più giorni)
  const pe = list('entry')
    .filter(e => e.planned > 0 && visible(e))
    .map(e => {
      const s = dkey(e.at),
        u = e.until && e.until >= s ? e.until : s;
      return { e, s, u };
    })
    .filter(x => x.u >= k0 && x.s <= k1);
  const act = new Map();
  segs().forEach(x => {
    if (x.start < b && (x.end || now) > a) act.set(x.project, (act.get(x.project) || 0) + inSpan(x, a, b, now));
  });
  const pl = new Map();
  plans().forEach(p => {
    if (p.date >= k0 && p.date <= k1) pl.set(p.project, (pl.get(p.project) || 0) + p.hours);
  });
  const pids = [...new Set([...pe.map(x => x.e.project), ...(pz.zoom === 'week' || pz.zoom === 'month' ? [...act.keys()] : [])])];
  pids.sort(
    (p, q) => (pl.get(q) || 0) - (pl.get(p) || 0) || (act.get(q) || 0) - (act.get(p) || 0) || proj(p).name.localeCompare(proj(q).name)
  );
  const P = [...pl.values()].reduce((s, v) => s + v, 0),
    A = [...act.values()].reduce((s, v) => s + v, 0) / H;
  const pct = i => (i / D) * 100 + '%';
  // intestazione: mesi sopra, giorni o settimane sotto
  let months = '',
    cells = '';
  for (let i = 0; i < D; i++) {
    const d = new Date(ds[i]);
    if (i === 0 || d.getDate() === 1) {
      let j = i + 1;
      while (j < D && new Date(ds[j]).getDate() !== 1) j++;
      months += `<span style="left:${pct(i)};width:${pct(j - i)}">${(j - i) * zw < 60 ? '' : MESI[d.getMonth()]}${(j - i) * zw < 60 ? '' : pz.zoom === 'year' || i === 0 || d.getMonth() === 0 ? ' ' + d.getFullYear() : ''}</span>`;
    }
    if (pz.zoom === 'week' || pz.zoom === 'month')
      cells += `<span class="${dkey(ds[i]) === td ? 'td' : ''}${d.getDay() % 6 === 0 ? ' we' : ''}" style="left:${pct(i)};width:${pct(1)}">${pz.zoom === 'week' ? `<b>${d.getDate()}</b> ${esc(d.toLocaleDateString('it-IT', { weekday: 'short' }))}` : d.getDate()}</span>`;
    else if (d.getDay() === 1 && (pz.zoom === 'q' || d.getDate() <= 7))
      cells += `<span style="left:${pct(i)};width:${pct(pz.zoom === 'q' ? 7 : Math.min(D - i, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate() + 1))}">${pz.zoom === 'q' ? d.getDate() + ' ' + MESI[d.getMonth()] : ''}</span>`;
  }
  // sfondo: fine settimana, separatori, oggi
  let bg = '';
  for (let i = 0; i < D; i++) {
    const d = new Date(ds[i]);
    if (d.getDay() === 6 && pz.zoom !== 'year') bg += `<i class="we" style="left:${pct(i)};width:${pct(Math.min(2, D - i))}"></i>`;
    if (i && (pz.zoom === 'week' || pz.zoom === 'month' ? true : pz.zoom === 'q' ? d.getDay() === 1 : d.getDate() === 1))
      bg += `<i class="${pz.zoom === 'year' || d.getDate() === 1 ? 'mo' : 'ln'}" style="left:${pct(i)}"></i>`;
  }
  const ti = dayIdx(ds, td);
  if (ti >= 0 && ti < D) bg += `<i class="now" style="left:calc(${pct(ti)} + ${100 / D / 2}%)"></i>`;
  const LH = pz.zoom === 'week' ? 50 : pz.zoom === 'month' ? 44 : 30;
  const rows = pids
    .map(pid => {
      const p = proj(pid),
        bars = pe.filter(x => x.e.project === pid).sort((x, y) => x.s.localeCompare(y.s) || y.u.localeCompare(x.u));
      const ends = [];
      bars.forEach(x => {
        const i0 = Math.max(0, dayIdx(ds, x.s)),
          i1 = Math.min(D - 1, dayIdx(ds, x.u));
        x.i0 = i0;
        x.i1 = i1;
        let l = ends.findIndex(v => v < i0);
        if (l < 0) {
          l = ends.length;
          ends.push(0);
        }
        ends[l] = i1;
        x.l = l;
      });
      const nl = Math.max(1, ends.length);
      const bh = bars
        .map(x => {
          const e = x.e,
            done = edur(e) / H,
            pr = Math.min(1, done / e.planned),
            cutL = dayIdx(ds, x.s) < 0,
            cutR = dayIdx(ds, x.u) >= D,
            run = (e.sessions || []).some(s => !s[1]);
          const lbl = `${esc(e.title || p.name)}`,
            hrs = `${fdur(e.planned * H)}${done > 0 ? ` · fatte ${fdur(done * H)}` : ''}`;
          return `<div class="pbar${cutL ? ' cl' : ''}${cutR ? ' cr' : ''}${run ? ' run' : ''}" data-a="edit" data-id="${esc(e.id)}" style="left:${pct(x.i0)};width:calc(${pct(x.i1 - x.i0 + 1)} - 4px);top:${6 + x.l * LH}px;height:${LH - 8}px;--c:${esc(p.color)};--pr:${pr * 100}%" title="${esc((e.title || p.name) + ' · ' + fday(fromKey(x.s), { day: 'numeric', month: 'short' }) + (x.u !== x.s ? ' – ' + fday(fromKey(x.u), { day: 'numeric', month: 'short' }) : '') + ' · previste ' + fdur(e.planned * H) + (done > 0 ? ' · fatte ' + fdur(done * H) : ''))}">
        <span class="pt">${lbl}</span>${LH >= 38 ? `<span class="ph">${hrs}</span>` : ''}${pz.zoom !== 'year' ? '<i class="prs" title="Trascina per cambiare l’ultimo giorno"></i>' : ''}</div>`;
        })
        .join('');
      const ah = (act.get(pid) || 0) / H,
        ph = pl.get(pid) || 0;
      return `<div class="plr"><div class="plab" style="--c:${esc(p.color)}"><b>${esc(p.name)}</b>${p.client ? `<span>${esc(p.client)}</span>` : ''}<small>${ph ? 'previste ' + fdur(ph * H) : ''}${ph && ah ? ' · ' : ''}${ah ? 'fatte ' + fdur(ah * H) : ''}</small></div>
     <div class="ptrack" data-p="${esc(pid)}" style="height:${nl * LH + 6}px">${bh}</div></div>`;
    })
    .join('');
  const lbl =
    pz.zoom === 'week'
      ? fday(a, { day: 'numeric', month: 'short' }) + ' – ' + fday(ds[D - 1], { day: 'numeric', month: 'short', year: 'numeric' })
      : pz.zoom === 'month'
        ? new Date(fromKey(day)).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
        : pz.zoom === 'q'
          ? MESI[new Date(a + 7 * 864e5).getMonth()] + ' – ' + fday(ds[D - 1], { month: 'short', year: 'numeric' })
          : String(new Date(fromKey(day)).getFullYear());
  const cur = a <= now && now < b;
  return `<div class="tkbar pbarr"><div class="tknav"><button type="button" class="ghost sm" data-a="pprev" aria-label="Indietro">‹</button><button type="button" class="tkdate" data-a="ppick">${svgi(I_CAL)}<span>${esc(lbl)}</span></button><input type="date" id="ppick" class="vh" value="${day}" tabindex="-1" aria-label="Vai alla data"><button type="button" class="ghost sm" data-a="pnext" aria-label="Avanti">›</button>${cur ? '' : '<button type="button" class="ghost sm" data-a="pnow">Oggi</button>'}</div>
   <div class="tktot"><span>Previste</span><b>${fdur(P * H)}</b><span>Fatte</span><b>${fdur(A * H)}</b></div>
   <div class="tkright">${pz.zoom === 'week' ? '<button type="button" class="ghost" data-a="wcopy"><span class="lg">Copia la settimana precedente</span><span class="sh">Copia sett. prec.</span></button>' : ''}<button type="button" data-a="padd" data-d="${cur ? td : dkey(a)}">+ Pianifica</button></div></div>
   <div class="pscroll" id="pscroll"><div class="pgrid" style="--D:${D};--dw:${zw}px">
    <div class="plr phead"><div class="plab pcorner"><span class="small mute">Progetto</span></div><div class="ptrack phd"><div class="pmo">${months}</div><div class="pdy">${cells}</div></div></div>
    <div class="pbody"><div class="pbg">${bg}</div>${rows || `<div class="plr"><div class="plab"></div><div class="ptrack pempty">Nessuna pianificazione in questo periodo. Trascina su una riga o usa “+ Pianifica”.</div></div>`}
     <div class="plr padd"><div class="plab"><select id="paddp" aria-label="Aggiungi una riga di progetto"><option value="">+ Riga di progetto…</option>${projects()
       .filter(p => !p.archived && !pids.includes(p.id))
       .map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`)
       .join('')}</select></div><div class="ptrack" data-p="" style="height:${LH + 6}px"></div></div>
    </div></div></div>
   <div class="pzoom seg" role="group" aria-label="Zoom">${ZOOMS.map(([z, l]) => `<button type="button" class="${pz.zoom === z ? 'on' : ''}" data-a="pzoom" data-v="${z}">${l}</button>`).join('')}</div>
   <p class="small mute">Ogni barra è una entry con ore previste: trascinala per spostarla, tira il bordo destro per allungarla, trascina su una riga vuota per pianificare quei giorni. La parte più scura è il tempo già registrato.</p>`;
}
export function pScrollTo(sc) {
  const ds = pRange(),
    i = dayIdx(ds, dkey(Date.now()));
  const g = sc.querySelector('.ptrack.phd');
  if (!g) return;
  if (i >= 0 && i < ds.length && sc.scrollWidth > sc.clientWidth)
    sc.scrollLeft = Math.max(0, g.offsetLeft + (g.offsetWidth * i) / ds.length - sc.clientWidth / 3);
}

/* trascinare nel planner: spostare una barra di giorni, allungarla, disegnarne una nuova su una riga */
export let pdrag = null;
const pDayAt = (track, x) => {
  const r = track.getBoundingClientRect(),
    ds = pRange();
  return Math.max(0, Math.min(ds.length - 1, Math.floor(((x - r.left) / r.width) * ds.length)));
};
document.addEventListener('pointerdown', ev => {
  const { HOLD, buzz } = _D;
  if (view !== 'planner' || ev.button > 0 || pdrag) return;
  const track = ev.target.closest('.pbody .ptrack');
  if (!track) return;
  const bar = ev.target.closest('.pbar'),
    ds = pRange();
  if (bar) {
    const e = docs[bar.dataset.id];
    if (!e) return;
    const kind = ev.target.closest('.prs') ? 'resize' : 'move';
    pdrag = {
      kind,
      e,
      bar,
      track,
      x0: ev.clientX,
      y0: ev.clientY,
      d0: pDayAt(track, ev.clientX),
      l0: bar.style.left,
      w0: bar.style.width,
      touch: ev.pointerType !== 'mouse',
      live: kind === 'resize'
    };
    if (pdrag.touch) {
      pdrag.live = false;
      pdrag.timer = setTimeout(() => {
        if (pdrag && !pdrag.live) {
          pdrag.live = true;
          bar.classList.add('drag');
          buzz(25);
        }
      }, HOLD);
    } else if (kind === 'resize') {
      bar.classList.add('drag');
      ev.preventDefault();
    }
    return;
  }
  pdrag = {
    kind: 'new',
    track,
    pid: track.dataset.p,
    x0: ev.clientX,
    y0: ev.clientY,
    d0: pDayAt(track, ev.clientX),
    touch: ev.pointerType !== 'mouse',
    live: false
  };
});
document.addEventListener('pointermove', ev => {
  const { DEAD } = _D;
  const d = pdrag;
  if (!d) return;
  if (!d.live) {
    if (Math.abs(ev.clientX - d.x0) < 5 && Math.abs(ev.clientY - d.y0) < 5) return;
    if (d.touch) {
      clearTimeout(d.timer);
      pdrag = null;
      return;
    }
    d.live = true;
    d.bar && d.bar.classList.add('drag');
  }
  ev.preventDefault();
  if (d.touch && !d.moved) {
    if (Math.abs(ev.clientX - d.x0) < DEAD && Math.abs(ev.clientY - d.y0) < DEAD) return;
    d.moved = true;
  }
  const ds = pRange(),
    D = ds.length,
    di = pDayAt(d.track, ev.clientX);
  d.dd = di - d.d0;
  if (d.kind === 'move') {
    d.bar.style.left = `calc(${d.l0} + ${(d.dd * 100) / D}%)`;
    d.bar.querySelector('.pt').textContent =
      (d.e.title || proj(d.e.project).name) + ' → ' + fday(addDays(fromKey(dkey(d.e.at)), d.dd), { day: 'numeric', month: 'short' });
  } else if (d.kind === 'resize') {
    const s = dkey(d.e.at),
      u = d.e.until && d.e.until >= s ? d.e.until : s,
      nu = dkey(addDays(fromKey(u), d.dd));
    d.nu = nu < s ? s : nu;
    const i0 = Math.max(0, dayIdx(ds, s)),
      i1 = Math.min(D - 1, dayIdx(ds, d.nu));
    d.bar.style.width = `calc(${((i1 - i0 + 1) * 100) / D}% - 4px)`;
    d.bar.querySelector('.pt').textContent =
      (d.e.title || proj(d.e.project).name) + ' → ' + fday(fromKey(d.nu), { day: 'numeric', month: 'short' });
  } else {
    const lo = Math.min(d.d0, di),
      hi = Math.max(d.d0, di);
    d.lo = lo;
    d.hi = hi;
    if (!d.g) {
      d.g = document.createElement('div');
      d.g.className = 'pbar ghost';
      d.track.appendChild(d.g);
    }
    Object.assign(d.g.style, {
      left: (lo * 100) / D + '%',
      width: `calc(${((hi - lo + 1) * 100) / D}% - 4px)`,
      top: '6px',
      height: 'calc(100% - 12px)'
    });
    d.g.textContent =
      fday(ds[lo], { day: 'numeric', month: 'short' }) + (hi > lo ? ' – ' + fday(ds[hi], { day: 'numeric', month: 'short' }) : '');
  }
});
document.addEventListener('pointerup', () => {
  const { editPlan, put, render, undoToast } = _D;
  const d = pdrag;
  if (!d) return;
  pdrag = null;
  clearTimeout(d.timer);
  const ds = pRange();
  if (!d.live) {
    if (d.kind === 'new') {
      setv('dragEnd', Date.now());
      editPlan(dkey(ds[d.d0]), { project: d.pid });
    }
    return;
  }
  setv('dragEnd', Date.now());
  if (d.kind === 'new') {
    d.g && d.g.remove();
    editPlan(dkey(ds[d.lo]), { project: d.pid, until: dkey(ds[d.hi]) });
    return;
  }
  const e = docs[d.e.id];
  if (!e || !d.dd) {
    render();
    return;
  }
  if (d.kind === 'move') {
    const at2 = addDays(e.at, d.dd),
      ne = { ...e, at: at2 };
    if (e.until) ne.until = dkey(addDays(fromKey(e.until), d.dd));
    if (
      (e.sessions || []).length &&
      !window.confirm('Questa entry ha già del tempo registrato: sposto solo la pianificazione (il tempo registrato resta dov’è)?')
    ) {
      render();
      return;
    }
    put(ne);
    undoToast('Pianificazione spostata al ' + fday(at2, { day: 'numeric', month: 'long' }), e);
  } else {
    const ne = { ...e };
    if (d.nu === dkey(e.at)) delete ne.until;
    else ne.until = d.nu;
    put(ne);
    undoToast('Fino al ' + fday(fromKey(d.nu), { day: 'numeric', month: 'long' }), e);
  }
});
document.addEventListener('pointercancel', () => {
  const { render } = _D;
  if (!pdrag) return;
  const d = pdrag;
  pdrag = null;
  clearTimeout(d.timer);
  if (d.live) {
    d.g && d.g.remove();
    render();
  }
});
document.addEventListener(
  'click',
  ev => {
    if (Date.now() - dragEnd < 350 && ev.target.closest('.pbody')) {
      ev.stopPropagation();
      ev.preventDefault();
    }
  },
  true
);
