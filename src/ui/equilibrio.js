// Aika — vista Equilibrio: ore della settimana rispetto al tetto e agli obiettivi, fasce protette, budget per ambito.
// Ciò che vive ancora in main.js arriva da initEquilibrio(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, fday, fromKey, dkey, addDays, monday, fdur, H, PAL, uid, ov } from '../util.js';
import { docs, day, proj, list, status, sett } from './state.js';

let _D = {};
export function initEquilibrio(deps) {
  _D = deps;
}

function wstats(w) {
  const { segs, slotIv, sph } = _D;
  const b = addDays(w, 7),
    now = Date.now(),
    es = segs().filter(e => e.start < b && (e.end || now) > w);
  let work = 0,
    pers = 0;
  const byP = new Map();
  es.forEach(e => {
    const h = ov(e.start, e.end || now, w, b) / H;
    if (sph(e) === 'lavoro') work += h;
    else pers += h;
    byP.set(e.project, (byP.get(e.project) || 0) + h);
  });
  const we = es.filter(e => sph(e) === 'lavoro'),
    iv = slotIv(w, Math.min(b, now)).filter(i => i.x >= w && i.x < now);
  const broken = iv.filter(i => we.some(e => ov(e.start, e.end || now, i.x, i.y) > 5 * 6e4)).length,
    eve = new Set(),
    wkd = new Set();
  we.forEach(e => {
    const s = new Date(e.start),
      f = new Date(e.end || now);
    if ((s.getDay() + 6) % 7 >= 5) wkd.add(dkey(e.start));
    if (f.getHours() >= 20 || s.getHours() >= 20 || dkey(f) !== dkey(s)) eve.add(dkey(e.start));
  });
  return { work, pers, byP, n: iv.length, broken, eve: eve.size, wkd: wkd.size };
}
const brow = (lbl, act, goal, type, col) => {
  const over = act > goal,
    pc = goal ? Math.min(100, (act / goal) * 100) : 0,
    rest = goal - act;
  const txt =
    type === 'min'
      ? rest > 0
        ? `mancano ${fdur(rest * H)}`
        : 'obiettivo raggiunto'
      : rest >= 0
        ? `restano ${fdur(rest * H)}`
        : `<b>oltre di ${fdur(-rest * H)}</b>`;
  return `<div class="prow">${lbl}<div class="bar" style="height:12px"><i style="width:${pc}%;background:${type !== 'min' && over ? '#e03131' : col}"></i></div><div class="n">${fdur(act * H)} <span class="mute">/ ${fdur(goal * H)}</span><br><span class="small mute">${type === 'min' ? 'minimo' : 'tetto'} · ${txt}</span></div></div>`;
};
export function vEquilibrio() {
  const { WD, pchip, projSphere, projVisible, segs, slotIv, slots, sph } = _D;
  const eqwk = monday(fromKey(day));
  const st = sett(),
    w = wstats(eqwk),
    cap = +st.cap || 0,
    awake = 7 * (+st.awake || 17),
    now = Date.now();
  const goals = Object.entries(st.goals || {}).filter(([id, g]) => docs[id] && projVisible(docs[id]) && +g.h > 0);
  const pg = goals.filter(([id]) => projSphere(id) === 'personale'),
    assigned = cap + pg.reduce((s, [, g]) => s + +g.h, 0),
    free = Math.max(0, awake - assigned);
  const cur = eqwk === monday(now);
  const title = `Lavoro ${fdur(w.work * H)}${cap ? ' su ' + cap + 'h' : ''}, tempo per te ${fdur(w.pers * H)}`;
  const seg = (h, c, l) => (h > 0 ? `<div style="flex:${h};background:${c};min-width:2px" title="${esc(l)}: ${fdur(h * H)}"></div>` : '');
  const days = [...Array(7)]
    .map((_, i) => {
      const d0 = addDays(eqwk, i),
        d1 = addDays(d0, 1),
        pos = (a, b) => `left:${((Math.max(a, d0) - d0) / (d1 - d0)) * 100}%;width:${(ov(a, b, d0, d1) / (d1 - d0)) * 100}%`;
      const sl = slotIv(d0, d1)
        .map(x => `<i class="sl" style="${pos(x.x, x.y)}" title="${esc(x.s.name)}"></i>`)
        .join('');
      const es = segs().filter(e => e.start < d1 && (e.end || now) > d0);
      const eb = es
        .map(
          e =>
            `<i class="en" style="${pos(e.start, e.end || now)};background:${sph(e) === 'lavoro' ? 'var(--ink)' : esc(proj(e.project).color)}" title="${esc(e.title || proj(e.project).name)}"></i>`
        )
        .join('');
      const vb = es
        .filter(e => sph(e) === 'lavoro')
        .flatMap(e =>
          slotIv(Math.max(e.start, d0), Math.min(e.end || now, d1)).map(x => [Math.max(e.start, x.x), Math.min(e.end || now, x.y)])
        )
        .filter(([a, b]) => b > a)
        .map(([a, b]) => `<i class="vi" style="${pos(a, b)}"></i>`)
        .join('');
      return `<div class="hr"><span class="small">${esc(fday(d0, { weekday: 'short', day: 'numeric' }))}</span><div class="track">${sl}${eb}${vb}</div></div>`;
    })
    .join('');
  const hist = [...Array(6)]
    .map((_, i) => {
      const m = addDays(monday(now), -7 * i),
        s = wstats(m);
      return `<tr><td>${esc(fday(m, { day: 'numeric', month: 'short' }))}</td><td class="r">${cap && s.work > cap ? '<b>▲ ' + fdur(s.work * H) + '</b>' : fdur(s.work * H)}</td><td class="r">${fdur(s.pers * H)}</td><td class="r">${s.eve}</td><td class="r">${s.wkd}</td><td class="r">${s.n ? Math.round(((s.n - s.broken) / s.n) * 100) + '%' : '–'}</td></tr>`;
    })
    .join('');
  return `<div class="row" style="justify-content:space-between;margin-bottom:10px"><span class="mute">${cur ? 'Questa settimana' : 'Settimana del ' + esc(fday(eqwk, { day: 'numeric', month: 'long' }))}</span>
    <div class="row"><button type="button" class="ghost" data-a="eqprev" aria-label="Settimana precedente">‹</button>${cur ? '' : '<button type="button" class="ghost" data-a="eqnow">Oggi</button>'}<button type="button" class="ghost" data-a="eqnext" aria-label="Settimana successiva">›</button></div></div>
   <h1>${esc(title)}</h1>
   <div class="kpis"><div class="kpi"><span class="small mute">Fasce protette rispettate</span><b>${w.n ? w.n - w.broken + ' su ' + w.n : '–'}</b></div><div class="kpi"><span class="small mute">Sere con lavoro</span><b>${w.eve}</b></div><div class="kpi"><span class="small mute">Giorni di weekend con lavoro</span><b>${w.wkd}</b></div><div class="kpi"><span class="small mute">Ore sveglie ancora libere</span><b>${fdur(free * H)}</b></div></div>
   <h2>Budget delle ore</h2><p class="mute small" style="margin-top:-4px">Come in YNAB: ogni ora sveglia della settimana (${fdur(awake * H)}) riceve un compito. Tetto al lavoro, minimi per ciò che conta. Conta come lavoro tutto ciò che ha ambito “lavoro”.</p>
   <div style="display:flex;height:28px;border-radius:3px;overflow:hidden;background:var(--plane);margin:8px 0 4px">${seg(cap, 'var(--ink)', 'Lavoro')}${pg.map(([id, g]) => seg(+g.h, esc(proj(id).color), proj(id).name)).join('')}${seg(free, 'var(--plane)', 'Da assegnare')}</div>
   <div class="row small mute" style="gap:4px 16px;margin-bottom:10px"><span><span class="sw" style="background:var(--ink)"></span> Lavoro ${fdur(cap * H)}</span>${pg.map(([id, g]) => `<span>${pchip(proj(id))} ${fdur(+g.h * H)}</span>`).join('')}<span>Da assegnare ${fdur(free * H)}</span></div>
   ${cap ? brow('<span class="chip"><b style="color:var(--ink)">Tutto il lavoro</b></span>', w.work, cap, 'max', 'var(--ink)') : ''}
   ${goals.map(([id, g]) => brow(pchip(proj(id)), w.byP.get(id) || 0, +g.h, g.t === 'max' ? 'max' : 'min', esc(proj(id).color))).join('')}
   <div class="row" style="margin-top:12px"><button type="button" class="ghost" data-a="budget">Assegna le ore</button></div>
   <h2>La settimana ora per ora</h2><p class="mute small" style="margin-top:-4px"><span class="sw" style="background:var(--ink)"></span> lavoro &nbsp; <span class="sw" style="background:#7aa2e3"></span> altro (colore del progetto) &nbsp; <span class="sw sl0"></span> fascia protetta &nbsp; <span class="sw" style="background:#e03131"></span> lavoro dentro una fascia</p>
   <div class="hours">${days}<div class="hr"><span></span><div class="row small mute" style="justify-content:space-between"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div></div></div>
   <h2>Fasce protette</h2>
   ${
     slots()
       .map(
         s =>
           `<div class="entry" data-a="slotedit" data-id="${esc(s.id)}" tabindex="0" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="ti">${esc(s.name)}</div><span class="small mute">${WD.map((l, i) => ((s.days || []).includes(i) ? `<b style="color:var(--ink)">${l}</b>` : l)).join(' ')}</span></div><div class="d">${esc(s.from)}–${esc(s.to)}</div></div>`
       )
       .join('') || '<div class="empty">Nessuna fascia protetta.</div>'
   }
   <div class="row" style="margin-top:12px"><button type="button" class="ghost" data-a="slotadd">+ Fascia protetta</button>${slots().length ? '' : '<button type="button" class="ghost" data-a="preset">Proponi la mia settimana tipo</button>'}</div>
   <h2>Segnali delle ultime settimane</h2><div class="scroll"><table class="tbl"><thead><tr><th>Settimana</th><th class="r">Lavoro</th><th class="r">Altro</th><th class="r">Sere</th><th class="r">Weekend</th><th class="r">Fasce rispettate</th></tr></thead><tbody>${hist}</tbody></table></div>`;
}
export function editSlot(s) {
  const { modal, put } = _D;
  const isNew = !s;
  s = s || { id: uid('sl'), kind: 'slot', name: '', days: [0, 1, 2, 3, 4], from: '20:00', to: '07:00' };
  modal(
    `<h2>${isNew ? 'Nuova fascia protetta' : 'Fascia protetta'}</h2><label>Nome<input name="n" value="${esc(s.name)}" placeholder="Es. Sera, Pranzo, Pilates" required></label>
   <div class="small mute">Giorni</div><div class="row">${['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'].map((l, i) => `<label style="display:flex;align-items:center;gap:6px;color:var(--ink)"><input type="checkbox" name="d${i}" ${(s.days || []).includes(i) ? 'checked' : ''} style="width:20px;min-height:20px">${l}</label>`).join('')}</div>
   <div class="grid2"><label>Dalle<input type="time" name="f" value="${esc(s.from)}" required></label><label>Alle<input type="time" name="t" value="${esc(s.to)}" required></label></div>
   <p class="small mute" style="margin:0">Se la fine viene prima dell’inizio la fascia passa la mezzanotte; con orari uguali vale tutto il giorno.</p>
   <div class="row" style="justify-content:space-between"><div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>${isNew ? '' : `<button type="button" class="ghost" data-a="slotdel" data-id="${esc(s.id)}">Elimina</button>`}</div>`,
    f => {
      const days = [0, 1, 2, 3, 4, 5, 6].filter(i => f['d' + i]);
      if (!f.n.trim()) return 'Serve un nome';
      if (!days.length) return 'Scegli almeno un giorno';
      put({ ...s, name: f.n.trim(), days, from: f.f, to: f.t });
    }
  );
}
export function editBudget() {
  const { ambitoOf, modal, pchip, projects, put } = _D;
  const st = sett(),
    ps = projects().filter(p => !p.archived);
  modal(
    `<h2>Assegna le ore della settimana</h2><div class="grid2"><label>Tetto al lavoro (ore/settimana)<input type="number" name="cap" min="0" max="120" step="0.5" value="${esc(st.cap)}"></label><label>Ore sveglie al giorno<input type="number" name="aw" min="8" max="24" step="0.5" value="${esc(st.awake || 17)}"></label></div>
   <div class="small mute">Per ogni progetto: ore a settimana e tipo (minimo da raggiungere o tetto da non superare). Lascia vuoto per nessun obiettivo.</div>
   ${
     ps
       .map(p => {
         const g = (st.goals || {})[p.id] || {};
         return `<div class="row">${pchip(p)}<span class="small mute">${esc(ambitoOf({ project: p.id, tags: [] }))}</span><span style="flex:1"></span><input type="number" name="h_${esc(p.id)}" min="0" max="120" step="0.5" value="${g.h ? esc(g.h) : ''}" style="width:90px" aria-label="Ore ${esc(p.name)}"><select name="t_${esc(p.id)}" style="width:auto"><option value="min"${g.t !== 'max' ? ' selected' : ''}>minimo</option><option value="max"${g.t === 'max' ? ' selected' : ''}>tetto</option></select></div>`;
       })
       .join('') || '<p class="small mute">Crea prima i progetti, anche quelli personali.</p>'
   }
   <div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      const goals = { ...(st.goals || {}) };
      ps.forEach(p => {
        const h = +f['h_' + p.id];
        if (h > 0) goals[p.id] = { h, t: f['t_' + p.id] === 'max' ? 'max' : 'min' };
        else delete goals[p.id];
      });
      put({ ...sett(), cap: Math.max(0, +f.cap || 0), awake: Math.min(24, Math.max(8, +f.aw || 17)), goals });
    }
  );
}
export async function preset() {
  const { put } = _D;
  for (const [n, d, f, t] of [
    ['Mattina per me', [0, 1, 2, 3, 4], '06:00', '08:00'],
    ['Pausa pranzo', [0, 1, 2, 3, 4], '13:00', '14:00'],
    ['Pilates', [1], '18:30', '20:30'],
    ['Sera', [0, 1, 2, 3, 4, 6], '19:30', '06:00'],
    ['Weekend', [5, 6], '00:00', '00:00']
  ])
    await put({ id: uid('sl'), kind: 'slot', name: n, days: d, from: f, to: t });
  let casa = list('project').find(p => /casa nuova/i.test(p.name));
  if (!casa) {
    casa = { id: uid('p'), kind: 'project', name: 'Casa nuova', code: '', color: PAL[4], ambito: 'privato' };
    await put(casa);
  }
  const st = sett();
  await put({ ...st, cap: st.cap || 35, goals: { ...(st.goals || {}), [casa.id]: { h: 10, t: 'min' } } });
  status('Settimana tipo proposta: modifica pure ogni fascia.');
}
