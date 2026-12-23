// Aika — pagina del progetto: dati, fasi (con commessa e attività del WebTS), ore per fase, ultime entry.
// Ciò che vive ancora in main.js arriva da initProgetto(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, low, fday, fromKey, dkey, addDays, fdur, PAL } from '../util.js';
import { docs, list, sett } from './state.js';

let _D = {};
export function initProgetto(deps) {
  _D = deps;
}

/* ---------- pagina del progetto: dati, fasi (con commessa e attività del WebTS), ore per fase, ultime entry ---------- */
export let pSel = (() => {
  try {
    return sessionStorage.getItem('aika-psel') || '';
  } catch (e) {
    return '';
  }
})();
export function setPSel(id) {
  pSel = id || '';
  try {
    sessionStorage.setItem('aika-psel', pSel);
  } catch (e) {}
}
const fdate = k => (k ? fday(fromKey(k), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const phPeriod = f =>
  f.from && f.to ? fdate(f.from) + ' – ' + fdate(f.to) : f.from ? 'dal ' + fdate(f.from) : f.to ? 'fino al ' + fdate(f.to) : 'sempre';
export function vProjPage(p) {
  const { ambitoOf, dur, edur, notes, phChip, phaseFor, phaseOf, phasesOf, segs, sortPhases, svgi } = _D;
  const ss = segs().filter(s => s.project === p.id),
    ps = phasesOf(p),
    sorted = sortPhases(ps),
    tot = ss.reduce((a, s) => a + dur(s), 0);
  const m0 = new Date();
  m0.setDate(1);
  m0.setHours(0, 0, 0, 0);
  const month = ss.filter(s => s.start >= m0.getTime()).reduce((a, s) => a + dur(s), 0);
  const byPh = new Map();
  let none = 0;
  for (const s of ss) {
    const f = phaseOf(s.e, s.start);
    if (f) byPh.set(f, (byPh.get(f) || 0) + dur(s));
    else none += dur(s);
  }
  const today = ps.length ? phaseFor(ps, dkey(Date.now())) : null,
    recent = notes()
      .filter(e => e.project === p.id)
      .sort((a, b) => b.at - a.at)
      .slice(0, 15);
  const meta = [p.client, p.code ? 'commessa ' + p.code : '', ambitoOf({ project: p.id, tags: [] }), p.archived ? 'archiviato' : ''].filter(
    Boolean
  );
  return `<div class="pgtop"><button type="button" class="ghost sm" data-a="projback">${svgi('<path d="M15 5l-7 7 7 7"/>')} Progetti</button></div>
  <h1 class="pgtitle"><span class="sw" style="background:${esc(p.color)}"></span>${esc(p.name)}</h1>
  <p class="small mute pgmeta">${meta.map(esc).join(' · ')}</p>
  <div class="row"><button type="button" class="ghost" data-a="projedit" data-id="${esc(p.id)}">Modifica il progetto</button><button type="button" class="ghost" data-a="dfproj" data-id="${esc(p.id)}">Apri nel diario</button></div>
  <div class="pgstats"><div><b>${fdur(tot)}</b><span>in tutto</span></div><div><b>${fdur(month)}</b><span>questo mese</span></div>${ps.length ? `<div><b>${today ? esc(today.name) : '—'}</b><span>fase di oggi</span></div>` : ''}</div>
  <h2>Fasi</h2>
  <p class="small mute" style="max-width:68ch;margin-top:-4px">Ogni entry del progetto cade nella fase del suo giorno; nell’editor della entry puoi sceglierne un’altra a mano. Commessa e attività del WebTS (facoltative) portano le ore della fase nella sua riga del Report Prisma; il nome della fase finisce nella colonna Fase del Foglio ore UT.</p>
  <div class="phlist">${
    sorted
      .map(f => {
        const i = ps.indexOf(f);
        return `<div class="entry phrow${f === today ? ' now' : ''}" tabindex="0" data-a="phedit" data-id="${esc(p.id)}" data-i="${i}"><div><div class="ti">${esc(f.name)}${f === today ? ' <span class="phc">oggi</span>' : ''}</div><div class="small mute">${esc(phPeriod(f))}${f.code || f.act ? ' · WebTS: ' + esc([f.code, f.act].filter(Boolean).join(' / ')) : ''}</div></div><div class="d"><span>${fdur(byPh.get(f) || 0)}</span></div></div>`;
      })
      .join('') || '<p class="small mute">Nessuna fase: le entry del progetto vanno tutte insieme.</p>'
  }
  ${ps.length && none ? `<div class="entry phrow off"><div><div class="ti mute">Senza fase</div><div class="small mute">entry in giorni non coperti da nessuna fase</div></div><div class="d"><span>${fdur(none)}</span></div></div>` : ''}</div>
  <div class="row" style="margin-top:8px"><button type="button" data-a="phadd" data-id="${esc(p.id)}">+ Fase</button></div>
  <h2>Ultime entry</h2>
  <div class="pgrecent">${recent.map(e => `<div class="entry" tabindex="0" data-a="edit" data-id="${esc(e.id)}" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="ti">${esc(e.title || 'Senza titolo')}</div><div class="small mute">${esc(fday(e.at, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}${phChip(e) ? ' · ' + phChip(e) : ''}</div></div><div class="d"><span>${(e.sessions || []).length ? fdur(edur(e)) : 'appunto'}</span></div></div>`).join('') || '<p class="small mute">Ancora nessuna entry.</p>'}</div>`;
}
export function editPhase(pid, i) {
  const { UT_FASI, modal, phasesOf, put, sortPhases } = _D;
  const p = docs[pid];
  if (!p) return;
  const ps = phasesOf(p),
    f = i != null && ps[i] ? ps[i] : { name: '', from: '', to: '', code: '', act: '' },
    isNew = !(i != null && ps[i]);
  const last = sortPhases(ps).slice(-1)[0],
    sug = [...new Set([...((sett().ut || {}).fasi || []), ...UT_FASI])];
  modal(
    `<h2>${isNew ? 'Nuova fase' : 'Fase'} · ${esc(p.name)}</h2>
   <label>Nome<input name="n" list="phnames" value="${esc(f.name)}" required placeholder="Progettazione, Cantiere…"></label><datalist id="phnames">${sug.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
   <div class="grid2"><label>Dal<input type="date" name="a" value="${esc(f.from || (isNew && last && last.to ? dkey(addDays(fromKey(last.to), 1)) : ''))}"></label><label>Al<input type="date" name="b" value="${esc(f.to)}"></label></div>
   <p class="small mute" style="margin-top:-4px">Lascia vuoto per non mettere limiti. Se due fasi si sovrappongono vale quella iniziata più di recente.</p>
   <label>Commessa WebTS<input name="c" value="${esc(f.code)}" placeholder="C26-0060 - SALESFORCE.COM ITALY…"></label>
   <label>Attività WebTS<input name="t" value="${esc(f.act)}" placeholder="C1T150 CONSTRUCTION MANAGEMENT (se vuota: il nome della fase)"></label>
   <div class="row" style="justify-content:space-between"><div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>${isNew ? '' : `<button type="button" class="ghost" data-a="phdel" data-id="${esc(pid)}" data-i="${i}">Elimina</button>`}</div>`,
    v => {
      const n = v.n.trim();
      if (!n) return 'Serve un nome';
      if (ps.some((x, j) => j !== i && low(x.name) === low(n))) return 'C’è già una fase con questo nome';
      if (v.a && v.b && v.b < v.a) return 'La fine viene prima dell’inizio';
      const nf = { name: n, from: v.a || '', to: v.b || '', code: v.c.trim(), act: v.t.trim() },
        nps = isNew ? [...ps, nf] : ps.map((x, j) => (j === i ? nf : x));
      if (!isNew && f.name !== n)
        list('entry').forEach(e => {
          if (e.project === pid && (e.fields || {}).fase != null && low(e.fields.fase) === low(f.name))
            put({ ...e, fields: { ...e.fields, fase: n } });
        });
      put({ ...docs[pid], phases: nps });
    }
  );
}
export function editProj(p) {
  const { defs, fieldsForm, knownAmbiti, modal, put, readFields } = _D;
  modal(
    `<h2>Progetto</h2><label>Nome<input name="n" value="${esc(p.name)}" required></label><label>Commessa<input name="c" value="${esc(p.code || '')}"></label><label>Committente<input name="cl" value="${esc(p.client || '')}"></label>
   ${fieldsForm(defs().project, p.fields, 'fp_')}
   <label>Ambito<input name="s" list="ambiti4" value="${esc(p.ambito || 'lavoro')}"></label><datalist id="ambiti4">${knownAmbiti()
     .map(a => `<option value="${esc(a)}">`)
     .join('')}</datalist>
   <div class="small mute">Colore</div><div class="row">${PAL.map(c => `<label style="display:flex;align-items:center;gap:6px"><input type="radio" name="k" value="${c}" ${c === p.color ? 'checked' : ''} style="width:20px;min-height:20px"><span class="sw" style="background:${c};width:22px;height:22px"></span></label>`).join('')}</div>
   <label style="display:flex;align-items:center;gap:8px;color:var(--ink)"><input type="checkbox" name="a" ${p.archived ? 'checked' : ''} style="width:20px;min-height:20px"> Archiviato (non compare nelle nuove entry)</label>
   <div class="row" style="justify-content:space-between"><div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div><button type="button" class="ghost" data-a="projdel" data-id="${esc(p.id)}">Elimina</button></div>`,
    f => {
      if (!f.n.trim()) return 'Serve un nome';
      const clash = list('project').find(o => o.id !== p.id && low(o.name) === low(f.n));
      if (clash) return 'Esiste già un progetto con questo nome';
      put({
        ...p,
        name: f.n.trim(),
        code: f.c.trim(),
        client: f.cl.trim(),
        fields: readFields(defs().project, f, 'fp_', p.fields),
        color: f.k || p.color,
        archived: !!f.a,
        ambito: f.s.trim() || 'lavoro'
      });
    }
  );
}
