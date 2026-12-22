// Aika — vista Track & Plan: pianificato e registrato, ora per ora, sulla settimana.
// Ciò che vive ancora in main.js arriva da initTrackPlan(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, hm, fday, fromKey, dkey, addDays, monday, fdur, H, ov } from '../util.js';
import { day, proj } from './state.js';

let _D = {};
export function initTrackPlan(deps) {
  _D = deps;
}

/* ---------- TRACK & PLAN: pianificato e registrato, ora per ora ---------- */
export function vTrackPlan() {
  const { isLoose, notes, pchip, plans, segs } = _D;
  const tpwk = monday(fromKey(day));
  const now = Date.now(),
    days = [...Array(7)].map((_, i) => addDays(tpwk, i));
  const ss = segs(),
    ps = plans();
  let lo = 7,
    hi = 21;
  for (const t of days) {
    const d1 = addDays(t, 1);
    ss.filter(x => x.start < d1 && (x.end || now) > t).forEach(x => {
      lo = Math.min(lo, new Date(Math.max(x.start, t)).getHours());
      hi = Math.max(hi, Math.min(24, new Date(Math.min(x.end || now, d1 - 1)).getHours() + 1));
    });
    ps.filter(p => p.date === dkey(t)).forEach(p => {
      const h = new Date(p.at).getHours();
      lo = Math.min(lo, h);
      hi = Math.min(24, Math.max(hi, Math.ceil(h + new Date(p.at).getMinutes() / 60 + p.hours)));
    });
  }
  const rows = days
    .map(t => {
      const k = dkey(t),
        a = t + lo * H,
        b = t + hi * H,
        pos = (x, y) => `left:${((Math.max(x, a) - a) / (b - a)) * 100}%;width:${(ov(x, y, a, b) / (b - a)) * 100}%`;
      const dp = ps.filter(p => p.date === k),
        ds = ss.filter(x => x.start < addDays(t, 1) && (x.end || now) > t);
      const pl = dp.reduce((s, p) => s + p.hours, 0),
        ac = ds.reduce((s, x) => s + ov(x.start, x.end || now, t, addDays(t, 1)), 0) / H;
      return `<div class="tprow${k === dkey(now) ? ' today' : ''}"><div class="tpl"><b>${esc(fday(t, { weekday: 'short', day: 'numeric' }))}</b><span class="small mute">${fdur(pl * H)} → ${fdur(ac * H)}</span></div>
     <div class="tptrack">${dp.map(p => `<i class="pb" data-a="edit" data-id="${esc(p.id)}" style="${pos(p.at, p.at + p.hours * H)};border-color:${esc(proj(p.project).color)}" title="Pianificato: ${esc(p.title || proj(p.project).name)} · ${fdur(p.hours * H)}"><span>${esc(p.title || proj(p.project).name)}</span></i>`).join('')}
      ${ds.map(x => `<i class="sb" data-a="edit" data-id="${esc(x.id)}" style="${pos(x.start, x.end || now)};background:${esc(proj(x.project).color)}" title="Registrato: ${esc(x.title || proj(x.project).name)} · ${hm(x.start)}–${x.end ? hm(x.end) : 'in corso'}"></i>`).join('')}
      ${notes()
        .filter(e => isLoose(e) && dkey(e.at) === k && e.at >= a && e.at < b)
        .map(
          e =>
            `<i class="nd" data-a="edit" data-id="${esc(e.id)}" style="left:${((e.at - a) / (b - a)) * 100}%;--c:${esc(proj(e.project).color)}" title="Appunto delle ${hm(e.at)}: ${esc(e.title || '')}"></i>`
        )
        .join('')}
      ${k === dkey(now) && now > a && now < b ? `<i class="nowl" style="left:${((now - a) / (b - a)) * 100}%"></i>` : ''}</div></div>`;
    })
    .join('');
  const byP = new Map(),
    g = id => {
      if (!byP.has(id)) byP.set(id, { p: proj(id), pl: 0, ac: 0 });
      return byP.get(id);
    },
    w1 = addDays(tpwk, 7);
  ps.filter(p => {
    const t = fromKey(p.date);
    return t >= tpwk && t < w1;
  }).forEach(p => (g(p.project).pl += p.hours));
  ss.forEach(x => {
    const h = ov(x.start, x.end || now, tpwk, w1) / H;
    if (h) g(x.project).ac += h;
  });
  const tl = [...byP.values()].sort((a, b) => b.ac + b.pl - a.ac - a.pl),
    cur = tpwk === monday(now);
  const ticks = [...Array(hi - lo + 1)].map((_, i) => lo + i).filter(h => h % 3 === 0 || h === lo || h === hi);
  return `<div class="row" style="justify-content:space-between"><h1 style="margin:0">Track &amp; Plan</h1>
   <div class="row"><button type="button" class="ghost" data-a="tpprev" aria-label="Settimana precedente">‹</button><button type="button" class="ghost" data-a="tpnow">${cur ? 'Questa settimana' : 'Settimana del ' + esc(fday(tpwk, { day: 'numeric', month: 'short' }))}</button><button type="button" class="ghost" data-a="tpnext" aria-label="Settimana successiva">›</button></div></div>
   <p class="small mute">Riquadro tratteggiato: pianificato (dall’ora prevista, per le ore previste). Barra piena: tempo registrato. Cerchiolino: appunto senza orario. Tocca un elemento per aprire la entry.</p>
   <div class="tp"><div class="tprow axis"><div></div><div class="tpaxis">${ticks.map(h => `<span style="left:${((h - lo) / (hi - lo)) * 100}%">${h}</span>`).join('')}</div></div>${rows}</div>
   <h2>Pianificato e registrato per progetto</h2>
   ${
     tl
       .map(r => {
         const mx = Math.max(r.pl, r.ac, 0.01);
         return `<div class="prow">${pchip(r.p)}<div class="dual"><div class="bar"><i style="width:${(r.ac / mx) * 100}%;background:${esc(r.p.color)}"></i></div><div class="bar"><i class="p" style="width:${(r.pl / mx) * 100}%"></i></div></div><div class="n">${fdur(r.ac * H)} <span class="mute">/ ${fdur(r.pl * H)}</span></div></div>`;
       })
       .join('') || '<div class="empty">Niente in questa settimana.</div>'
   }`;
}
