// Aika — strato dei file.
// Il vault è una cartella piatta di file di testo ed è la fonte di verità:
//   YYMMDD-HHMMSS.md  una entry (appunto, tempo, pianificazione, chiusura della giornata)
//   aika.md           configurazione: progetti, regole, contesti, fasce protette, budget
// In memoria l'app lavora su `docs` (id -> oggetto); questo modulo legge i file in
// `docs` e riscrive i file quando `docs` cambia.
import { parseMd, parseEntry, renderEntry, parseConfig, renderConfig, stampOf, ENTRY_RE, CONFIG, DEFAULT_CONTEXTS, entryDir, MONTH_DIR } from './format.js';
import { isLegacyPath, readLegacy, convertLegacy } from './legacy.js';
export { parseMd } from './format.js';
import { onTouch, touched, journal, jRead, jWrite, jDrop } from './touch.js';

const baseName = p => p.split('/').pop();
const PAL = ['#2f6fde', '#d9480f', '#2b8a3e', '#ae3ec9', '#0c8599', '#c92a2a', '#5c940d', '#1864ab', '#e67700', '#495057'];
let seq = 0;
const newId = p => p + '_' + Date.now().toString(36) + (++seq).toString(36) + Math.random().toString(36).slice(2, 5);
export const ARCHIVE = 'Archivio formato precedente';
const CACHE = '.aika-cache.json';
// due versioni dello stesso file .md sono «uguali» se hanno le stesse proprietà e lo stesso testo (ordine e spazi a parte)
export const normMd = t => { const { fm, body } = parseMd(t); return JSON.stringify(Object.keys(fm).sort().map(k => [k, fm[k]])) + '\n' + String(body || '').trim(); };

// copie in conflitto create da Dropbox, OneDrive, Google Drive, Syncthing: non si leggono come dati
export const CONFLICT = /\((?:[^)]*conflicted copy[^)]*|[^)]*copia in conflitto[^)]*)\)|\.sync-conflict-|-conflict-\d|\(Case Conflict\)/i;
const ASSET = /\.(svg|webp|png|jpe?g|gif|pdf)$/i;

// ---------- accesso ai file (File System Access API: cartella o archivio del browser) ----------
async function dirOf(root, path, create) { const parts = path.split('/'); parts.pop(); let d = root; for (const p of parts) d = await d.getDirectoryHandle(p, { create }); return d; }
// le sottocartelle (AAAA/AAAA-MM) si leggono in parallelo; l'ordine del risultato resta quello della cartella
export async function walk(root, prefix = '', out = []) {
  const items = [];
  for await (const [name, h] of root.entries()) {
    if (name.startsWith('.') || name === 'node_modules') continue;
    const p = prefix ? prefix + '/' + name : name;
    items.push(h.kind === 'directory' ? walk(h, p, []) : { path: p, handle: h });
  }
  for (const x of await Promise.all(items)) if (Array.isArray(x)) out.push(...x); else out.push(x);
  return out;
}
async function writeFile(root, path, data) {
  if (path !== CACHE) journal(root, path); // prima di scrivere: vedi touch.js
  const d = await dirOf(root, path, true);
  const fh = await d.getFileHandle(baseName(path), { create: true });
  const w = await fh.createWritable(); await w.write(data); await w.close();
  touched(root, path);
  return (await fh.getFile()).lastModified;
}
async function removeFile(root, path) { journal(root, path); try { const d = await dirOf(root, path, false); await d.removeEntry(baseName(path)); touched(root, path); } catch (e) { /* già assente */ } }
async function fileAt(root, path) { try { const d = await dirOf(root, path, false); return await d.getFileHandle(baseName(path)); } catch (e) { return null; } }
async function readFile(root, path) { const d = await dirOf(root, path, false); return (await d.getFileHandle(baseName(path))).getFile(); }

