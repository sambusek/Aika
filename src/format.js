// Aika — il formato dei file: entry (YYMMDD-HHMMSS.md) e configurazione (aika.md).
import YAML from 'yaml';

export const GIORNI = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
export const CONFIG = 'aika.md';
// AAMMGG-HHMMSS.md, con eventuale -2/-3 (stesso secondo) e, nei vault di team, la sigla dell'autore (-ms)
// cartella di una entry nel vault organizzato per anno e mese: 261209-123900 → 2026/2026-12
export const entryDir = name => { const m = /^(\d\d)(\d\d)\d\d-\d{6}/.exec(String(name)); return m ? `20${m[1]}/20${m[1]}-${m[2]}` : ''; };
export const MONTH_DIR = /^\d{4}\/\d{4}-\d{2}$/;
export const ENTRY_RE = /^(\d{6}-\d{6})(-[a-z0-9]{1,8}){0,2}\.md$/i;
const pad = n => String(n).padStart(2, '0');
export const dkey = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const localIso = t => { const d = new Date(t); return `${dkey(t)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
export const stampOf = t => { const d = new Date(t); return `${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; };
export const timeOfStamp = s => { const m = String(s).match(/^(\d\d)(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/); return m ? new Date(2000 + +m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null; };
export const fdur = ms => { const m = Math.max(0, Math.round(ms / 60000)); return Math.floor(m / 60) + 'h' + pad(m % 60); };
// ore come testo leggibile: 3 -> "3h", 2.5 -> "2h30"
export const fhours = h => { const m = Math.round(h * 60); return Math.floor(m / 60) + 'h' + (m % 60 ? pad(m % 60) : ''); };
// "3h", "2h30", "90m", "1.5", 2 -> ore
export function parseHours(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v > 0 ? v : null;
  const s = String(v).trim().toLowerCase().replace(',', '.');
  let m = s.match(/^(\d+(?:\.\d+)?)\s*h\s*(\d+)?\s*(?:m|min)?$/); if (m) return +m[1] + (m[2] ? +m[2] / 60 : 0) || null;
  m = s.match(/^(\d+)\s*(?:m|min)$/); if (m) return +m[1] / 60 || null;
  m = s.match(/^(\d+(?:\.\d+)?)$/); if (m) return +m[1] || null;
  m = s.match(/^(\d{1,2}):(\d\d)$/); if (m) return +m[1] + +m[2] / 60 || null;
  return null;
}
export const parseTime = v => {
  if (v == null || v === '') return null;
  if (v instanceof Date) return v.getTime();
  const s = String(v).trim().replace(' ', 'T');
  const t = new Date(/T\d\d:\d\d$/.test(s) ? s + ':00' : s).getTime();
  return isNaN(t) ? null : t;
};
export const hhmm = v => { const m = String(v ?? '').match(/^(\d{1,2}):(\d{2})/); return m ? pad(+m[1]) + ':' + m[2] : null; };
export const unlink = v => {
  if (typeof v !== 'string') return v == null ? '' : String(v);
  const m = v.match(/^\s*\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]\s*$/);
  return (m ? m[1] : v).trim();
};
const list = v => (Array.isArray(v) ? v : v == null || v === '' ? [] : String(v).split(/\s*,\s*/)).map(x => String(x).replace(/^#/, '').trim()).filter(Boolean);
const clean = o => {
  if (Array.isArray(o)) return o.map(clean);
  if (o && typeof o === 'object') { const r = {}; for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) r[k] = clean(v); return r; }
  return o;
};

const FM = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
export function parseMd(text) {
  text = String(text || '').replace(/^\uFEFF/, '');
  const m = text.match(FM);
  if (!m) return { fm: {}, body: text };
  let fm = {};
  try { fm = YAML.parse(m[1]) || {}; } catch (e) { fm = {}; }
  if (typeof fm !== 'object' || Array.isArray(fm)) fm = {};
  return { fm, body: text.slice(m[0].length) };
}
const FLOW = ['giorni', 'tag', 'tags', 'nascondi', 'temi', 'opzioni', 'escludi', 'vault', 'committenti', 'commesse', 'fasi', 'attivita'];
export function writeMd(fm, body) {
  const doc = new YAML.Document(clean(fm));
  YAML.visit(doc, {
    Pair(_, pair) {
      if (!YAML.isScalar(pair.key) || !YAML.isSeq(pair.value)) return;
      if ((FLOW.includes(pair.key.value) || pair.key.value === 'progetti') && pair.value.items.every(i => YAML.isScalar(i))) pair.value.flow = true;
      if (pair.key.value === 'sessioni') pair.value.items.forEach(it => { if (YAML.isSeq(it)) it.flow = true; });
    },
  });
  return `---\n${doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd()}\n---\n${body || ''}`;
}

// ---------- entry ----------
export const ENTRY_KEYS = ['inizio', 'sessioni', 'fine', 'durata', 'titolo', 'progetto', 'tag', 'tags', 'ambito', 'pianificata', 'fino', 'tipo', 'autore'];
// projectId(nome) -> id del progetto (creandolo se serve)
export function parseEntry(id, fm, body, projectId) {
  let note = String(body || '').replace(/^\s*\n/, '');
  let title = fm.titolo != null ? String(fm.titolo) : '';
  if (!title) { const h = note.match(/^#\s+(.+)\r?\n?/); if (h) { title = h[1].trim(); note = note.slice(h[0].length).replace(/^\s*\n/, ''); } }
  let sessions = [];
  if (Array.isArray(fm.sessioni)) {
    for (const s of fm.sessioni) {
      let a, b;
      if (Array.isArray(s)) [a, b] = s;
      else if (s && typeof s === 'object') { a = s.inizio; b = s.fine; }
      else [a, b] = String(s ?? '').split(/\s*(?:\/|→|–)\s*/);
      const x = parseTime(a); if (x == null) continue;
      const y = parseTime(b);
      sessions.push([x, y != null && y > x ? y : (b == null || b === '' ? null : x)]);
    }
  } else if (fm.fine != null && parseTime(fm.inizio) != null) {
    const x = parseTime(fm.inizio), y = parseTime(fm.fine); if (y > x) sessions = [[x, y]];
  }
  sessions.sort((p, q) => p[0] - q[0]);
  // al massimo una sessione aperta: l'ultima
  sessions = sessions.map((s, i) => (s[1] == null && i < sessions.length - 1 ? [s[0], sessions[i + 1][0]] : s));
  const at = parseTime(fm.inizio) ?? (sessions[0] && sessions[0][0]) ?? timeOfStamp(id) ?? Date.now();
  const e = { id, kind: 'entry', at, sessions, title, project: projectId(unlink(fm.progetto)), tags: list(fm.tag ?? fm.tags), note: note.replace(/\s+$/, '') };
  if (fm.ambito) e.ambito = String(fm.ambito).trim();
  const ph = parseHours(fm.pianificata); if (ph) e.planned = ph;
  // pianificazione su più giorni: ultimo giorno compreso (AAAA-MM-GG)
  if (fm.fino != null) { const f = fm.fino instanceof Date ? fm.fino.toISOString().slice(0, 10) : String(fm.fino).trim().slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(f)) e.until = f; }
  if (fm.tipo) e.tipo = String(fm.tipo).trim();
  // tutte le altre proprietà sono campi personalizzati (anche quelli aggiunti da altri programmi): si conservano
  if (fm.autore != null && String(fm.autore).trim()) e.author = String(fm.autore).trim().toLowerCase();
  e.fields = {}; for (const [k, v] of Object.entries(fm)) if (!ENTRY_KEYS.includes(k) && v !== null && v !== undefined) e.fields[k] = v instanceof Date ? localIso(v) : v;
  return { entry: e, extra: {} };
}
export function renderEntry(e, projectName, extra = {}) {
  const tot = e.sessions.reduce((s, [a, b]) => s + ((b ?? a) - a), 0);
  const fm = {
    inizio: localIso(e.at),
    sessioni: e.sessions.length ? e.sessions.map(([a, b]) => (b == null ? [localIso(a)] : [localIso(a), localIso(b)])) : undefined,
    durata: e.sessions.length && e.sessions.every(s => s[1] != null) ? fdur(tot) : undefined,
    titolo: e.title || undefined,
    progetto: projectName || undefined,
    tag: e.tags && e.tags.length ? e.tags : undefined,
    ambito: e.ambito || undefined,
    pianificata: e.planned ? fhours(e.planned) : undefined,
    fino: e.until || undefined,
    tipo: e.tipo || undefined,
    autore: e.author || undefined,
    ...Object.fromEntries(Object.entries(e.fields || {}).filter(([k]) => !ENTRY_KEYS.includes(k))),
    ...extra,
  };
  return writeMd(fm, e.note ? e.note + '\n' : '');
}

// ---------- configurazione (aika.md) ----------
export const DEFAULT_CONTEXTS = { completo: { hide: [] }, lavoro: { hide: ['privato'] } };
const CONFIG_BODY = '# Configurazione di Aika\n\nProgetti, regole, contesti, fasce protette e budget delle ore. Puoi modificare questo file anche a mano; qui sotto puoi annotare perché hai fatto certe scelte: Aika non tocca questo testo.\n';
export const PROJECT_KEYS = ['nome', 'commessa', 'committente', 'colore', 'ambito', 'archiviato', 'fasi'];
const dstr = v => v instanceof Date ? v.toISOString().slice(0, 10) : v != null && v !== '' ? String(v).trim() : '';
// fasi di un progetto: nome, periodo (dal/al, facoltativi), commessa e attività del WebTS (facoltative)
export const parsePhases = a => (Array.isArray(a) ? a : []).filter(f => f && f.nome != null && String(f.nome).trim()).map(f => ({ name: String(f.nome).trim(), from: dstr(f.dal), to: dstr(f.al), code: f.commessa != null ? String(f.commessa).trim() : '', act: f.attivita != null ? String(f.attivita).trim() : '' }));
export const renderPhases = ps => ps && ps.length ? ps.map(f => ({ nome: f.name, dal: f.from || undefined, al: f.to || undefined, commessa: f.code || undefined, attivita: f.act || undefined })) : undefined;
export const FIELD_TYPES = ['testo', 'numero', 'data', 'scelta', 'sì/no'];
const parseDefs = l => (Array.isArray(l) ? l : []).map(d => d && d.nome ? { name: String(d.nome).trim(), type: FIELD_TYPES.includes(d.tipo) ? d.tipo : 'testo', options: list(d.opzioni) } : null).filter(Boolean);
const renderDefs = l => (l || []).map(d => clean({ nome: d.name, tipo: d.type !== 'testo' ? d.type : undefined, opzioni: d.type === 'scelta' ? d.options : undefined }));
export function parseConfig(fm, body, newId) {
  const projects = [], slots = [];
  for (const p of Array.isArray(fm.progetti) ? fm.progetti : []) {
    if (!p || !p.nome) continue;
    const fields = {}; for (const [k, v] of Object.entries(p)) if (!PROJECT_KEYS.includes(k) && v !== null && v !== undefined) fields[k] = v;
    projects.push({ id: newId('p'), kind: 'project', name: String(p.nome).trim(), code: p.commessa != null ? String(p.commessa) : '', client: p.committente != null ? String(p.committente) : '', color: /^#[0-9a-f]{3,8}$/i.test(p.colore) ? p.colore : '', ambito: p.ambito ? String(p.ambito).trim() : 'lavoro', archived: !!p.archiviato, fields, ...(Array.isArray(p.fasi) && p.fasi.length ? { phases: parsePhases(p.fasi) } : {}) });
  }
  const byName = n => { const p = projects.find(x => x.name.toLowerCase() === String(n || '').toLowerCase()); return p ? p.id : ''; };
  (Array.isArray(fm.fasce_protette) ? fm.fasce_protette : []).forEach(s => {
    if (!s) return;
    const days = list(s.giorni).map(g => GIORNI.indexOf(g.toLowerCase().slice(0, 3))).filter(i => i >= 0);
    const all = !!s.tutto_il_giorno;
    slots.push({ id: newId('sl'), kind: 'slot', name: String(s.nome || 'Fascia'), days, from: all ? '00:00' : (hhmm(s.dalle) || '00:00'), to: all ? '00:00' : (hhmm(s.alle) || '00:00') });
  });
  const b = fm.budget || {}, goals = {};
  for (const g of Array.isArray(fm.obiettivi) ? fm.obiettivi : []) { const pid = byName(unlink(g && g.progetto)); if (pid && +g.ore > 0) goals[pid] = { h: +g.ore, t: g.tipo === 'tetto' ? 'max' : 'min' }; }
  const rules = (Array.isArray(fm.regole) ? fm.regole : []).map(r => r && r.se && r.allora && r.allora.ambito ? { project: r.se.progetto ? unlink(String(r.se.progetto)) : '', tag: r.se.tag ? String(r.se.tag).replace(/^#/, '') : '', field: r.se.campo ? String(r.se.campo) : '', value: r.se.valore != null ? String(r.se.valore) : '', ambito: String(r.allora.ambito).trim() } : null).filter(r => r && (r.project || r.tag || r.field));
  const defs = { project: parseDefs(fm.campi && fm.campi.progetti), entry: parseDefs(fm.campi && fm.campi.entry) };
  let contexts = null;
  if (fm.contesti && typeof fm.contesti === 'object') { contexts = {}; for (const [k, v] of Object.entries(fm.contesti)) contexts[k] = { hide: list(v && v.nascondi), vaults: list(v && v.vault), clients: list(v && v.committenti), projects: list(v && v.progetti) }; }
  // viste salvate del diario: filtri con nomi leggibili (progetti per nome, temi senza #)
  const views = (Array.isArray(fm.viste) ? fm.viste : []).map(v => {
    if (!v || !v.nome) return null;
    const f = v.filtri || {};
    return { name: String(v.nome), f: { q: f.testo ? String(f.testo) : '', projects: list(f.progetti).map(n => byName(n) || n), themes: list(f.temi).map(t => t.toLowerCase()), ambito: f.ambito ? String(f.ambito) : '', per: f.periodo ? String(f.periodo) : 'tutto', from: f.dal ? String(f.dal) : '', to: f.al ? String(f.al) : '', solo: f.solo ? String(f.solo) : '', fields: f.campi && typeof f.campi === 'object' ? Object.entries(f.campi).map(([k, v]) => ({ k, v: String(v) })) : [] } };
  }).filter(Boolean);
  // colori dei blocchi quando si colora per committente, ambito o tag (per progetto vale colore del progetto)
  const COLK = { committenti: 'client', ambiti: 'ambito', tag: 'tag' }, colors = { client: {}, ambito: {}, tag: {} };
  if (fm.colori && typeof fm.colori === 'object') for (const [k, d] of Object.entries(COLK)) { const m = fm.colori[k]; if (m && typeof m === 'object') for (const [n, c] of Object.entries(m)) if (/^#[0-9a-f]{3,8}$/i.test(String(c))) colors[d][String(n)] = String(c); }
  // riepilogo per Claude: un file con tutte le voci, aggiornato da Aika (gli ambiti esclusi non ci finiscono)
  // regole del plumber: schema (espressione regolare) → cerca nel diario oppure apri un link ($0 = testo trovato, $1… = gruppi)
  const plumb = (Array.isArray(fm.plumber) ? fm.plumber : []).map(r => r && typeof r === 'object' ? { name: String(r.nome || ''), re: String(r.schema || ''), act: r.azione === 'link' ? 'link' : 'cerca', url: String(r.link || '') } : null)
    .filter(r => r && r.re).map(r => { try { new RegExp(r.re, 'u'); } catch (e) { r.bad = true; } return r; }); // una regola rotta resta nel file ma non si usa
  // report Prisma (WebTS): righe commessa/attività con i progetti Aika che vi confluiscono, riga di completamento
  const rp = fm.report_prisma && typeof fm.report_prisma === 'object' ? fm.report_prisma : null, rpf = rp && rp.completamento && typeof rp.completamento === 'object' ? rp.completamento : null;
  const prisma = { person: rp && rp.persona ? String(rp.persona) : '', round: rp && ['ora', 'mezz', 'no'].includes(rp.arrotonda) ? rp.arrotonda : 'ora',
    rows: rp && Array.isArray(rp.righe) ? rp.righe.filter(r => r && (r.commessa || r.attivita || (r.progetti && String(r.progetti).trim()))).map(r => ({ commessa: String(r.commessa || ''), attivita: String(r.attivita || ''), projects: list(r.progetti).map(unlink) })) : [],
    fill: rpf ? { commessa: String(rpf.commessa || ''), attivita: String(rpf.attivita || ''), ore: +rpf.ore_giorno || 0 } : null };
  // report foglio ore UT: persona (= nome del foglio), committente da includere, abbinamenti progetto Aika → progetto/fase/attività UT, elenchi
  const ru = fm.report_ut && typeof fm.report_ut === 'object' ? fm.report_ut : null;
  const ut = ru ? { person: ru.persona ? String(ru.persona) : '', client: ru.committente != null ? String(ru.committente) : 'Il Prisma', round: ['ora', 'mezz', 'no'].includes(ru.arrotonda) ? ru.arrotonda : 'ora',
    map: Object.fromEntries((Array.isArray(ru.progetti) ? ru.progetti : []).filter(r => r && r.nome).map(r => [String(unlink(r.nome)), { ut: String(r.ut || ''), fase: String(r.fase || ''), attivita: String(r.attivita || '') }])),
    commesse: list(ru.commesse), fasi: list(ru.fasi), attivita: list(ru.attivita) } : null;
  const rc = fm.riepilogo_claude && typeof fm.riepilogo_claude === 'object' ? fm.riepilogo_claude : null;
  const summary = { on: !!(rc && rc.attivo), hide: rc && Array.isArray(rc.escludi) ? rc.escludi.map(String) : [] };
  // vault di team: nome del team e membri con il loro ruolo (amministratore, membro, lettore)
  const ROLES = ['amministratore', 'membro', 'lettore'];
  const team = fm.team != null && String(fm.team).trim() ? String(fm.team).trim() : '';
  const members = Array.isArray(fm.membri) ? fm.membri.filter(m => m && typeof m === 'object' && (m.email || m.sigla)).map(m => ({ name: String(m.nome || '').trim(), sigla: String(m.sigla || '').trim().toLowerCase(), email: String(m.email || '').trim().toLowerCase(), role: ROLES.includes(String(m.ruolo || '').toLowerCase()) ? String(m.ruolo).toLowerCase() : 'membro' })) : [];
  const extra = { ...fm }; ['tipo', 'progetti', 'campi', 'budget', 'obiettivi', 'fasce_protette', 'regole', 'contesti', 'viste', 'colori', 'riepilogo_claude', 'team', 'membri', 'plumber', 'cartelle', 'report_prisma', 'report_ut'].forEach(k => delete extra[k]);
  const settings = { id: 'settings', kind: 'settings', cap: b.tetto_lavoro != null ? +b.tetto_lavoro || 0 : 35, awake: +b.ore_sveglie_giorno || 17, goals, rules, contexts: contexts || { ...DEFAULT_CONTEXTS }, views, defs, colors, summary, team, members, plumb, prisma, ...(ut ? { ut } : {}), folders: fm.cartelle === 'anno-mese' };
  return { projects, slots, settings, body, extra };
}
export function renderConfig(docs, body, extra = {}) {
  const all = Object.values(docs);
  const projects = all.filter(o => o.kind === 'project').sort((a, b) => a.name.localeCompare(b.name));
  const name = id => { const p = docs[id]; return p && p.kind === 'project' ? p.name : ''; };
  const st = docs.settings || { cap: 35, awake: 17, goals: {}, rules: [], contexts: DEFAULT_CONTEXTS };
  const fm = {
    tipo: 'configurazione',
    progetti: projects.map(p => ({ nome: p.name, commessa: p.code || undefined, committente: p.client || undefined, ...Object.fromEntries(Object.entries(p.fields || {}).filter(([k]) => !PROJECT_KEYS.includes(k))), colore: p.color || undefined, ambito: p.ambito && p.ambito !== 'lavoro' ? p.ambito : undefined, archiviato: p.archived || undefined, fasi: renderPhases(p.phases) })),
    campi: (st.defs && (st.defs.project.length || st.defs.entry.length)) ? clean({ progetti: renderDefs(st.defs.project), entry: renderDefs(st.defs.entry) }) : undefined,
    regole: (st.rules || []).map(r => ({ se: clean({ progetto: r.project || undefined, tag: r.tag || undefined, campo: r.field || undefined, valore: r.field ? r.value : undefined }), allora: { ambito: r.ambito } })),
    contesti: Object.fromEntries(Object.entries(st.contexts || DEFAULT_CONTEXTS).map(([k, v]) => [k, clean({ nascondi: v.hide && v.hide.length ? v.hide : undefined, vault: v.vaults && v.vaults.length ? v.vaults : undefined, committenti: v.clients && v.clients.length ? v.clients : undefined, progetti: v.projects && v.projects.length ? v.projects : undefined })])),
    budget: { tetto_lavoro: st.cap, ore_sveglie_giorno: st.awake },
    obiettivi: Object.entries(st.goals || {}).filter(([pid, g]) => name(pid) && +g.h > 0).map(([pid, g]) => ({ progetto: name(pid), ore: +g.h, tipo: g.t === 'max' ? 'tetto' : 'minimo' })),
    viste: (st.views || []).map(v => ({ nome: v.name, filtri: clean({ testo: v.f.q || undefined, progetti: (v.f.projects || []).map(id => name(id) || id), temi: v.f.themes || [], ambito: v.f.ambito || undefined, periodo: v.f.per && v.f.per !== 'tutto' ? v.f.per : undefined, dal: v.f.per === 'custom' ? v.f.from || undefined : undefined, al: v.f.per === 'custom' ? v.f.to || undefined : undefined, solo: v.f.solo || undefined, campi: (v.f.fields || []).length ? Object.fromEntries(v.f.fields.map(x => [x.k, x.v])) : undefined }) })),
    colori: (() => { const c = st.colors || {}, o = clean({ committenti: c.client && Object.keys(c.client).length ? c.client : undefined, ambiti: c.ambito && Object.keys(c.ambito).length ? c.ambito : undefined, tag: c.tag && Object.keys(c.tag).length ? c.tag : undefined }); return Object.keys(o).length ? o : undefined; })(),
    plumber: st.plumb && st.plumb.length ? st.plumb.map(r => clean({ nome: r.name || undefined, schema: r.re, azione: r.act === 'link' ? 'link' : 'cerca', link: r.act === 'link' && r.url ? r.url : undefined })) : undefined,
    team: st.team || undefined,
    membri: st.members && st.members.length ? st.members.map(m => clean({ nome: m.name || undefined, sigla: m.sigla || undefined, email: m.email || undefined, ruolo: m.role || 'membro' })) : undefined,
    cartelle: st.folders ? 'anno-mese' : undefined,
    report_prisma: st.prisma && (st.prisma.rows.length || st.prisma.fill || st.prisma.person) ? clean({ persona: st.prisma.person || undefined, arrotonda: st.prisma.round && st.prisma.round !== 'ora' ? st.prisma.round : undefined, righe: st.prisma.rows.map(r => clean({ commessa: r.commessa || undefined, attivita: r.attivita || undefined, progetti: r.projects && r.projects.length ? r.projects : undefined })), completamento: st.prisma.fill ? clean({ commessa: st.prisma.fill.commessa || undefined, attivita: st.prisma.fill.attivita || undefined, ore_giorno: +st.prisma.fill.ore || undefined }) : undefined }) : undefined,
    report_ut: st.ut ? clean({ persona: st.ut.person || undefined, committente: st.ut.client != null && st.ut.client !== 'Il Prisma' ? st.ut.client : undefined, arrotonda: st.ut.round && st.ut.round !== 'ora' ? st.ut.round : undefined,
      progetti: Object.keys(st.ut.map || {}).length ? Object.entries(st.ut.map).map(([nome, m]) => clean({ nome, ut: m.ut || undefined, fase: m.fase || undefined, attivita: m.attivita || undefined })) : undefined,
      commesse: st.ut.commesse && st.ut.commesse.length ? st.ut.commesse : undefined, fasi: st.ut.fasi && st.ut.fasi.length ? st.ut.fasi : undefined, attivita: st.ut.attivita && st.ut.attivita.length ? st.ut.attivita : undefined }) : undefined,
    riepilogo_claude: st.summary && (st.summary.on || (st.summary.hide || []).length) ? { attivo: !!st.summary.on, escludi: st.summary.hide || [] } : undefined,
    fasce_protette: all.filter(o => o.kind === 'slot').map(s => (s.from === s.to ? { nome: s.name, giorni: s.days.map(i => GIORNI[i]), tutto_il_giorno: true } : { nome: s.name, giorni: s.days.map(i => GIORNI[i]), dalle: s.from, alle: s.to })),
    ...extra,
  };
  return writeMd(fm, body ?? CONFIG_BODY);
}
