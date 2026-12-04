// Aika — lettura del formato precedente (cartelle Voci/, Lavori/, Diario/, Planner/,
// Impostazioni.md e il backup JSON della prima versione) e conversione nel formato a entry.
import { unlink } from './format.js';

const GIORNI = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
const pad = n => String(n).padStart(2, '0');
const stem = p => p.split('/').pop().replace(/\.[^.]+$/, '');
const parseTime = v => {
  if (v == null || v === '') return null;
  if (v instanceof Date) return v.getTime();
  const s = String(v).trim().replace(' ', 'T');
  const t = new Date(/T\d\d:\d\d$/.test(s) ? s + ':00' : s).getTime();
  return isNaN(t) ? null : t;
};
const hhmm = v => { const m = String(v ?? '').match(/^(\d{1,2}):(\d{2})/); return m ? pad(+m[1]) + ':' + m[2] : null; };

export function isLegacyPath(path) {
  return path === 'Impostazioni.md' || /^(Voci|Lavori|Diario|Planner)\//.test(path);
}

// file del formato precedente -> documenti del formato precedente
export function readLegacy(files) {
  const docs = {}; let n = 0;
  const id = p => p + '_old' + (++n);
  const projByName = name => {
    if (!name) return '';
    const p = Object.values(docs).find(o => o.kind === 'project' && o.name.toLowerCase() === name.toLowerCase());
    if (p) return p.id;
    const pid = id('p'); docs[pid] = { id: pid, kind: 'project', name, code: '', color: '', sphere: 'lavoro' }; return pid;
  };
  const kind = f => {
    const t = String(f.fm.tipo || '').toLowerCase();
    if (['voce', 'lavoro', 'giornata', 'planner', 'impostazioni'].includes(t)) return t;
    if (f.path === 'Impostazioni.md') return 'impostazioni';
    return { Lavori: 'lavoro', Voci: 'voce', Diario: 'giornata', Planner: 'planner' }[f.path.split('/')[0]] || null;
  };
  const order = { lavoro: 0, voce: 1, giornata: 1, planner: 2, impostazioni: 2 };
  const list = files.map(f => ({ ...f, k: kind(f) })).filter(f => f.k).sort((a, b) => order[a.k] - order[b.k]);
  for (const { path, fm, body, mod, k } of list) {
    if (k === 'lavoro') {
      const pid = String(fm.id || id('p'));
      docs[pid] = { id: pid, kind: 'project', name: stem(path), code: fm.commessa != null ? String(fm.commessa) : '', color: /^#[0-9a-f]{3,8}$/i.test(fm.colore) ? fm.colore : '', sphere: fm.sfera === 'personale' ? 'personale' : 'lavoro', archived: !!fm.archiviato };
    } else if (k === 'voce') {
      const start = parseTime(fm.inizio); if (start == null) continue;
      let title = '', note = String(body).replace(/^\s*\n/, '');
      const h = note.match(/^#\s+(.+)\r?\n?/);
      if (h) { title = h[1].trim(); note = note.slice(h[0].length).replace(/^\s*\n/, ''); }
      else title = stem(path).replace(/^\d{4}-\d\d-\d\d \d{4}\s*/, '');
      const end = fm.in_corso ? null : parseTime(fm.fine);
      const eid = String(fm.id || id('e'));
      docs[eid] = { id: eid, kind: 'entry', project: projByName(unlink(fm.lavoro)), title, start, end: end && end > start ? end : (fm.in_corso ? null : start), note: note.replace(/\s+$/, ''), plan: fm.pianificazione ? String(fm.pianificazione) : undefined, tags: Array.isArray(fm.tags) ? fm.tags.map(String) : undefined };
    } else if (k === 'giornata') {
      const date = /^\d{4}-\d\d-\d\d$/.test(String(fm.data)) ? String(fm.data) : (stem(path).match(/\d{4}-\d\d-\d\d/) || [])[0];
      if (!date) continue;
      const t = hhmm(fm.chiusa_alle);
      docs['c_' + date] = { id: 'c_' + date, kind: 'close', date, text: String(body).trim(), at: t ? new Date(date + 'T' + t + ':00').getTime() : (mod || new Date(date + 'T20:00:00').getTime()) };
    } else if (k === 'planner') {
      for (const v of Array.isArray(fm.voci) ? fm.voci : []) {
        if (!v || !/^\d{4}-\d\d-\d\d$/.test(String(v.data))) continue;
        const pl = String(v.id || id('pl'));
        docs[pl] = { id: pl, kind: 'plan', date: String(v.data), project: projByName(unlink(v.lavoro)), hours: Math.max(0, +v.ore || 0), title: v.cosa != null ? String(v.cosa) : '' };
      }
    } else if (k === 'impostazioni') {
      const b = fm.budget || {}, goals = {};
      for (const g of Array.isArray(fm.obiettivi) ? fm.obiettivi : []) { const pid = projByName(unlink(g && g.lavoro)); if (pid && +g.ore > 0) goals[pid] = { h: +g.ore, t: g.tipo === 'tetto' || g.tipo === 'max' ? 'max' : 'min' }; }
      docs.settings = { id: 'settings', kind: 'settings', cap: b.tetto_lavoro != null ? +b.tetto_lavoro || 0 : 35, awake: +b.ore_sveglie_giorno || 17, goals, note: String(body).trim() };
      (Array.isArray(fm.fasce_protette) ? fm.fasce_protette : []).forEach(s => {
        if (!s) return;
        const days = (Array.isArray(s.giorni) ? s.giorni : String(s.giorni || '').split(/[\s,]+/)).map(g => GIORNI.indexOf(String(g).toLowerCase().slice(0, 3))).filter(i => i >= 0);
        const all = !!s.tutto_il_giorno, sid = id('sl');
        docs[sid] = { id: sid, kind: 'slot', name: String(s.nome || 'Fascia'), days, from: all ? '00:00' : (hhmm(s.dalle) || '00:00'), to: all ? '00:00' : (hhmm(s.alle) || '00:00') };
      });
    }
  }
  return docs;
}

// documenti del formato precedente (da file o dal backup JSON) -> documenti a entry.
// stamp(t) restituisce un id libero per il momento t.
export function convertLegacy(old, stamp) {
  const out = {};
  const all = Object.values(old).filter(Boolean);
  for (const p of all.filter(o => o.kind === 'project')) out[p.id] = { id: p.id, kind: 'project', name: p.name, code: p.code || '', color: p.color || '', ambito: p.sphere === 'personale' ? 'privato' : 'lavoro', archived: !!p.archived };
  for (const s of all.filter(o => o.kind === 'slot')) out[s.id] = { id: s.id, kind: 'slot', name: s.name, days: s.days || [], from: s.from, to: s.to };
  const st = old.settings;
  out.settings = { id: 'settings', kind: 'settings', cap: st ? st.cap : 35, awake: st ? st.awake || 17 : 17, goals: st && st.goals ? { ...st.goals } : {}, rules: [], contexts: null, views: [], defs: { project: [], entry: [] }, note: st && st.note || '' };
  const plans = new Map(all.filter(o => o.kind === 'plan').map(p => [p.id, p]));
  const used = new Set();
  for (const e of all.filter(o => o.kind === 'entry').sort((a, b) => a.start - b.start)) {
    const n = { id: stamp(e.start), kind: 'entry', at: e.start, sessions: e.end === e.start ? [] : [[e.start, e.end ?? null]], title: e.title || '', project: e.project || '', tags: e.tags || [], note: e.note || '' };
    const pl = e.plan && plans.get(e.plan);
    if (pl && !used.has(pl.id)) { n.planned = pl.hours; used.add(pl.id); } // pianificato ed effettivo nella stessa entry
    out[n.id] = n;
  }
  for (const p of plans.values()) {
    if (used.has(p.id)) continue;
    const at = new Date(p.date + 'T09:00:00').getTime();
    const n = { id: stamp(at), kind: 'entry', at, sessions: [], title: p.title || '', project: p.project || '', tags: [], note: '', planned: p.hours };
    out[n.id] = n;
  }
  for (const c of all.filter(o => o.kind === 'close')) {
    const n = { id: stamp(c.at), kind: 'entry', at: c.at, sessions: [], title: 'Chiusura della giornata', project: '', tags: [], note: c.text || '', tipo: 'chiusura' };
    out[n.id] = n;
  }
  return out;
}