// una entry si trova nella radice (vault piatto) o in AAAA/AAAA-MM (vault per anno e mese)
const dirName = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
const isEntryPath = p => ENTRY_RE.test(baseName(p)) && (!p.includes('/') || MONTH_DIR.test(dirName(p)));
const idOf = p => baseName(p).replace(/\.md$/i, '');

export class Vault {
  constructor(root, docs) {
    this.root = root;
    this.docs = docs;          // oggetto condiviso con l'interfaccia
    this.files = new Map();    // path -> { mod }
    this.extra = new Map();    // id entry (o 'c') -> proprietà frontmatter non gestite (si conservano)
    this.configBody = null;    // testo libero di aika.md
    this.assets = new Map();   // nome file -> path (schizzi, immagini)
    this.where = new Map();    // id entry -> path (radice o AAAA/AAAA-MM)
    this.projName = new Map(); // id progetto -> nome scritto su disco
    this.dirty = new Set(); this.wgen = 0; this.wrote = new Map();
    // rilettura rapida (solo nel browser, la accende main.js): dopo una rilettura completa, per 2 minuti si rileggono
    // solo i file segnalati come toccati (touch.js); poi di nuovo tutto
    this.quickScan = false; this.fullAt = 0; this.touchedP = new Set();
    this.offTouch = onTouch((r, p) => { if (r === (root && root.name || '')) this.touchedP.add(p); });
    this.timer = null;
    this.busy = Promise.resolve();
    this.onChange = null; this.onError = null; this.onSaved = null;
    this.conflicts = [];
    this.converted = 0;        // file del formato precedente convertiti all'ultimo avvio
    this.vid = null;           // vault di team: id del vault (gli oggetti di altri vault in docs hanno o.vault)
    this.suffix = '';          // vault di team: sigla dell'autore nel nome dei file (261204-093000-ms.md)
  }
  // oggetti di questo vault: docs può contenere anche quelli di altri vault (marcati con o.vault)
  own() { return Object.values(this.docs).filter(o => o && (o.vault || null) === this.vid); }
  ownDocs() { const d = {}; for (const [k, o] of Object.entries(this.docs)) if (o && (o.vault || null) === this.vid) d[k] = o; return d; }

