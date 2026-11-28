// Aika — strato dei file.
// Il vault è una cartella di file di testo: è la fonte di verità.
// In memoria l'app lavora su `docs` (id -> oggetto); questo modulo
// legge i file in `docs` e riscrive i file quando `docs` cambia.
import YAML from 'yaml';

export const GIORNI = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
const pad = n => String(n).padStart(2, '0');
export const dkey = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const localIso = t => { const d = new Date(t); return `${dkey(t)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const hm = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const fdur = ms => { const m = Math.max(0, Math.round(ms / 60000)); return Math.floor(m / 60) + 'h' + pad(m % 60); };
const fromKey = k => { const [y, m, d] = String(k).split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const monday = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const parseTime = v => {
  if (v == null || v === '') return null;
  if (v instanceof Date) return v.getTime();
  const s = String(v).trim().replace(' ', 'T');
  const t = new Date(/T\d\d:\d\d$/.test(s) ? s + ':00' : s).getTime();
  return isNaN(t) ? null : t;
};
const hhmm = v => { const m = String(v ?? '').match(/^(\d{1,2}):(\d{2})/); return m ? pad(+m[1]) + ':' + m[2] : null; };
export const safeName = s => String(s || '').replace(/[\\/:*?"<>|#^[\]\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
const link = n => (n ? `[[${n}]]` : undefined);
export const unlink = v => {
  if (typeof v !== 'string') return '';
  const m = v.match(/^\s*\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]\s*$/);
  return (m ? m[1] : v).trim();
};
const clean = o => {
  if (Array.isArray(o)) return o.map(clean);
  if (o && typeof o === 'object') {
    const r = {};
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') r[k] = clean(v);
    return r;
  }
  return o;
};
const uid = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const baseName = p => p.split('/').pop();
const stem = p => baseName(p).replace(/\.[^.]+$/, '');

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
export function writeMd(fm, body) {
  const doc = new YAML.Document(clean(fm));
  YAML.visit(doc, { Pair(_, pair) { if (YAML.isScalar(pair.key) && ['giorni', 'tags'].includes(pair.key.value) && YAML.isSeq(pair.value)) pair.value.flow = true; } });
  const y = doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd();
  return `---\n${y}\n---\n${body || ''}`;
}

const KNOWN = {
  voce: ['tipo', 'id', 'lavoro', 'inizio', 'fine', 'durata', 'in_corso', 'pianificazione'],
  lavoro: ['tipo', 'id', 'commessa', 'colore', 'sfera', 'archiviato'],
  giornata: ['tipo', 'data', 'chiusa_alle'],
};
const extraOf = (fm, kind) => { const r = {}; for (const [k, v] of Object.entries(fm)) if (!KNOWN[kind].includes(k)) r[k] = v; return r; };

const SETTINGS_BODY = '# Impostazioni di Aika\n\nQui sotto puoi annotare perché hai scelto queste regole: Aika non tocca questo testo.\n';
const PAL = ['#2f6fde', '#d9480f', '#2b8a3e', '#ae3ec9', '#0c8599', '#c92a2a', '#5c940d', '#1864ab', '#e67700', '#495057'];

// ---------- accesso ai file (File System Access API: cartella o archivio del browser) ----------
async function dirOf(root, path, create) {
  const parts = path.split('/'); parts.pop();
  let d = root;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create });
  return d;
}
export async function walk(root, prefix = '', out = []) {
  for await (const [name, h] of root.entries()) {
    if (name.startsWith('.') || name === 'node_modules') continue;
    const p = prefix ? prefix + '/' + name : name;
    if (h.kind === 'directory') await walk(h, p, out);
    else out.push({ path: p, handle: h });
  }
  return out;
}
async function writeFile(root, path, data) {
  const d = await dirOf(root, path, true);
  const fh = await d.getFileHandle(baseName(path), { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
  return (await fh.getFile()).lastModified;
}
async function removeFile(root, path) {
  try { const d = await dirOf(root, path, false); await d.removeEntry(baseName(path)); } catch (e) { /* già assente */ }
}
async function readFile(root, path) {
  const d = await dirOf(root, path, false);
  return (await d.getFileHandle(baseName(path))).getFile();
}

const ASSET = /\.(svg|webp|png|jpe?g|gif|pdf)$/i;
// copie in conflitto create da Dropbox, OneDrive, Google Drive, Syncthing: non si leggono come dati
export const CONFLICT = /\((?:[^)]*conflicted copy[^)]*|[^)]*copia in conflitto[^)]*)\)|\.sync-conflict-|-conflict-\d|\(Case Conflict\)/i;

export class Vault {
  constructor(root, docs) {
    this.root = root;
    this.docs = docs;          // oggetto condiviso con l'interfaccia
    this.files = new Map();    // path -> { mod, unit }
    this.unitPath = new Map(); // unit -> path
    this.extra = new Map();    // unit -> proprietà frontmatter non gestite (si conservano)
    this.bodies = new Map();   // unit -> testo libero da conservare (lavori, impostazioni)
    this.assets = new Map();   // nome file -> path (schizzi, immagini)
    this.planWeek = new Map(); // id pianificazione -> lunedì
    this.projName = new Map(); // id lavoro -> ultimo nome scritto
    this.dirty = new Set();
    this.timer = null;
    this.busy = Promise.resolve();
    this.onChange = null;      // chiamata dopo modifiche esterne
    this.onError = null;
    this.onSaved = null;
    this.conflicts = [];       // percorsi delle copie in conflitto trovate
  }

  // ---------- lettura ----------
  async load() {
    const list = await walk(this.root);
    const parsed = [];
    this.assets.clear();
    this.conflicts = list.filter(f => CONFLICT.test(baseName(f.path))).map(f => f.path);
    for (const f of list) {
      if (CONFLICT.test(baseName(f.path))) continue;
      if (ASSET.test(f.path)) { this.assets.set(baseName(f.path), f.path); continue; }
      if (!/\.md$/i.test(f.path)) continue;
      const file = await f.handle.getFile();
      parsed.push({ path: f.path, mod: file.lastModified, ...parseMd(await file.text()) });
    }
    for (const k of Object.keys(this.docs)) delete this.docs[k];
    this.files.clear(); this.unitPath.clear(); this.extra.clear(); this.bodies.clear(); this.planWeek.clear(); this.projName.clear();
    const order = p => ({ lavoro: 0, impostazioni: 2, planner: 2 })[this.kindOf(p)] ?? 1;
    parsed.sort((a, b) => order(a) - order(b));
    for (const p of parsed) this.ingest(p);
    if (!this.docs.settings) this.docs.settings = { id: 'settings', kind: 'settings', cap: 35, awake: 17, goals: {} };
  }

  kindOf({ path, fm }) {
    const t = String(fm.tipo || '').toLowerCase();
    if (['voce', 'lavoro', 'giornata', 'planner', 'impostazioni'].includes(t)) return t;
    if (path === 'Impostazioni.md') return 'impostazioni';
    if (path.startsWith('Lavori/')) return 'lavoro';
    if (path.startsWith('Voci/')) return 'voce';
    if (path.startsWith('Diario/')) return 'giornata';
    if (path.startsWith('Planner/')) return 'planner';
    return null; // note libere dell'utente: si lasciano stare
  }

  projectByName(name, create) {
    if (!name) return '';
    const n = name.toLowerCase();
    const p = Object.values(this.docs).find(o => o.kind === 'project' && String(o.name).toLowerCase() === n);
    if (p) return p.id;
    if (!create) return '';
    const id = uid('p');
    const count = Object.values(this.docs).filter(o => o.kind === 'project').length;
    this.docs[id] = { id, kind: 'project', name, code: '', color: PAL[count % PAL.length], sphere: 'lavoro' };
    this.mark('p:' + id);
    return id;
  }

  ingest({ path, mod, fm, body }) {
    const kind = this.kindOf({ path, fm });
    if (!kind) return;
    let unit;
    if (kind === 'lavoro') {
      const id = String(fm.id || uid('p'));
      unit = 'p:' + id;
      const name = stem(path);
      this.docs[id] = { id, kind: 'project', name, code: fm.commessa != null ? String(fm.commessa) : '', color: /^#[0-9a-f]{3,8}$/i.test(fm.colore) ? fm.colore : PAL[0], sphere: fm.sfera === 'personale' ? 'personale' : 'lavoro', archived: !!fm.archiviato };
      this.projName.set(id, name);
      this.bodies.set(unit, body);
      this.extra.set(unit, extraOf(fm, 'lavoro'));
      if (!fm.id) this.mark(unit);
    } else if (kind === 'voce') {
      const id = String(fm.id || uid('e'));
      unit = 'e:' + id;
      const start = parseTime(fm.inizio);
      if (start == null) return;
      let title = '', note = body.replace(/^\s*\n/, '');
      const h = note.match(/^#\s+(.+)\r?\n?/);
      if (h) { title = h[1].trim(); note = note.slice(h[0].length).replace(/^\s*\n/, ''); }
      else title = stem(path).replace(/^\d{4}-\d\d-\d\d \d{4}\s*/, '');
      const end = fm.in_corso ? null : parseTime(fm.fine);
      const e = { id, kind: 'entry', project: this.projectByName(unlink(fm.lavoro), true), title, start, end: end && end > start ? end : (fm.in_corso ? null : start), note: note.replace(/\s+$/, '') };
      if (fm.pianificazione) e.plan = String(fm.pianificazione);
      this.docs[id] = e;
      this.extra.set(unit, extraOf(fm, 'voce'));
      if (!fm.id) this.mark(unit);
    } else if (kind === 'giornata') {
      const date = /^\d{4}-\d\d-\d\d$/.test(String(fm.data)) ? String(fm.data) : (stem(path).match(/\d{4}-\d\d-\d\d/) || [])[0];
      if (!date) return;
      const id = 'c_' + date;
      unit = 'c:' + id;
      const t = hhmm(fm.chiusa_alle);
      this.docs[id] = { id, kind: 'close', date, text: body.replace(/^\s*\n/, '').replace(/\s+$/, ''), at: t ? new Date(date + 'T' + t + ':00').getTime() : mod };
      this.extra.set(unit, extraOf(fm, 'giornata'));
    } else if (kind === 'planner') {
      const wk = String(fm.settimana || (stem(path).match(/\d{4}-\d\d-\d\d/) || [])[0] || '');
      if (!wk) return;
      unit = 'w:' + wk;
      for (const v of Array.isArray(fm.voci) ? fm.voci : []) {
        if (!v || !/^\d{4}-\d\d-\d\d$/.test(String(v.data))) continue;
        const id = String(v.id || uid('pl'));
        this.docs[id] = { id, kind: 'plan', date: String(v.data), project: this.projectByName(unlink(v.lavoro), true), hours: Math.max(0, +v.ore || 0), title: v.cosa != null ? String(v.cosa) : '' };
        this.planWeek.set(id, dkey(monday(fromKey(v.data))));
        if (!v.id) this.mark(unit);
      }
    } else if (kind === 'impostazioni') {
      unit = 's';
      const b = fm.budget || {};
      const goals = {};
      for (const g of Array.isArray(fm.obiettivi) ? fm.obiettivi : []) {
        const pid = this.projectByName(unlink(g && g.lavoro), true);
        if (pid && +g.ore > 0) goals[pid] = { h: +g.ore, t: g.tipo === 'tetto' || g.tipo === 'max' ? 'max' : 'min' };
      }
      this.docs.settings = { id: 'settings', kind: 'settings', cap: b.tetto_lavoro != null ? +b.tetto_lavoro || 0 : 35, awake: +b.ore_sveglie_giorno || 17, goals };
      (Array.isArray(fm.fasce_protette) ? fm.fasce_protette : []).forEach((s, i) => {
        if (!s) return;
        const days = (Array.isArray(s.giorni) ? s.giorni : String(s.giorni || '').split(/[\s,]+/)).map(g => GIORNI.indexOf(String(g).toLowerCase().slice(0, 3))).filter(i => i >= 0);
        const all = !!s.tutto_il_giorno;
        const id = 'sl_' + i + '_' + safeName(s.nome || 'fascia').replace(/\s/g, '-');
        this.docs[id] = { id, kind: 'slot', name: String(s.nome || 'Fascia'), days, from: all ? '00:00' : (hhmm(s.dalle) || '00:00'), to: all ? '00:00' : (hhmm(s.alle) || '00:00') };
      });
      this.bodies.set(unit, body);
      const ex = { ...fm }; ['tipo', 'budget', 'obiettivi', 'fasce_protette'].forEach(k => delete ex[k]);
      this.extra.set(unit, ex);
    }
    this.files.set(path, { mod, unit });
    this.unitPath.set(unit, path);
  }

  // ---------- da documento a file ----------
  unitOf(o) {
    if (o.kind === 'project') return 'p:' + o.id;
    if (o.kind === 'entry') return 'e:' + o.id;
    if (o.kind === 'close') return 'c:' + o.id;
    if (o.kind === 'plan') return 'w:' + dkey(monday(fromKey(o.date)));
    if (o.kind === 'slot' || o.kind === 'settings') return 's';
    return null;
  }
  name(pid) { const p = this.docs[pid]; return p && p.kind === 'project' ? p.name : ''; }

  render(unit) {
    const [k, id] = [unit.slice(0, 1), unit.slice(2)];
    const ex = this.extra.get(unit) || {};
    if (k === 'p') {
      const p = this.docs[id]; if (!p) return null;
      return { path: `Lavori/${safeName(p.name) || 'Lavoro'}.md`, text: writeMd({ tipo: 'lavoro', id: p.id, commessa: p.code, colore: p.color, sfera: p.sphere || 'lavoro', archiviato: p.archived || undefined, ...ex }, this.bodies.get(unit) ?? `\n# ${p.name}\n\n` ) };
    }
    if (k === 'e') {
      const e = this.docs[id]; if (!e) return null;
      const d = new Date(e.start), y = d.getFullYear(), m = pad(d.getMonth() + 1);
      const path = `Voci/${y}/${m}/${dkey(e.start)} ${pad(d.getHours())}${pad(d.getMinutes())} ${safeName(e.title) || 'Voce'}.md`;
      const fm = { tipo: 'voce', id: e.id, lavoro: link(this.name(e.project)), inizio: localIso(e.start), fine: e.end ? localIso(e.end) : undefined, durata: e.end ? fdur(e.end - e.start) : undefined, in_corso: e.end ? undefined : true, pianificazione: e.plan, ...ex };
      return { path, text: writeMd(fm, `# ${e.title || 'Senza titolo'}\n${e.note ? '\n' + e.note + '\n' : ''}`) };
    }
    if (k === 'c') {
      const c = this.docs[id]; if (!c) return null;
      return { path: `Diario/${c.date}.md`, text: writeMd({ tipo: 'giornata', data: c.date, chiusa_alle: c.at ? hm(c.at) : undefined, ...ex }, (c.text || '') + '\n') };
    }
    if (k === 'w') {
      const wk = id, a = fromKey(wk), b = a + 7 * 864e5;
      const ps = Object.values(this.docs).filter(o => o.kind === 'plan' && fromKey(o.date) >= a && fromKey(o.date) < b).sort((x, z) => x.date.localeCompare(z.date));
      if (!ps.length) return { path: this.unitPath.get(unit) || `Planner/Settimana ${wk}.md`, text: null };
      let body = `# Settimana del ${new Date(a).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}\n`;
      let last = '';
      for (const p of ps) {
        if (p.date !== last) { body += `\n## ${new Date(fromKey(p.date)).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'short' })}\n`; last = p.date; }
        body += `- ${fdur(p.hours * 36e5)} ${this.name(p.project) ? '[[' + this.name(p.project) + ']]' : 'senza lavoro'}${p.title ? ' — ' + p.title : ''}\n`;
      }
      const voci = ps.map(p => clean({ id: p.id, data: p.date, lavoro: link(this.name(p.project)), ore: p.hours, cosa: p.title }));
      return { path: `Planner/Settimana ${wk}.md`, text: writeMd({ tipo: 'planner', settimana: wk, voci }, body) };
    }
    if (k === 's') {
      const st = this.docs.settings || { cap: 35, awake: 17, goals: {} };
      const obiettivi = Object.entries(st.goals || {}).filter(([pid, g]) => this.name(pid) && +g.h > 0).map(([pid, g]) => ({ lavoro: link(this.name(pid)), ore: +g.h, tipo: g.t === 'max' ? 'tetto' : 'minimo' }));
      const fasce = Object.values(this.docs).filter(o => o.kind === 'slot').map(s => s.from === s.to
        ? { nome: s.name, giorni: s.days.map(i => GIORNI[i]), tutto_il_giorno: true }
        : { nome: s.name, giorni: s.days.map(i => GIORNI[i]), dalle: s.from, alle: s.to });
      const ex2 = this.extra.get(unit) || {};
      return { path: 'Impostazioni.md', text: writeMd({ tipo: 'impostazioni', budget: { tetto_lavoro: st.cap, ore_sveglie_giorno: st.awake }, obiettivi: obiettivi.length ? obiettivi : undefined, fasce_protette: fasce.length ? fasce : undefined, ...ex2 }, this.bodies.get(unit) ?? SETTINGS_BODY) };
    }
    return null;
  }

  // ---------- scrittura ----------
  mark(unit) { if (unit) this.dirty.add(unit); this.schedule(); }
  schedule() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 400); }

  // da chiamare dopo aver aggiornato docs[o.id]
  save(o, prev) {
    const u = this.unitOf(o);
    this.mark(u);
    if (o.kind === 'plan') {
      const old = this.planWeek.get(o.id);
      if (old) this.mark('w:' + old);
      this.planWeek.set(o.id, dkey(monday(fromKey(o.date))));
    }
    if (o.kind === 'project') {
      const was = this.projName.get(o.id);
      if (was !== undefined && was !== o.name) this.cascade(o.id);
    }
  }
  // da chiamare dopo aver tolto o da docs
  remove(o) {
    if (o.kind === 'plan') { const w = this.planWeek.get(o.id); this.planWeek.delete(o.id); this.mark('w:' + (w || dkey(monday(fromKey(o.date))))); return; }
    if (o.kind === 'project') this.cascade(o.id);
    this.mark(this.unitOf(o));
  }
  // un lavoro rinominato o eliminato: riscrivi i file che lo citano
  cascade(pid) {
    for (const o of Object.values(this.docs)) {
      if (o.kind === 'entry' && o.project === pid) this.dirty.add('e:' + o.id);
      if (o.kind === 'plan' && o.project === pid) this.dirty.add(this.unitOf(o));
    }
    this.dirty.add('s');
  }
  saveAll() {
    for (const o of Object.values(this.docs)) { const u = this.unitOf(o); if (u) this.dirty.add(u); if (o.kind === 'plan') this.planWeek.set(o.id, dkey(monday(fromKey(o.date)))); }
    this.dirty.add('s');
    return this.flush();
  }

  flush() {
    clearTimeout(this.timer);
    this.busy = this.busy.then(() => this._flush()).catch(e => { this.onError && this.onError(e); });
    return this.busy;
  }
  async _flush() {
    const units = [...this.dirty]; this.dirty.clear();
    for (const unit of units) {
      const r = this.render(unit);
      const old = this.unitPath.get(unit);
      if (!r || r.text === null) {
        if (old) { await removeFile(this.root, old); this.files.delete(old); this.unitPath.delete(unit); }
        if (unit.startsWith('p:')) this.projName.delete(unit.slice(2));
        continue;
      }
      let path = r.path;
      const owner = this.files.get(path);
      if (owner && owner.unit !== unit) { let i = 2; const base = path.replace(/\.md$/, ''); while (this.files.has(`${base} (${i}).md`) && this.files.get(`${base} (${i}).md`).unit !== unit) i++; path = `${base} (${i}).md`; }
      const mod = await writeFile(this.root, path, r.text);
      this.files.set(path, { mod, unit });
      this.unitPath.set(unit, path);
      if (old && old !== path) { await removeFile(this.root, old); this.files.delete(old); }
      if (unit.startsWith('p:')) { const p = this.docs[unit.slice(2)]; if (p) this.projName.set(p.id, p.name); }
    }
    this.onSaved && this.onSaved();
  }

  // ---------- modifiche fatte fuori da Aika (Obsidian, sync) ----------
  async rescan() {
    await this.busy;
    if (this.dirty.size) return false;
    const list = await walk(this.root);
    const seen = new Set();
    let changed = false;
    const conf = list.filter(f => CONFLICT.test(baseName(f.path))).map(f => f.path);
    if (conf.join() !== this.conflicts.join()) { this.conflicts = conf; changed = true; }
    for (const f of list) {
      if (CONFLICT.test(baseName(f.path))) continue;
      if (ASSET.test(f.path)) { if (!this.assets.has(baseName(f.path))) { this.assets.set(baseName(f.path), f.path); } continue; }
      if (!/\.md$/i.test(f.path)) continue;
      seen.add(f.path);
      const file = await f.handle.getFile();
      const known = this.files.get(f.path);
      if (known && known.mod === file.lastModified) continue;
      const p = { path: f.path, mod: file.lastModified, ...parseMd(await file.text()) };
      if (!known && !this.kindOf(p)) continue;
      if (known) this.dropUnit(known.unit);
      this.ingest(p);
      changed = true;
    }
    for (const [path, info] of [...this.files]) if (!seen.has(path)) { this.dropUnit(info.unit); this.files.delete(path); this.unitPath.delete(info.unit); changed = true; }
    if (changed && this.onChange) this.onChange();
    return changed;
  }
  dropUnit(unit) {
    const k = unit.slice(0, 1), id = unit.slice(2);
    if (k === 'p' || k === 'e' || k === 'c') delete this.docs[id];
    if (k === 'w') for (const o of Object.values(this.docs)) if (o.kind === 'plan' && this.planWeek.get(o.id) === id) { delete this.docs[o.id]; this.planWeek.delete(o.id); }
    if (k === 's') for (const o of Object.values(this.docs)) if (o.kind === 'slot') delete this.docs[o.id];
  }

  // ---------- schizzi e immagini ----------
  async writeAsset(path, data) {
    await this.busy;
    await writeFile(this.root, path, data);
    this.assets.set(baseName(path), path);
    return baseName(path);
  }
  async readAsset(name) { const p = this.assets.get(name); if (!p) return null; try { return await readFile(this.root, p); } catch (e) { return null; } }
  assetPath(name) { return this.assets.get(name) || null; }

  // ---------- esporta / importa ----------
  async allFiles() {
    await this.flush();
    const list = await walk(this.root), out = [];
    for (const f of list) out.push({ path: f.path, data: new Uint8Array(await (await f.handle.getFile()).arrayBuffer()) });
    return out;
  }
  async importFiles(files) { // [{path, data}]
    await this.flush();
    for (const f of files) if (f.path && !f.path.split('/').some(s => s.startsWith('.') || s === '..')) await writeFile(this.root, f.path, f.data);
    await this.load();
  }
  // dal backup JSON della prima versione di Aika (artefatto)
  importBackup(arr) {
    let n = 0;
    for (const o of arr) {
      if (!o || typeof o.id !== 'string' || !['project', 'entry', 'plan', 'slot', 'settings', 'close'].includes(o.kind)) continue;
      if (o.kind === 'slot' && !Array.isArray(o.days)) continue;
      const c = { ...o }; delete c.sample;
      this.docs[c.id] = c; n++;
    }
    for (const o of Object.values(this.docs)) if (o.kind === 'project') this.projName.set(o.id, o.name);
    this.saveAll();
    return n;
  }
}
