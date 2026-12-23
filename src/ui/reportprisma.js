// Aika — Report Prisma: foglio Excel del mese nello stile del WebTS (righe commessa/attività, fasi con commessa).
// Ciò che vive ancora in main.js arriva da initReportPrisma(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, low, fromKey, H, pad } from '../util.js';
import { $, day, setv, proj, list, status, sett, prs } from './state.js';

let _D = {};
export function initReportPrisma(deps) {
  _D = deps;
}

/* ---------- report Prisma: foglio Excel del mese nello stile del WebTS ---------- */
// nomi di progetto con la virgola spezzati da una versione precedente: si ricuciono se insieme formano un progetto esistente
function prFix(ns) {
  const has = n => list('project').some(p => low(p.name) === low(n)),
    out = [];
  for (let i = 0; i < ns.length; i++) {
    let ok = false;
    if (!has(ns[i]))
      for (let j = i + 1; j < ns.length; j++) {
        const n = ns.slice(i, j + 1).join(', ');
        if (has(n)) {
          out.push(n);
          i = j;
          ok = true;
          break;
        }
      }
    if (!ok) out.push(ns[i]);
  }
  return out;
}
const prCfg = () => {
  const p = sett().prisma || {};
  return {
    person: p.person || '',
    round: p.round || 'ora',
    rows: (p.rows || []).map(r => ({ ...r, projects: prFix([...(r.projects || [])]) })),
    fill: p.fill ? { ...p.fill } : null
  };
};
function prHours(y, m) {
  const { isPh, phaseOf } = _D;
  const a = new Date(y, m, 1).getTime(),
    b = new Date(y, m + 1, 1).getTime(),
    nd = new Date(y, m + 1, 0).getDate(),
    by = new Map();
  // ore per progetto; le sessioni in una fase vanno sotto «Progetto › Fase» (by.names: nome leggibile di ogni chiave)
  by.names = new Map();
  for (const e of list('entry'))
    if (!isPh(e))
      for (const [s0, f0] of e.sessions || []) {
        if (s0 < a || s0 >= b) continue;
        const p = proj(e.project),
          f = phaseOf(e, s0),
          n = f ? p.name + PSEP + f.name : p.name,
          k = low(n);
        if (!by.has(k)) {
          by.set(k, Array(nd).fill(0));
          by.names.set(k, n);
        }
        by.get(k)[new Date(s0).getDate() - 1] += ((f0 || Date.now()) - s0) / H;
      }
  return by;
}
const PSEP = ' › ';
// un progetto in una riga prende anche le ore delle sue fasi, tranne quelle che stanno in un'altra riga (claimed)
const prRowH = (r, by, nd, claimed = new Set()) => {
  const out = Array(nd).fill(0),
    add = a => a && a.forEach((h, i) => (out[i] += h));
  (r.projects || []).forEach(n => {
    const k = low(n);
    add(by.get(k));
    if (!n.includes(PSEP)) for (const [kk, a] of by) if (kk.startsWith(k + low(PSEP)) && !claimed.has(kk)) add(a);
  });
  return out;
};
// righe che vengono dalle fasi con una commessa WebTS (pagina del progetto), se una riga scritta a mano non le prende già
function prAutos(rows) {
  const { phasesOf } = _D;
  const mine = new Set(rows.flatMap(r => r.projects.map(low))),
    out = [];
  for (const p of list('project'))
    for (const f of phasesOf(p))
      if (f.code) {
        const n = p.name + PSEP + f.name;
        if (!mine.has(low(n))) out.push({ commessa: f.code, attivita: f.act || f.name, projects: [n], auto: true, pid: p.id });
      }
  return out;
}
const prClaimed = (rows, autos) => new Set([...rows, ...autos].flatMap(r => r.projects.map(low)));
export function prRead() {
  const f = $('#box');
  if (!f || !prs) return;
  const fd = new FormData(f),
    g = k => String(fd.get(k) ?? '').trim();
  prs.ym = g('ym') || prs.ym;
  const c = prs.cfg;
  c.person = g('person');
  c.round = g('round') || 'ora';
  c.rows = c.rows.map((r, i) => ({
    commessa: g('c_' + i),
    attivita: g('a_' + i),
    projects: String(fd.get('p_' + i) ?? '')
      .split('\n')
      .map(x => x.trim())
      .filter(Boolean)
  }));
  prs.off = new Set(c.rows.map((_, i) => i).filter(i => !fd.get('inc_' + i)));
  prs.aoff = new Set((prs.autos || []).filter((_, i) => !fd.get('ainc_' + i)).map(r => low(r.projects[0])));
  c.fill = fd.get('fon')
    ? { commessa: g('fc'), attivita: g('fa'), ore: +g('fo').replace(',', '.') || 0 }
    : c.fill && c.fill.off
      ? c.fill
      : c.fill
        ? { ...c.fill, off: true }
        : null;
}
export function prismaOpen() {
  const { chipField, fhours, modal, phasesOf, prismaXlsx, put, roundH } = _D;
  if (!prs) {
    const d = new Date(fromKey(day));
    setv('prs', { ym: d.getFullYear() + '-' + pad(d.getMonth() + 1), cfg: prCfg(), off: null });
  }
  const [y, m] = prs.ym.split('-').map(Number),
    mi = m - 1,
    nd = new Date(y, m, 0).getDate(),
    by = prHours(y, mi),
    c = prs.cfg;
  const sum = a => a.reduce((p, q) => p + q, 0),
    aAll = prAutos(c.rows),
    cl = prClaimed(c.rows, aAll);
  const autos = (prs.autos = aAll.filter(r => sum(prRowH(r, by, nd, cl)) > 0));
  if (!prs.aoff) prs.aoff = new Set();
  const rh = c.rows.map(r => sum(prRowH(r, by, nd, cl)));
  if (!prs.off) prs.off = new Set(c.rows.map((_, i) => i).filter(i => !rh[i]));
  const used = cl,
    pOf = k => list('project').find(p => low(p.name) === k.split(low(PSEP))[0]);
  const loose = [...by]
    .filter(([k, a]) => !used.has(k) && !used.has(k.split(low(PSEP))[0]) && a.some(Boolean))
    .map(([k, a]) => ({ k, n: by.names.get(k) || k, h: sum(a), p: pOf(k) }))
    .sort((p, q) => (q.p && low(q.p.client) === 'il prisma') - (p.p && low(p.p.client) === 'il prisma') || q.h - p.h);
  const opts = list('project')
    .filter(p => p.name && !p.archived)
    .flatMap(p => [
      { v: p.name, c: p.color, g: p.client || '' },
      ...phasesOf(p).map(f => ({ v: p.name + PSEP + f.name, c: p.color, g: p.client || '' }))
    ]);
  const fl = c.fill && !c.fill.off ? c.fill : null,
    fv = c.fill || { commessa: 'A$$_0002 - Assenze', attivita: 'Z99 A completamento TS', ore: 12 };
  modal(
    `<h2>Report Prisma</h2>
   <p class="small mute" style="margin:0">Il foglio Excel del mese come nel WebTS: una riga per commessa, sotto le attività, una colonna per giorno. Per ogni attività scegli i progetti di Aika che vi confluiscono e spunta quelle da mettere nel report. Le righe restano salvate in aika.md.</p>
   <div class="prtop"><label>Mese<input type="month" name="ym" id="prym" value="${esc(prs.ym)}" required></label><label>Persona<input name="person" value="${esc(c.person)}" placeholder="COGNOME NOME"></label><label>Ore<select name="round"><option value="ora"${c.round === 'ora' ? ' selected' : ''}>Arrotondate all’ora</option><option value="mezz"${c.round === 'mezz' ? ' selected' : ''}>Alla mezz’ora</option><option value="no"${c.round === 'no' ? ' selected' : ''}>Esatte</option></select></label></div>
   <div class="prrows">${
     c.rows
       .map(
         (
           r,
           i
         ) => `<fieldset class="prrow${prs.off.has(i) ? ' off' : ''}"><div class="prh"><label class="princ"><input type="checkbox" name="inc_${i}"${prs.off.has(i) ? '' : ' checked'}>Nel report</label><b class="small">${rh[i] ? fhours(roundH(rh[i], 'no')) : 'nessuna ora'}</b><button type="button" class="ghost sm" data-a="prdel" data-i="${i}" aria-label="Togli la riga">×</button></div>
     <label>Commessa<input name="c_${i}" value="${esc(r.commessa)}" placeholder="C26-0060 - SALESFORCE.COM ITALY…"></label><label>Attività<input name="a_${i}" value="${esc(r.attivita)}" placeholder="C1T150 CONSTRUCTION MANAGEMENT"></label>
     ${chipField('p_' + i, 'Progetti di Aika', r.projects, opts, 'Cerca un progetto')}</fieldset>`
       )
       .join('') || '<p class="small mute">Ancora nessuna riga: aggiungine una o parti dai progetti qui sotto.</p>'
   }</div>
   <div class="row"><button type="button" class="ghost" data-a="prrow">+ Riga</button></div>
   ${autos.length ? `<div class="prauto"><div class="small"><b>Dalle fasi dei progetti</b> <span class="mute">(commessa e attività si cambiano nella pagina del progetto)</span></div>${autos.map((r, i) => `<label class="cfrow"><input type="checkbox" name="ainc_${i}"${prs.aoff.has(low(r.projects[0])) ? '' : ' checked'}><span class="small"><b>${esc(r.projects[0])}</b> · ${esc(r.commessa)} / ${esc(r.attivita)} · ${fhours(roundH(sum(prRowH(r, by, nd, cl)), 'no'))}</span></label>`).join('')}</div>` : ''}
   ${
     loose.length
       ? `<div class="prloose"><div class="small"><b>Ore del mese non assegnate a nessuna riga</b></div>${loose
           .slice(0, 12)
           .map(
             o =>
               `<div class="cfrow"><span class="small">${esc(o.n)}${o.p && o.p.client ? ` <span class="mute">· ${esc(o.p.client)}</span>` : ''} · ${fhours(roundH(o.h, 'no'))}</span><button type="button" class="sm" data-a="pradd" data-n="${esc(o.n)}">+ Riga</button></div>`
           )
           .join('')}</div>`
       : ''
   }
   <fieldset class="prrow${fl ? '' : ' off'}"><label class="princ"><input type="checkbox" name="fon"${fl ? ' checked' : ''}>Riga di completamento (porta ogni giorno feriale, e ogni giorno con ore, a un totale fisso)</label>
     <label>Commessa<input name="fc" value="${esc(fv.commessa)}"></label><label>Attività<input name="fa" value="${esc(fv.attivita)}"></label><label>Ore al giorno<input name="fo" inputmode="decimal" value="${esc(String(fv.ore || 12))}"></label></fieldset>
   <div class="row"><button>Scarica Excel</button><button type="button" class="ghost" data-a="close">Chiudi</button></div>`,
    async () => {
      prRead();
      const c = prs.cfg,
        [yy, mm] = prs.ym.split('-').map(Number),
        n2 = new Date(yy, mm, 0).getDate(),
        b2 = prHours(yy, mm - 1);
      const save = {
        person: c.person,
        round: c.round,
        rows: c.rows
          .filter(r => r.commessa || r.attivita || r.projects.length)
          .map(r => ({ commessa: r.commessa, attivita: r.attivita, projects: r.projects })),
        fill: c.fill && !c.fill.off ? c.fill : null
      };
      if (JSON.stringify(save) !== JSON.stringify(sett().prisma || {})) put({ ...sett(), prisma: save });
      const a2 = prAutos(c.rows),
        cl2 = prClaimed(c.rows, a2);
      const rows = [
        ...c.rows.filter((r, i) => !prs.off.has(i) && (r.commessa || r.attivita || r.projects.length)),
        ...a2.filter(r => !prs.aoff.has(low(r.projects[0])) && prRowH(r, b2, n2, cl2).some(Boolean))
      ].map(r => ({ commessa: r.commessa, attivita: r.attivita || r.projects.join(' + '), hours: prRowH(r, b2, n2, cl2) }));
      if (!rows.length && !save.fill) return 'Spunta almeno una riga da mettere nel report (con dei progetti, o con commessa e attività).';
      const blob = new Blob([prismaXlsx({ year: yy, month: mm - 1, person: c.person, rows, fill: save.fill, round: c.round })], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }),
        l = document.createElement('a');
      l.href = URL.createObjectURL(blob);
      l.download = `Report Prisma ${prs.ym}.xlsx`;
      document.body.appendChild(l);
      l.click();
      setTimeout(() => {
        URL.revokeObjectURL(l.href);
        l.remove();
      }, 2000);
      status('Report Prisma scaricato.');
      return 'keep';
    }
  );
}