  // ---------- lettura ----------
  projectId(name, create = true) {
    if (!name) return '';
    const n = name.toLowerCase();
    if (!this.pidx) { this.pidx = new Map(); for (const o of this.own()) if (o.kind === 'project') this.pidx.set(o.name.toLowerCase(), o.id); }
    const found = this.pidx.get(n);
    if (found && this.docs[found] && this.docs[found].name.toLowerCase() === n) return found;
    const p = this.own().find(o => o.kind === 'project' && o.name.toLowerCase() === n);
    if (p) { this.pidx.set(n, p.id); return p.id; }
    if (!create) return '';
    const id = newId('p');
    const count = this.own().filter(o => o.kind === 'project').length;
    this.docs[id] = { id, kind: 'project', name, code: '', client: '', color: PAL[count % PAL.length], ambito: 'lavoro', archived: false, fields: {} };
    this.pidx.set(n, id);
    return id;
  }
  ingestConfig(fm, body) {
    this.pidx = null;
    const prev = new Map(this.own().filter(o => o.kind === 'project').map(p => [p.name.toLowerCase(), p.id]));
    const prevObj = this.own().filter(o => o.kind === 'project');
    const used = new Set(this.own().filter(o => o.kind === 'entry' && o.project).map(o => o.project));
    for (const o of this.own()) if (o.kind === 'project' || o.kind === 'slot') delete this.docs[o.id];
    const c = parseConfig(fm, body, newId);
    this.projName.clear();
    c.projects.forEach((p, i) => {
      const old = prev.get(p.name.toLowerCase());
      if (old) { if (c.settings.goals[p.id]) { c.settings.goals[old] = c.settings.goals[p.id]; delete c.settings.goals[p.id]; } p.id = old; } // stesso progetto: le entry restano collegate
      if (!p.color) p.color = PAL[i % PAL.length];
      this.docs[p.id] = p; this.projName.set(p.id, p.name);
    });
    const names = new Set(c.projects.map(p => p.name.toLowerCase()));
    for (const p of prevObj) if (used.has(p.id) && !names.has(p.name.toLowerCase())) { this.docs[p.id] = p; this.projName.set(p.id, p.name); }
    c.slots.forEach(s => { this.docs[s.id] = s; });
    this.docs.settings = c.settings;
    this.configBody = body; this.extra.set('c', c.extra);
  }
  ingestEntry(id, fm, body) {
    const { entry, extra } = parseEntry(id, fm, body, n => this.projectId(n));
    const was = this.docs[id]; if (was && was.note && was.note !== entry.note && this.onNoteReplaced) this.onNoteReplaced(id, was.note);
    this.docs[id] = entry; this.extra.set(id, extra);
  }
  async load() {
    // registro delle scritture (touch.js): da qui in poi ogni file scritto finisce nell'elenco, anche durante la lettura
    const j0 = this.quickScan ? jRead(this.root) : null;
    if (this.quickScan && !j0) jWrite(this.root, { c: 'pending', p: [] });
    const j0len = j0 ? j0.p.length : 0;
    const list = await walk(this.root);
    for (const [k, o] of Object.entries(this.docs)) if (!o || (o.vault || null) === this.vid) delete this.docs[k];
    this.pidx = null;
    this.files.clear(); this.extra.clear(); this.projName.clear(); this.assets.clear(); this.where.clear(); this.dirty.clear();
    this.configBody = null; this.converted = 0;
    this.conflicts = list.filter(f => CONFLICT.test(baseName(f.path))).map(f => f.path);
    const legacy = [], entries = [];
    let config = null;
    // cache delle entry già lette (file nascosto, non sincronizzato): si rilegge solo ciò che è cambiato
    let cache = {}, stamp = null; try { const cj = JSON.parse(await (await readFile(this.root, CACHE)).text()); cache = cj.files || {}; stamp = cj.j || null; } catch (e) { cache = {}; }
    // avvio rapido (solo copia locale, dove scrive solo Aika): se il registro è quello di questa cache, i file non
    // scritti da allora si prendono dalla cache; si controllano solo quelli nell'elenco e quelli che la cache non conosce.
    // Poco dopo verify() rilegge comunque tutto in background.
    const trust = !!(this.quickScan && stamp && j0 && j0.c === stamp);
    const jset = trust ? new Set(j0.p) : null;
    this.trusted = trust;
    const fresh = {};
    let changed = false; // la cache si riscrive solo se qualcosa è cambiato (con migliaia di entry costa)
    // metadati dei file letti in parallelo (molto più veloce con migliaia di entry)
    const want = list.filter(f => { const n = baseName(f.path), rt = !f.path.includes('/'); return /\.md$/i.test(n) && !CONFLICT.test(n) && !f.path.startsWith(ARCHIVE + '/') && ((rt && n === CONFIG) || isEntryPath(f.path) || isLegacyPath(f.path)); });
    const meta = new Map();
    if (trust) for (const f of want) { const c = cache[f.path]; if (c && !jset.has(f.path)) meta.set(f.path, { lastModified: c.mod, size: c.size, fromCache: true }); }
    const need = trust ? want.filter(f => !meta.has(f.path)) : want;
    for (let i = 0; i < need.length; i += 200) { const part = need.slice(i, i + 200); (await Promise.all(part.map(f => f.handle.getFile()))).forEach((file, j) => meta.set(part[j].path, file)); }
    for (const f of list) {
      const name = baseName(f.path), root = !f.path.includes('/');
      if (CONFLICT.test(name) || f.path.startsWith(ARCHIVE + '/')) continue;
      if (ASSET.test(name)) { this.assets.set(name, f.path); continue; }
      if (!/\.md$/i.test(name)) continue;
      if (!(root && name === CONFIG) && !isEntryPath(f.path) && !isLegacyPath(f.path)) continue; // note libere: si lasciano stare
      const file = meta.get(f.path) || await f.handle.getFile(), c = cache[f.path];
      const hit = c && c.mod === file.lastModified && c.size === file.size;
      if (!hit) changed = true;
      const parsed = hit ? { fm: c.fm, body: c.body } : parseMd(await file.text());
      const item = { path: f.path, mod: file.lastModified, ...parsed };
      fresh[f.path] = { mod: file.lastModified, size: file.size, fm: parsed.fm, body: parsed.body };
      if (root && name === CONFIG) config = item;
      else if (isEntryPath(f.path)) entries.push(item);
      else legacy.push(item);
    }
    if (config) { this.ingestConfig(config.fm, config.body); this.files.set(config.path, { mod: config.mod }); }
    else this.docs.settings = { id: 'settings', kind: 'settings', cap: 35, awake: 17, goals: {}, rules: [], contexts: { ...DEFAULT_CONTEXTS }, views: [], defs: { project: [], entry: [] } };
    for (const f of entries) { const id = idOf(f.path); this.ingestEntry(id, f.fm, f.body); this.files.set(f.path, { mod: f.mod }); this.where.set(id, f.path); }
    if (legacy.length) await this.migrate(legacy);
    if (!this.quickScan) {
      if (changed || Object.keys(cache).length !== Object.keys(fresh).length) try { await writeFile(this.root, CACHE, JSON.stringify({ v: 1, files: fresh })); } catch (e) { /* la cache è facoltativa */ }
      return;
    }
    // copia locale: la cache prende un timbro nuovo e il registro riparte con i soli file scritti durante questa lettura
    const jNow = jRead(this.root), since = jNow ? jNow.p.slice(j0 ? j0len : 0) : null;
    if (!changed && Object.keys(cache).length === Object.keys(fresh).length && trust && jNow && jNow.c === stamp && !jNow.p.length) return; // niente da rifare
    const nst = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    try {
      await writeFile(this.root, CACHE, JSON.stringify({ v: 1, j: nst, files: fresh }));
      const jAfter = jRead(this.root); // rileggo: un altro file può essere stato scritto mentre salvavo la cache
      if (since && jAfter) jWrite(this.root, { c: nst, p: [...new Set([...since, ...jAfter.p.slice(jNow.p.length)])] });
      else jDrop(this.root);
    } catch (e) { jDrop(this.root); }
  }
  // dopo un avvio rapido: controllo completo in background appena non ci sono salvataggi in corso
  async verify() {
    if (!this.trusted) return false;
    for (let k = 0; k < 20 && this.dirty.size; k++) await new Promise(r => setTimeout(r, 1500));
    this.trusted = false;
    return this.rescan(true);
  }

  // ---------- id delle entry: data e ora di creazione ----------
  newEntryId(t) {
    const base = stampOf(t) + (this.suffix ? '-' + this.suffix : '');
    let id = base, i = 2;
    while (this.docs[id] || this.files.has(id + '.md')) id = `${base}-${i++}`;
    return id;
  }
  // ---------- conversione dal formato precedente ----------
  reserve() { return t => { const id = this.newEntryId(t); this.docs[id] = { kind: 'placeholder' }; return id; }; }
  dropPlaceholders() { for (const [k, o] of Object.entries(this.docs)) if (o.kind === 'placeholder') delete this.docs[k]; }
  addConverted(conv) {
    const map = new Map(); // id progetto vecchio -> nuovo
    for (const o of Object.values(conv)) if (o.kind === 'project') {
      const ex = this.own().find(p => p.kind === 'project' && p.name.toLowerCase() === o.name.toLowerCase());
      if (ex) map.set(o.id, ex.id); else { if (!o.color) o.color = PAL[this.own().filter(p => p.kind === 'project').length % PAL.length]; this.docs[o.id] = o; map.set(o.id, o.id); }
    }
    const pid = id => map.get(id) || id || '';
    for (const o of Object.values(conv)) {
      if (o.kind === 'slot') { if (!this.own().some(s => s.kind === 'slot' && s.name === o.name)) this.docs[o.id] = o; }
      else if (o.kind === 'entry') { this.docs[o.id] = { ...o, project: pid(o.project) }; this.dirty.add('e:' + o.id); }
      else if (o.kind === 'settings') {
        const st = this.docs.settings, goals = {};
        for (const [g, v] of Object.entries(o.goals || {})) goals[pid(g)] = v;
        this.docs.settings = { ...st, cap: o.cap ?? st.cap, awake: o.awake || st.awake, goals: { ...goals, ...st.goals } };
        if (o.note && this.configBody == null) this.configBody = `# Configurazione di Aika\n\n${o.note}\n`;
      }
    }
    this.dirty.add('c');
  }
  async migrate(files) {
    this.addConverted(convertLegacy(readLegacy(files), this.reserve()));
    this.dropPlaceholders();
    await this._flush();
    // i file vecchi vanno in archivio (non si cancellano); gli schizzi nella radice, accanto alle entry
    for (const f of files) { const data = new Uint8Array(await (await readFile(this.root, f.path)).arrayBuffer()); await writeFile(this.root, `${ARCHIVE}/${f.path}`, data); await removeFile(this.root, f.path); }
    for (const [name, path] of [...this.assets]) if (path.startsWith('Schizzi/')) {
      const data = new Uint8Array(await (await readFile(this.root, path)).arrayBuffer()); await writeFile(this.root, name, data); await removeFile(this.root, path); this.assets.set(name, name);
    }
    this.converted += files.length;
  }

  // ---------- scrittura ----------
  name(pid) { const p = this.docs[pid]; return p && p.kind === 'project' ? p.name : ''; }
  mark(unit) { if (unit) this.dirty.add(unit); this.schedule(); }
  schedule() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 400); }
  // da chiamare dopo aver aggiornato docs[o.id]
  save(o) {
    if (o.kind === 'entry') return this.mark('e:' + o.id);
    if (o.kind === 'project') { const was = this.projName.get(o.id); if (was !== undefined && was !== o.name) this.cascade(o.id); }
    this.mark('c');
  }
  // da chiamare dopo aver tolto o da docs
  remove(o) {
    if (o.kind === 'entry') return this.mark('e:' + o.id);
    if (o.kind === 'project') this.cascade(o.id);
    this.mark('c');
  }
  // un progetto rinominato o eliminato: riscrivi le entry che lo citano
  cascade(pid) { for (const o of this.own()) if (o.kind === 'entry' && o.project === pid) this.dirty.add('e:' + o.id); }
  saveAll() { for (const o of this.own()) if (o.kind === 'entry') this.dirty.add('e:' + o.id); this.dirty.add('c'); return this.flush(); }
  flush() {
    clearTimeout(this.timer);
    this.busy = this.busy.then(() => this._flush()).catch(e => { this.onError && this.onError(e); });
    return this.busy;
  }
  async _flush() {
    const units = [...this.dirty]; this.dirty.clear();
    const many = units.length > 50, paths = []; let n = 0;
    for (const unit of units) {
      if (many && this.onProgress && (++n % 25 === 0)) this.onProgress(n, units.length);
      if (unit === 'c') {
        this.wrote.set(CONFIG, ++this.wgen);
        this.files.set(CONFIG, { mod: await writeFile(this.root, CONFIG, renderConfig(this.ownDocs(), this.configBody, this.extra.get('c'))) }); paths.push(CONFIG);
        this.projName.clear();
        for (const o of this.own()) if (o.kind === 'project') this.projName.set(o.id, o.name);
        continue;
      }
      const id = unit.slice(2), path = this.pathOf(id), e = this.docs[id]; paths.push(path);
      this.wrote.set(path, ++this.wgen);
      if (!e) { await removeFile(this.root, path); this.files.delete(path); this.extra.delete(id); this.where.delete(id); continue; }
      this.files.set(path, { mod: await writeFile(this.root, path, renderEntry(e, this.name(e.project), this.extra.get(id))) }); this.where.set(id, path);
    }
    if (many && this.onProgress) this.onProgress(units.length, units.length);
    // paths: file scritti o tolti (la sincronizzazione li segna come «da caricare»)
    this.onSaved && this.onSaved(paths);
  }
  // modifiche non ancora scritte su disco
  get unsaved() { return this.dirty.size > 0; }

  // ---------- modifiche fatte fuori da Aika (Obsidian, sincronizzazione) ----------
  async rescan(force) {
    await this.busy;
    if (this.dirty.size) return false;
    // un salvataggio che parte mentre si rilegge il disco non va annullato dalla rilettura (vecchia): quei file si saltano
    const g0 = this.wgen, fresh = (path, id) => (this.wrote.get(path) || 0) > g0 || this.dirty.has(id ? 'e:' + id : 'c');
    const quick = this.quickScan && !force && this.fullAt && Date.now() - this.fullAt < 120000 && this.touchedP.size < 300;
    let list, gone = [];
    if (quick) {
      const ps = [...this.touchedP].filter(p => !p.split('/').some(x => x.startsWith('.') || x === 'node_modules')); this.touchedP.clear();
      if (!ps.length) return false;
      list = [];
      for (const p of ps) { const h = await fileAt(this.root, p); if (h) list.push({ path: p, handle: h }); else gone.push(p); }
    } else { this.touchedP.clear(); list = await walk(this.root); this.fullAt = Date.now(); }
    const seen = quick ? new Set([...this.files.keys()].filter(p => !gone.includes(p))) : new Set(), legacy = [];
    let changed = false;
    const conf = quick ? [...new Set([...this.conflicts.filter(p => !gone.includes(p)), ...list.filter(f => CONFLICT.test(baseName(f.path))).map(f => f.path)])]
      : list.filter(f => CONFLICT.test(baseName(f.path))).map(f => f.path);
    if (conf.join() !== this.conflicts.join()) { this.conflicts = conf; changed = true; }
    let config = null; const entries = [];
    // metadati in parallelo a blocchi (molto più veloce che uno alla volta, soprattutto sul telefono)
    const fileOf = new Map();
    for (let i = 0; i < list.length; i += 200) { const part = list.slice(i, i + 200).filter(f => /\.md$/i.test(f.path)); (await Promise.all(part.map(f => f.handle.getFile().catch(() => null)))).forEach((x, j) => fileOf.set(part[j], x)); }
    for (const f of list) {
      const name = baseName(f.path), root = !f.path.includes('/');
      if (CONFLICT.test(name) || f.path.startsWith(ARCHIVE + '/')) continue;
      if (ASSET.test(name)) { if (!this.assets.has(name)) this.assets.set(name, f.path); continue; }
      if (!/\.md$/i.test(name)) continue;
      if (isLegacyPath(f.path)) { legacy.push(f); continue; }
      if (!((root && name === CONFIG) || isEntryPath(f.path))) continue;
      seen.add(f.path);
      const file = fileOf.get(f) || await f.handle.getFile(), known = this.files.get(f.path);
      if (known && known.mod === file.lastModified) continue;
      const item = { name, path: f.path, mod: file.lastModified, ...parseMd(await file.text()) };
      if (name === CONFIG) config = item; else entries.push(item);
    }
    if (config && !fresh(CONFIG)) { this.ingestConfig(config.fm, config.body); this.files.set(CONFIG, { mod: config.mod }); changed = true; }
    for (const it of entries) { const id = idOf(it.path); if (fresh(it.path, id)) continue; this.ingestEntry(id, it.fm, it.body); this.files.set(it.path, { mod: it.mod }); this.where.set(id, it.path); changed = true; }
    for (const path of [...this.files.keys()]) if (!seen.has(path) && !fresh(path, path === CONFIG ? null : idOf(path))) {
      // file sparito: la entry si toglie, a meno che non sia stata solo spostata (riorganizzazione in cartelle)
      if (path !== CONFIG) { const id = idOf(path); if (this.where.get(id) === path) { delete this.docs[id]; this.where.delete(id); } }
      this.files.delete(path); changed = true;
    }
    if (legacy.length) { // file del formato precedente arrivati da un altro dispositivo
      const items = [];
      for (const f of legacy) { const file = await f.handle.getFile(); items.push({ path: f.path, mod: file.lastModified, ...parseMd(await file.text()) }); }
      await this.migrate(items); changed = true;
    }
    if (changed && this.onChange) this.onChange();
    return changed;
  }

  // copie in conflitto uguali all'originale (stesse proprietà e stesso testo, anche se scritte in ordine diverso): si possono togliere
  async cleanConflicts() {
    await this.flush();
    const norm = normMd;
    let removed = 0;
    for (const path of [...this.conflicts]) {
      const orig = path.replace(/\s*\((?:[^)]*conflicted copy[^)]*|[^)]*copia in conflitto[^)]*)\)/i, '');
      if (orig === path) continue;
      let a, b; try { a = await (await readFile(this.root, path)).text(); b = await (await readFile(this.root, orig)).text(); } catch (e) { continue; }
      // uguale all'originale, oppure vuota (resto di uno scaricamento interrotto: non c'è niente da perdere)
      const same = !a.trim() || a === b || (/\.md$/i.test(path) && norm(a) === norm(b));
      if (same) { await removeFile(this.root, path); removed++; }
    }
    await this.rescan();
    return { removed, left: this.conflicts.length };
  }

  // risoluzione a mano di una copia in conflitto: testo dell'originale e della copia
  conflictOrig(path) { const o = path.replace(/\s*\((?:[^)]*conflicted copy[^)]*|[^)]*copia in conflitto[^)]*)\)/i, ''); return o === path ? null : o; }
  async conflictPair(path) {
    await this.flush();
    const orig = this.conflictOrig(path); if (!orig) return null;
    const rd = async p => { try { return await (await readFile(this.root, p)).text(); } catch (e) { return null; } };
    return { path, orig, copy: await rd(path), original: await rd(orig) };
  }
  // text = testo da scrivere nell'originale (null: si tiene l'originale com'è); la copia si toglie sempre
  async resolveConflict(path, text) {
    await this.flush();
    const orig = this.conflictOrig(path); if (!orig) return false;
    if (text != null) { await writeFile(this.root, orig, new TextEncoder().encode(text)); this.onSaved && this.onSaved([orig]); }
    await removeFile(this.root, path);
    await this.rescan();
    return true;
  }

  // ---------- schizzi e immagini (nella radice del vault, accanto alle entry) ----------
  // file di testo liberi nella cartella principale (es. comandi.md): letti e scritti così come sono
  async readText(name) { await this.busy; try { return await (await readFile(this.root, name)).text(); } catch (e) { return null; } }
  async writeText(name, text) { await this.busy; await writeFile(this.root, name, new TextEncoder().encode(text)); this.onSaved && this.onSaved([name]); }
  // vault per anno e mese (cartelle: anno-mese in aika.md): le entry nuove e i loro allegati vanno in AAAA/AAAA-MM
  get folders() { const st = this.docs.settings; return !!(st && st.folders); }
  pathOf(id) { return this.where.get(id) || (this.folders && entryDir(id) ? entryDir(id) + '/' + id + '.md' : id + '.md'); }
  async writeAsset(name, data) { await this.busy; const n = baseName(name), d = !name.includes('/') && this.folders ? entryDir(n) : '', path = d ? d + '/' + n : name; await writeFile(this.root, path, data); this.assets.set(n, path); return n; }
  // spostamenti per portare il vault in cartelle anno/mese: entry e allegati che iniziano con il nome di una entry
  planMoves() {
    const out = [];
    for (const [id, path] of this.where) { const d = entryDir(id); if (d && !path.includes('/')) out.push({ from: path, to: d + '/' + baseName(path) }); }
    for (const [n, path] of this.assets) { const d = entryDir(n); if (d && !path.includes('/')) out.push({ from: path, to: d + '/' + n }); }
    return out;
  }
  // applica gli spostamenti sui file di questo dispositivo (senza segnarli da caricare: su Dropbox sono già stati spostati)
  async applyMoves(moves, onProgress) {
    await this.flush(); let n = 0;
    for (const m of moves) {
      try { const f = await readFile(this.root, m.from); await writeFile(this.root, m.to, new Uint8Array(await f.arrayBuffer())); await removeFile(this.root, m.from); } catch (e) { continue; }
      const n2 = baseName(m.to);
      if (this.assets.get(n2) === m.from) this.assets.set(n2, m.to);
      const id = idOf(m.to); if (this.where.get(id) === m.from) { this.where.set(id, m.to); const f = this.files.get(m.from); this.files.delete(m.from); this.files.set(m.to, f || { mod: 0 }); }
      if (onProgress && ++n % 50 === 0) onProgress(n, moves.length);
    }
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
  // da Toggl Track: rows di readToggl(), ambiti per committente { 'Unione': 'attivismo politico', … }
  importToggl(rows, ambitoByClient = {}) {
    const seen = new Set();
    for (const e of this.own()) if (e.kind === 'entry') { (e.sessions || []).forEach(([a, b]) => seen.add(a + '|' + b)); if (!(e.sessions || []).length && e.fields && e.fields.fonte === 'toggl') seen.add(e.at + '|' + e.at); }
    let added = 0, skipped = 0, flagged = 0;
    for (const r of [...rows].sort((x, y) => x.start - y.start)) {
      const key = r.end > r.start ? r.start + '|' + r.end : r.start + '|' + r.start;
      if (seen.has(key)) { skipped++; continue; } // già importata
      seen.add(key);
      let pid = '';
      if (r.project) {
        const isNew = !this.own().some(o => o.kind === 'project' && o.name.toLowerCase() === r.project.toLowerCase());
        pid = this.projectId(r.project);
        const p = this.docs[pid];
        const upd = { ...p, fields: p.fields || {} };
        if (r.client && !p.client) upd.client = r.client;
        if (isNew && ambitoByClient[r.client]) upd.ambito = ambitoByClient[r.client];
        this.docs[pid] = upd; this.dirty.add('c');
      }
      const bad = !(r.end > r.start) || r.end - r.start > 12 * 36e5;
      const id = this.newEntryId(r.start);
      this.docs[id] = { id, kind: 'entry', at: r.start, sessions: r.end > r.start ? [[r.start, r.end]] : [], title: r.desc, project: pid, tags: bad ? [...r.tags, 'da-verificare'] : r.tags, note: '', fields: { fonte: 'toggl' } };
      if (!pid && r.client) this.docs[id].fields.committente = r.client;
      this.dirty.add('e:' + id); added++; if (bad) flagged++;
    }
    if (added) this.dirty.add('c');
    this.schedule();
    return { added, skipped, flagged };
  }

  // dal backup JSON della prima versione di Aika (pagina su claude.ai)
  importBackup(arr) {
    const old = {};
    for (const o of arr) if (o && typeof o.id === 'string' && ['project', 'entry', 'plan', 'slot', 'settings', 'close'].includes(o.kind) && !(o.kind === 'slot' && !Array.isArray(o.days))) old[o.id] = { ...o };
    this.addConverted(convertLegacy(old, this.reserve()));
    this.dropPlaceholders();
    this.flush();
    return Object.keys(old).length;
  }
}
