import { unzipSync, zipSync } from 'fflate';
// Aika — collegamento diretto a Dropbox, con copia locale per lavorare offline.
//
// Il vault vive in una copia locale nel browser (OPFS): Aika legge e scrive lì,
// quindi funziona anche senza rete. DropboxSync allinea la copia locale con la
// cartella dell'app su Dropbox (Dropbox/Apps/<nome app>) confrontando i
// content_hash: scarica ciò che è cambiato altrove, carica ciò che è cambiato qui,
// e quando un file è cambiato da entrambe le parti tiene tutte e due le versioni
// (la locale diventa una "copia in conflitto", segnalata nell'app).

import { walk } from './vault.js';
import { onTouch, touched, journal } from './touch.js';

const API = 'https://api.dropboxapi.com/2';
const CONTENT = 'https://content.dropboxapi.com/2';
const NOTIFY = 'https://notify.dropboxapi.com/2';
const STATE = '.aika-sync.json';

// ---------- utilità ----------
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// gli header HTTP accettano solo ASCII: lettere accentate come \uXXXX
export const argHeader = o => JSON.stringify(o).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
// algoritmo content_hash di Dropbox: SHA-256 dei blocchi da 4 MB, poi SHA-256 della concatenazione
export async function contentHash(data) {
  const u = data instanceof Uint8Array ? data : new Uint8Array(data);
  const B = 4 * 1024 * 1024, parts = [];
  for (let i = 0; i < u.length; i += B) parts.push(new Uint8Array(await crypto.subtle.digest('SHA-256', u.slice(i, i + B))));
  const cat = new Uint8Array(parts.length * 32);
  parts.forEach((p, i) => cat.set(p, i * 32));
  return hex(await crypto.subtle.digest('SHA-256', cat));
}
const key = p => p.replace(/^\/+/, '').toLowerCase();
// precedenza: prima la configurazione, poi le entry dalla più recente (il nome è la data), poi il resto
// pacco: tutte le entry in un solo archivio su Dropbox, così un dispositivo nuovo scarica un file invece di migliaia (ricavato: si rifà da solo)
export const PACK = '.aika-pacco.zip';
export const DUMP_DIR = '.aika-dump';
const mondayKey = t => { const d = new Date(t); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const bn = k => k.slice(k.lastIndexOf('/') + 1);
const prio = k => k === 'aika.md' ? 0 : /^\d{6}-\d{6}/.test(bn(k)) ? 1 : 2;
const pad = n => String(n).padStart(2, '0');

// ---------- accesso (OAuth 2 con PKCE: nessun server, nessun segreto) ----------
export class DropboxAuth {
  constructor(appKey, store = globalThis.localStorage) { this.appKey = appKey; this.store = store; this.k = 'aika-dropbox-token'; }
  get tokens() { try { return JSON.parse(this.store.getItem(this.k) || 'null'); } catch (e) { return null; } }
  set tokens(t) { if (t) this.store.setItem(this.k, JSON.stringify(t)); else this.store.removeItem(this.k); }
  get connected() { return !!(this.tokens && this.tokens.refresh); }
  async begin(redirect) {
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
    sessionStorage.setItem('aika-pkce', verifier); sessionStorage.setItem('aika-oauth-state', state);
    const u = new URL('https://www.dropbox.com/oauth2/authorize');
    Object.entries({ client_id: this.appKey, response_type: 'code', state, code_challenge: challenge, code_challenge_method: 'S256', redirect_uri: redirect, token_access_type: 'offline' }).forEach(([k, v]) => u.searchParams.set(k, v));
    location.href = u.toString();
  }
  async finish(code, redirect, state) {
    const verifier = sessionStorage.getItem('aika-pkce'), want = sessionStorage.getItem('aika-oauth-state');
    if (!verifier) throw new Error('Sessione di accesso scaduta: riprova a collegare Dropbox.');
    // il ritorno da Dropbox deve essere quello avviato da qui (state), non un link arrivato da fuori
    if (want && state !== want) throw new Error('Accesso a Dropbox non valido: riprova a collegare Dropbox da Aika.');
    const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: this.appKey, code_verifier: verifier, redirect_uri: redirect }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error_description || 'Accesso a Dropbox non riuscito');
    sessionStorage.removeItem('aika-pkce'); sessionStorage.removeItem('aika-oauth-state');
    this.tokens = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 14400) * 1000, account: j.account_id };
  }
  async access(force) {
    const t = this.tokens;
    if (!t) throw Object.assign(new Error('Dropbox non collegato'), { auth: true });
    if (!force && t.exp - 60000 > Date.now()) return t.access;
    const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: this.appKey }) });
    if (r.status === 400 || r.status === 401) { this.tokens = null; throw Object.assign(new Error('Accesso a Dropbox revocato: ricollega Dropbox.'), { auth: true }); }
    if (!r.ok) throw new Error('Dropbox non raggiungibile');
    const j = await r.json();
    this.tokens = { ...t, access: j.access_token, exp: Date.now() + (j.expires_in || 14400) * 1000 };
    return j.access_token;
  }
  async revoke() { try { await this.call(API + '/auth/token/revoke', {}); } catch (e) { /* già scollegato */ } this.tokens = null; }
  // chiamata API con rinnovo automatico del token
  // keepalive: la richiesta parte anche se la pagina si sta chiudendo (solo corpi piccoli, < 64 KB)
  async call(url, { json, arg, body, keepalive } = {}) {
    for (let attempt = 0, waits = 0; attempt < 2; attempt++) {
      const headers = { Authorization: 'Bearer ' + await this.access(attempt > 0) };
      let payload;
      if (arg !== undefined) { headers['Dropbox-API-Arg'] = argHeader(arg); if (body !== undefined) { headers['Content-Type'] = 'application/octet-stream'; payload = body; } }
      else if (json !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(json); }
      const r = await fetch(url, { method: 'POST', headers, body: payload, ...(keepalive ? { keepalive: true } : {}) });
      if (r.status === 401 && attempt === 0) continue;
      // troppe scritture insieme (succede con importazioni grandi): si aspetta quanto chiede Dropbox e si riprova
      if (r.status === 429 && waits < 5) { waits++; attempt--; await new Promise(ok => setTimeout(ok, Math.min(60, +(r.headers.get('Retry-After') || 2 * waits)) * 1000)); continue; }
      return r;
    }
  }
}

// ---------- API usate dalla sincronizzazione (sostituibili nei test) ----------
// base: cartella del vault su Dropbox ('' = cartella dell'app, con l'accesso limitato; '/Applicazioni/aikatime' o
// '/Aika team ufficio tecnico' con l'accesso all'intero Dropbox). Verso DropboxSync i percorsi sono sempre relativi.
export function dropboxApi(auth, base = '') {
  const B = base && base !== '/' ? '/' + String(base).replace(/^\/+|\/+$/g, '') : '', lb = B.toLowerCase();
  const abs = p => B + (String(p).startsWith('/') ? p : '/' + p);
  const rel = p => { if (!B || !p) return p; const l = p.toLowerCase(); return l === lb ? '' : l.startsWith(lb + '/') ? p.slice(B.length) : p; };
  const relMeta = m => m && m.path_display ? { ...m, path_display: rel(m.path_display), path_lower: m.path_lower ? rel(m.path_lower) : m.path_lower } : m;
  const err = async r => { let t = ''; try { t = await r.text(); } catch (e) { /* */ } const e = new Error(`Dropbox ${r.status}: ${t.slice(0, 200)}`); e.status = r.status; e.body = t; return e; };
  const rpc = async (path, json) => { const r = await auth.call(API + path, json === undefined ? {} : { json }); if (!r.ok) throw await err(r); return r.json(); };
  return {
    base: B,
    // chi è collegato (per i ruoli nei vault di team)
    async me() { const j = await rpc('/users/get_current_account'); return { id: j.account_id, email: String(j.email || '').toLowerCase(), name: (j.name && j.name.display_name) || '' }; },
    // cartelle che contengono un aika.md (vault, anche condivisi da altri)
    async findVaults() { const j = await rpc('/files/search_v2', { query: 'aika.md', options: { filename_only: true, max_results: 100, file_status: 'active' } });
      return (j.matches || []).map(m => m.metadata && m.metadata.metadata).filter(m => m && m['.tag'] === 'file' && m.name.toLowerCase() === 'aika.md').map(m => m.path_display.replace(/\/aika\.md$/i, '')); },
    async createFolder(path) { const r = await auth.call(API + '/files/create_folder_v2', { json: { path, autorename: false } }); if (!r.ok && r.status !== 409) throw await err(r); },
    async exists(path) { const r = await auth.call(API + '/files/get_metadata', { json: { path } }); if (r.ok) return (await r.json())['.tag']; if (r.status === 409) return null; throw await err(r); },
    async list(cursor) {
      const r = cursor ? await auth.call(API + '/files/list_folder/continue', { json: { cursor } }) : await auth.call(API + '/files/list_folder', { json: { path: B, recursive: true, include_deleted: false, limit: 2000 } });
      if (!r.ok) throw await err(r);
      const j = await r.json();
      if (B) j.entries = j.entries.filter(e => (e.path_lower || '').toLowerCase() !== lb).map(relMeta);
      return j;
    },
    async download(path) {
      const r = await auth.call(CONTENT + '/files/download', { arg: { path: abs(path) } });
      if (!r.ok) throw await err(r);
      const meta = relMeta(JSON.parse(r.headers.get('Dropbox-API-Result') || '{}'));
      return { data: new Uint8Array(await r.arrayBuffer()), meta };
    },
    async upload(path, data, rev, opts = {}) {
      const r = await auth.call(CONTENT + '/files/upload', { arg: { path: abs(path), mode: rev ? { '.tag': 'update', update: rev } : 'add', autorename: false, mute: true, strict_conflict: true }, body: data, keepalive: !!opts.keepalive });
      if (!r.ok) throw await err(r);
      return relMeta(await r.json());
    },
    async downloadZip(path) {
      const r = await auth.call(CONTENT + '/files/download_zip', { arg: { path: B || path } });
      if (!r.ok) throw await err(r);
      return new Uint8Array(await r.arrayBuffer());
    },
    // molti file insieme: ogni file in una sessione (in parallelo), poi un'unica conferma per tutto il lotto.
    // Dropbox blocca la cartella a ogni scrittura: così le scritture sono una sola invece di centinaia.
    async uploadBatch(items) {
      const ids = new Array(items.length); let next = 0;
      await Promise.all([...Array(Math.min(6, items.length))].map(async () => {
        while (next < items.length) { const j = next++; const r = await auth.call(CONTENT + '/files/upload_session/start', { arg: { close: true }, body: items[j].data }); if (!r.ok) throw await err(r); ids[j] = (await r.json()).session_id; }
      }));
      const entries = items.map((it, j) => ({ cursor: { session_id: ids[j], offset: it.data.length }, commit: { path: abs(it.path), mode: it.rev ? { '.tag': 'update', update: it.rev } : 'add', autorename: false, mute: true, strict_conflict: true } }));
      const r = await auth.call(API + '/files/upload_session/finish_batch_v2', { json: { entries } });
      if (!r.ok) throw await err(r);
      return (await r.json()).entries.map(e => e['.tag'] === 'success' ? { ok: true, meta: relMeta(e) } : { ok: false, conflict: /conflict/.test(JSON.stringify(e)), error: 'Dropbox: ' + JSON.stringify(e.failure || e).slice(0, 160) });
    },
    // versioni precedenti di un file (per ritrovare l'ultima versione sincronizzata e unire le modifiche)
    async revisions(path) {
      const r = await auth.call(API + '/files/list_revisions', { json: { path: abs(path), mode: 'path', limit: 30 } });
      if (!r.ok) throw await err(r);
      return ((await r.json()).entries || []).map(e => ({ rev: e.rev, hash: e.content_hash, t: Date.parse(e.server_modified) || 0, size: e.size || 0 }));
    },
    async downloadRev(rev) {
      const r = await auth.call(CONTENT + '/files/download', { arg: { path: 'rev:' + rev } });
      if (!r.ok) throw await err(r);
      return new Uint8Array(await r.arrayBuffer());
    },
    // attesa di modifiche su Dropbox (fino a timeout secondi): risponde appena qualcosa cambia.
    // Nessun token; il Content-Type "dropbox-cors-hack" evita la richiesta preliminare CORS
    async longpoll(cursor, timeout = 120, signal) {
      const r = await fetch(NOTIFY + '/files/list_folder/longpoll', { method: 'POST', headers: { 'Content-Type': 'text/plain; charset=dropbox-cors-hack' }, body: JSON.stringify({ cursor, timeout }), signal });
      if (!r.ok) throw await err(r);
      return r.json();
    },
    // spostamenti sul server, a lotti (senza ricaricare i file): [{from, to}] → [{ok, meta} | {ok:false, error}]
    async moveBatch(items) {
      const entries = items.map(m => ({ from_path: abs(m.from), to_path: abs(m.to) }));
      let j = await rpc('/files/move_batch_v2', { entries, autorename: false });
      const job = j.async_job_id;
      while (j['.tag'] === 'async_job_id' || j['.tag'] === 'in_progress') { await new Promise(r => setTimeout(r, 1500)); j = await rpc('/files/move_batch/check_v2', { async_job_id: job }); }
      if (j['.tag'] !== 'complete') throw new Error('Dropbox: spostamento non riuscito ' + JSON.stringify(j).slice(0, 160));
      return j.entries.map(e => e['.tag'] === 'success' ? { ok: true, meta: relMeta(e.success) } : { ok: false, error: JSON.stringify(e.failure || e).slice(0, 160) });
    },
    async remove(path) {
      const r = await auth.call(API + '/files/delete_v2', { json: { path: abs(path) } });
      if (!r.ok && r.status !== 409) throw await err(r);
    },
  };
}

// ---------- file locali (OPFS) ----------
async function dirOf(root, path, create) { const parts = path.split('/'); parts.pop(); let d = root; for (const p of parts) d = await d.getDirectoryHandle(p, { create }); return d; }
async function writeLocal(root, path, data) { journal(root, path); const d = await dirOf(root, path, true); const fh = await d.getFileHandle(path.split('/').pop(), { create: true }); const w = await fh.createWritable(); await w.write(data); await w.close(); touched(root, path); return (await fh.getFile()).lastModified; }
async function removeLocal(root, path) { journal(root, path); try { const d = await dirOf(root, path, false); await d.removeEntry(path.split('/').pop()); touched(root, path); } catch (e) { /* già assente */ } }
async function readLocal(root, path) { const d = await dirOf(root, path, false); const f = await (await d.getFileHandle(path.split('/').pop())).getFile(); return new Uint8Array(await f.arrayBuffer()); }
const conflictName = (path, now = new Date()) => {
  const i = path.lastIndexOf('.'), base = i > path.lastIndexOf('/') ? path.slice(0, i) : path, ext = i > path.lastIndexOf('/') ? path.slice(i) : '';
  return `${base} (copia in conflitto di Aika ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())})${ext}`;
};

// ---------- sincronizzazione ----------
export class DropboxSync {
  constructor(root, api) {
    this.root = root; this.api = api;
    this.st = { cursor: null, remote: {}, base: {}, local: {} };
    this.running = null; this.status = 'idle'; this.pending = 0; this.last = 0; this.error = '';
    this.onStatus = null;
    this.marked = new Map(); // file modificati qui e non ancora caricati: chiave -> { path, t }
    // confronto rapido (solo nel browser, lo accende main.js): dopo un confronto completo, per 2 minuti si guardano solo
    // i file toccati qui (touch.js) e quelli da caricare, invece di rileggere tutta la copia locale
    this.quickScan = false; this.fullAt = 0; this.touchedP = new Set(); this.localOut = null;
    onTouch((r, p) => { if (r === (root && root.name || '')) this.touchedP.add(p); });
  }
  // segna i file appena scritti da Aika su questo dispositivo (per il contatore «da caricare» e per quickPush)
  mark(paths) { const t = Date.now(); for (const p of paths || []) this.marked.set(key(p), { path: String(p).replace(/^\/+/, ''), t }); this.onStatus && this.onStatus(this); }
  get unsynced() { return this.marked.size; }
  // dopo un giro riuscito: tolti dal contatore i file segnati prima del giro e ormai allineati con Dropbox
  settle(since) {
    for (const [k, m] of [...this.marked]) {
      if (m.t > since) continue;
      const L = this.st.local[k], R = this.st.remote[k], B = this.st.base[k];
      if ((L && B === L.hash && R && R.hash === B) || (!L && !R)) this.marked.delete(k);
    }
  }
  // caricamento immediato dei file segnati (quando l'app si chiude o va in background): richieste keepalive,
  // solo se su Dropbox il file è ancora quello dell'ultima sincronizzazione; i conflitti li gestisce il giro normale
  async quickPush() {
    if (!this.marked.size) return 0;
    await this.loadStateOnce();
    const jobs = [];
    for (const [k, m] of this.marked) {
      const R = this.st.remote[k], B = this.st.base[k];
      if (R ? R.hash !== B : B) continue;
      jobs.push((async () => {
        let data; try { data = await readLocal(this.root, m.path); } catch (e) { return false; }
        if (!data.length || data.length > 60000) return false;
        const hash = await contentHash(data);
        if (R && R.hash === hash) return false;
        const meta = await this.api.upload('/' + m.path, data, R && R.rev, { keepalive: true });
        this.st.remote[k] = { path: meta.path_display.replace(/^\/+/, ''), rev: meta.rev, hash: meta.content_hash };
        this.st.base[k] = meta.content_hash;
        if (this.marked.get(k) === m) this.marked.delete(k);
        return true;
      })().catch(() => false));
    }
    const n = (await Promise.all(jobs)).filter(Boolean).length;
    if (n) { await this.saveState(); this.onStatus && this.onStatus(this); }
    return n;
  }
  // ascolto delle modifiche su Dropbox: onChange appena qualcosa cambia (invece di aspettare il controllo periodico)
  watch(onChange) {
    if (this.watching || !this.api.longpoll) return;
    const ctl = this.watching = new AbortController();
    const nap = ms => new Promise(ok => { const t = setTimeout(ok, ms); ctl.signal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
    (async () => {
      while (!ctl.signal.aborted) {
        try {
          const c = this.st.cursor;
          if (!c) { await nap(5000); continue; }
          const r = await this.api.longpoll(c, 120, ctl.signal);
          if (ctl.signal.aborted) break;
          this.lastHeard = Date.now(); // Dropbox ha risposto: fino a qui nessuna novità persa
          if (r.changes) { try { await onChange(); } catch (e) { /* */ } await nap(2000); }
          if (r.backoff) await nap(r.backoff * 1000);
        } catch (e) { if (ctl.signal.aborted) break; await nap(30000); }
      }
      if (this.watching === ctl) this.watching = null;
    })();
  }
  unwatch() { if (this.watching) { this.watching.abort(); this.watching = null; } }
  // testo dell'ultima versione sincronizzata (base) dalle versioni precedenti su Dropbox; null se non c'è più
  async baseText(path, hash) {
    if (!hash || !this.api.revisions) return null;
    try {
      const rv = (await this.api.revisions('/' + path)).find(x => x.hash === hash);
      return rv ? new TextDecoder().decode(await this.api.downloadRev(rv.rev)) : null;
    } catch (e) { return null; }
  }
  // versioni di un file su Dropbox (dalla più recente), per recuperare un testo da qualsiasi dispositivo
  async history(path) { if (!this.api.revisions) return []; return (await this.api.revisions('/' + path)).sort((a, b) => (b.t || 0) - (a.t || 0)); }
  async historyText(rev) { return new TextDecoder().decode(await this.api.downloadRev(rev)); }
  async loadState() {
    try { const t = new TextDecoder().decode(await readLocal(this.root, STATE)); this.st = { cursor: null, remote: {}, base: {}, local: {}, ...JSON.parse(t) }; } catch (e) { /* prima volta */ }
    // cambiato collegamento (altra app Dropbox o altra cartella): l'elenco remoto va riletto da capo, le basi restano valide
    if (this.tag && this.st.tag !== this.tag) { this.st.cursor = null; this.st.remote = {}; this.st.tag = this.tag; }
  }
  // stato salvato spesso (e mai due scritture insieme): se il telefono chiude l'app, al riavvio si riparte da lì
  saveState() { this.lastSave = Date.now(); const st = JSON.stringify(this.st); this.saving = (this.saving || Promise.resolve()).catch(() => {}).then(() => writeLocal(this.root, STATE, st)); return this.saving; }
  set(status, extra = {}) { Object.assign(this, { status }, extra); this.onStatus && this.onStatus(this); }

  // stato dei file locali, ricalcolando l'hash solo di quelli cambiati
  async scanLocal() {
    if (this.quickScan && this.localOut && this.fullAt && Date.now() - this.fullAt < 120000 && this.touchedP.size < 300) {
      const ps = new Set([...this.touchedP, ...[...this.marked.values()].map(m => m.path)]); this.touchedP.clear();
      const out = { ...this.localOut }, cache = { ...this.st.local };
      for (const p of ps) {
        if (p.split('/').some(x => x.startsWith('.') || x === 'node_modules')) continue;
        const k = key(p); let file = null;
        try { const d = await dirOf(this.root, p, false); file = await (await d.getFileHandle(p.split('/').pop())).getFile(); } catch (e) { file = null; }
        if (!file) { delete out[k]; delete cache[k]; continue; }
        const old = cache[k], hash = old && old.mod === file.lastModified && old.size === file.size ? old.hash : await contentHash(new Uint8Array(await file.arrayBuffer()));
        out[k] = { path: p, hash, empty: file.size === 0 }; cache[k] = { mod: file.lastModified, size: file.size, hash };
      }
      this.st.local = cache; this.localOut = out;
      return out;
    }
    this.touchedP.clear(); this.fullAt = Date.now();
    const list = await walk(this.root), out = {}, cache = {}, files = [];
    // metadati in parallelo a blocchi: con migliaia di file è molto più veloce, soprattutto sul telefono
    for (let i = 0; i < list.length; i += 200) files.push(...await Promise.all(list.slice(i, i + 200).map(f => f.handle.getFile())));
    for (let i = 0; i < list.length; i++) {
      const f = list[i], file = files[i], k = key(f.path), old = this.st.local[k];
      const hash = old && old.mod === file.lastModified && old.size === file.size ? old.hash : await contentHash(new Uint8Array(await file.arrayBuffer()));
      out[k] = { path: f.path, hash, empty: file.size === 0 };
      cache[k] = { mod: file.lastModified, size: file.size, hash };
    }
    this.st.local = cache; this.localOut = out;
    return { ...out };
  }
  async pull() {
    let res;
    try { res = await this.api.list(this.st.cursor); }
    catch (e) { if (e.status === 409 && /reset/.test(e.body || '')) { this.st.cursor = null; this.st.remote = {}; res = await this.api.list(null); } else throw e; }
    if (!this.st.cursor) this.st.remote = {};
    for (;;) {
      for (const en of res.entries) {
        const k = key(en.path_lower || en.path_display);
        if (en['.tag'] === 'file') this.st.remote[k] = { path: en.path_display.replace(/^\/+/, ''), rev: en.rev, hash: en.content_hash };
        else if (en['.tag'] === 'deleted') { for (const r of Object.keys(this.st.remote)) if (r === k || r.startsWith(k + '/')) delete this.st.remote[r]; }
      }
      this.st.cursor = res.cursor;
      if (!res.has_more) break;
      res = await this.api.list(res.cursor);
    }
  }
  // confronta locale, remoto e ultima versione sincronizzata (base) e decide cosa fare
  plan(local) {
    const keys = new Set([...Object.keys(local), ...Object.keys(this.st.remote), ...Object.keys(this.st.base)]);
    const acts = [];
    for (const k of keys) {
      if (k.split('/').some(s => s.startsWith('.'))) continue;
      const L = local[k], R = this.st.remote[k], B = this.st.base[k];
      if (L && R && L.hash === R.hash) { if (B !== L.hash) acts.push({ t: 'same', k, hash: L.hash }); continue; }
      // file vuoto qui: è uno scaricamento interrotto (app chiusa a metà), non una modifica. Mai caricarlo né farne una copia in conflitto
      if (L && L.empty && !/^\.|\.csv$/i.test(k)) { if (R) acts.push({ t: 'down', k, path: R.path }); continue; }
      if (L && R) {
        if (B && L.hash === B) acts.push({ t: 'down', k, path: R.path });
        else if (B && R.hash === B) acts.push({ t: 'up', k, path: L.path, rev: R.rev });
        else acts.push({ t: 'conflict', k, path: L.path, rpath: R.path });
      } else if (L && !R) {
        if (B && L.hash === B) acts.push({ t: 'dellocal', k, path: L.path }); // cancellato altrove
        else acts.push({ t: 'up', k, path: L.path }); // nuovo qui (o cambiato qui e cancellato altrove: vince la modifica)
      } else if (!L && R) {
        if (B && R.hash === B) acts.push({ t: 'delremote', k, path: R.path }); // cancellato qui
        else acts.push({ t: 'down', k, path: R.path }); // nuovo altrove (o cambiato altrove e cancellato qui)
      } else if (B) acts.push({ t: 'forget', k });
    }
    // un file spostato su Dropbox (es. vault riorganizzato in cartelle) appare come «cancellato» + «nuovo» con lo stesso contenuto:
    // qui si sposta il file locale invece di riscaricarlo
    const gone = new Map();
    for (const a of acts) if (a.t === 'dellocal') gone.set(bn(a.k) + '|' + this.st.base[a.k], a);
    if (gone.size) for (let i = 0; i < acts.length; i++) {
      const a = acts[i]; if (a.t !== 'down' || local[a.k]) continue;
      const R = this.st.remote[a.k], g = R && gone.get(bn(a.k) + '|' + R.hash); if (!g) continue;
      gone.delete(bn(a.k) + '|' + R.hash); acts[i] = { t: 'mv', k: a.k, path: R.path, from: g.path, fromk: g.k, hash: R.hash }; g.t = 'skip';
    }
    return acts.filter(a => a.t !== 'skip');
  }
  // urgent: c'è una modifica fatta su questo dispositivo da caricare subito
  sync(urgent) {
    if (this.running) { this.again = true; if (urgent) this.urgent = true; return this.running; }
    this.running = (async () => {
      let changedLocal = false;
      try {
        do {
          const roundStart = Date.now();
          this.again = false; this.urgent = false;
          this.set('sync', { done: 0, total: 0 });
          await this.loadStateOnce();
          const local = await this.scanLocal();
          this.pending = this.plan(local).filter(a => a.t === 'up' || a.t === 'delremote' || a.t === 'conflict').length;
          await this.pull();
          const acts = this.plan(local).sort((a, b) => prio(a.k) - prio(b.k) || (prio(a.k) === 1 ? (bn(b.k) < bn(a.k) ? -1 : 1) : (a.k < b.k ? -1 : 1)));
          // i file già uguali da entrambe le parti si registrano subito
          for (const a of acts) if (a.t === 'same' || a.t === 'forget') await this.apply(a);
          if (acts.some(a => a.t === 'same')) await this.saveState();
          const work = acts.filter(a => a.t !== 'same' && a.t !== 'forget').length;
          this.counts = { down: 0, up: 0, conflict: 0, del: 0 };
          acts.forEach(a => { const c = a.t === 'down' || a.t === 'mv' ? 'down' : a.t === 'up' ? 'up' : a.t === 'conflict' ? 'conflict' : a.t.startsWith('del') ? 'del' : null; if (c) this.counts[c]++; });
          // qualche nome per capire cosa sta succedendo (mostrato in Impostazioni)
          this.sample = {}; acts.forEach(a => { if (a.t === 'same' || a.t === 'forget') return; const l = this.sample[a.t] = this.sample[a.t] || []; if (l.length < 4) l.push(a.path || a.k); });
          let done = 0;
          const failed = [];
          const step = async a => {
            try { changedLocal = (await this.apply(a)) || changedLocal; }
            catch (e) {
              // senza rete o senza accesso si ferma tutto; un singolo file che Dropbox rifiuta non blocca gli altri
              if (e.auth || e instanceof TypeError || e.status === 429) throw e;
              failed.push({ path: a.path || a.k, error: e.message });
            }
            if (a.t === 'same' || a.t === 'forget') return;
            done++; const c = a.t === 'down' || a.t === 'mv' ? 'down' : a.t === 'up' ? 'up' : a.t === 'conflict' ? 'conflict' : 'del'; if (this.counts[c]) this.counts[c]--;
            // con molti file: mostra l'avanzamento e salva lo stato ogni tanto, così un'interruzione non fa ripartire da capo
            if (work > 20 && (done % 10 === 0 || done === work)) this.set('sync', { done, total: work });
            if (Date.now() - (this.lastSave || 0) > 6000) await this.saveState();
            // durante uno scaricamento lungo l'app mostra subito le prime entry, poi si aggiorna ogni tanto
            if ((done === 40 || done % 300 === 0) && changedLocal && this.onChunk) { this.chunks = (this.chunks || 0) + 1; try { await this.onChunk(); } catch (e) { /* */ } }
          };
          // la configurazione prima di tutto
          for (const a of acts.filter(a => a.k === 'aika.md' && a.t !== 'same' && a.t !== 'forget')) await step(a);
          // poi tutto ciò che riguarda il mese corrente e quello prima (scaricare, caricare, spostare, conflitti), dal più recente:
          // così i dati di questi giorni arrivano subito anche quando ci sono migliaia di file vecchi in coda
          const hotFrom = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return String(d.getFullYear() % 100).padStart(2, '0') + String(d.getMonth() + 1).padStart(2, '0'); })();
          const isHot = a => a.k !== 'aika.md' && a.t !== 'same' && a.t !== 'forget' && /^\d{6}-\d{6}/.test(bn(a.k)) && bn(a.k).slice(0, 4) >= hotFrom;
          const hot = acts.filter(isHot);
          if (hot.length) {
            const hu = hot.filter(a => a.t === 'up');
            for (const a of hot.filter(a => a.t !== 'down' && (a.t !== 'up' || hu.length < 4 || !this.api.uploadBatch))) await step(a);
            if (hu.length >= 4 && this.api.uploadBatch) for (let i = 0; i < hu.length; i += 100) { const part = hu.slice(i, i + 100); await this.uploadPart(part, failed); done += part.length; }
            let h = 0; const hd = hot.filter(a => a.t === 'down');
            await Promise.all([...Array(Math.min(6, hd.length))].map(async () => { while (h < hd.length) await step(hd[h++]); }));
            await this.saveState();
            if (changedLocal && this.onChunk) try { await this.onChunk(); } catch (e) { /* */ }
          }
          // il mese corrente è allineato: l'app può smettere di mostrare «Allineo…»
          if (this.onHot) try { await this.onHot(); } catch (e) { /* */ }
          const cold = acts.filter(a => !isHot(a) && a.k !== 'aika.md');
          // gli scaricamenti vanno in parallelo (prima apertura su un dispositivo nuovo); caricamenti e cancellazioni uno alla volta
          const downs = cold.filter(a => a.t === 'down'), ups = cold.filter(a => a.t === 'up'), rest = cold.filter(a => a.t !== 'down' && a.t !== 'up');
          // poi le modifiche fatte qui (conflitti, cancellazioni, pochi caricamenti), così non aspettano in coda dietro a centinaia di scaricamenti
          for (const a of rest.filter(a => a.k !== 'aika.md' && (a.t === 'conflict' || a.t === 'delremote'))) await step(a);
          for (const a of rest.filter(a => a.t === 'mv')) await step(a);
          if (ups.length < 4 || (ups.length <= 50 && !this.api.uploadBatch)) { for (const a of ups) await step(a); ups.length = 0; }
          else if (ups.length <= 100) { await this.uploadPart(ups.slice(), failed); done += ups.length; ups.length = 0; await this.saveState(); }
          // molti file da scaricare (dispositivo nuovo o rimasto indietro): prima si prova tutto in un unico archivio
          if (downs.length >= 100 && (this.st.remote[PACK] || this.api.downloadZip)) {
            const got = await this.bulkDown(downs);
            if (got.size) { done += got.size; this.counts.down -= got.size; changedLocal = true; this.set('sync', { done, total: work }); await this.saveState(); if (this.onChunk) try { await this.onChunk(); } catch (e) { /* */ } }
            for (let i = downs.length - 1; i >= 0; i--) if (got.has(downs[i].k)) downs.splice(i, 1);
          }
          // se nel frattempo si cambia qualcosa su questo dispositivo, gli scaricamenti si fermano e il giro riparte subito:
          // la modifica viene caricata per prima e gli scaricamenti riprendono da dove erano (quelli fatti restano)
          let next = 0;
          await Promise.all([...Array(Math.min(6, downs.length))].map(async () => { while (next < downs.length && !this.urgent) await step(downs[next++]); }));
          if (this.urgent && next < downs.length) { await this.saveState(); continue; }
          // caricamenti: a lotti quando sono tanti
          if (ups.length >= 4 && this.api.uploadBatch) {
            for (let i = 0; i < ups.length; i += 100) {
              const part = ups.slice(i, i + 100);
              await this.uploadPart(part, failed);
              done += part.length; if (work > 20) this.set('sync', { done, total: work });
              await this.saveState();
            }
          } else for (const a of ups) await step(a);
          for (const a of rest.filter(a => a.k !== 'aika.md' && a.t !== 'conflict' && a.t !== 'delremote' && a.t !== 'mv')) await step(a);
          this.failed = failed;
          this.settle(roundStart);
          await this.saveState();
          this.pending = 0;
        } while (this.again);
        if (this.failed && this.failed.length) this.set('error', { last: Date.now(), done: 0, total: 0, error: `${this.failed.length} file non sincronizzati (gli altri sì). Primo: ${this.failed[0].path} — ${this.failed[0].error}` });
        else { this.set('ok', { last: Date.now(), error: '', done: 0, total: 0 }); if (!this.noArchive) this.refreshPack().catch(() => {}); }
      } catch (e) {
        const offline = e instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false);
        this.set(e.auth ? 'auth' : offline ? 'offline' : 'error', { error: e.message });
        try { await this.saveState(); } catch (e2) { /* */ }
      } finally { this.running = null; }
      return changedLocal;
    })();
    return this.running;
  }
  // rifà il pacco quando manca o una volta alla settimana, solo se questo dispositivo è allineato e ha tutte le entry
  // sposta i file su Dropbox (sul server, senza ricaricarli) e aggiorna lo stato; restituisce gli spostamenti riusciti.
  // Va chiamata con il dispositivo allineato; i file locali si spostano subito dopo (Vault.applyMoves)
  async moveRemote(moves, onProgress) {
    await this.loadStateOnce(); const ok = []; const st = this.st;
    const B = 200; // lotti piccoli: Dropbox sposta pochi file al secondo e così l'avanzamento si vede
    for (let i = 0; i < moves.length; i += B) {
      const part = moves.slice(i, i + B).filter(m => st.remote[key(m.from)]);
      if (!part.length) continue;
      const res = await this.api.moveBatch(part);
      res.forEach((r, j) => { if (!r.ok) return; const m = part[j], ko = key(m.from), kn = key(m.to), meta = r.meta || {};
        st.remote[kn] = { path: (meta.path_display || m.to).replace(/^\/+/, ''), rev: meta.rev || (st.remote[ko] || {}).rev, hash: meta.content_hash || (st.remote[ko] || {}).hash };
        st.base[kn] = st.base[ko]; delete st.remote[ko]; delete st.base[ko]; delete st.local[ko]; ok.push(m); });
      if (onProgress) onProgress(Math.min(i + B, moves.length), moves.length);
      await this.saveState();
    }
    return ok;
  }
  // dump: una fotografia del vault per settimana, in .aika-dump/AAAA-MM-GG.zip (lunedì della settimana)
  dumps() { return Object.keys(this.st.remote || {}).filter(k => k.startsWith(DUMP_DIR + '/') && /\.zip$/.test(k)).map(k => ({ key: k, path: this.st.remote[k].path, date: k.slice(DUMP_DIR.length + 1, -4) })).sort((a, b) => b.date.localeCompare(a.date)); }
  async loadDump(key) { const R = this.st.remote[key]; if (!R) throw new Error('Fotografia non trovata'); return unzipSync((await this.api.download('/' + R.path)).data); }
  async refreshPack(force) {
    if (this.packing || !this.api.upload) return false;
    const R = this.st.remote[PACK], week = 7 * 864e5;
    const keys = Object.keys(this.st.remote).filter(k => !k.split('/').some(x => x.startsWith('.')));
    const needPack = force || ((!R || Date.now() - (this.st.packAt || 0) >= week) && keys.length >= 300);
    const dumpKey = DUMP_DIR + '/' + mondayKey(Date.now()) + '.zip', needDump = !!keys.length && !this.st.remote[dumpKey];
    if (!needPack && !needDump) return false;
    if (keys.some(k => this.st.base[k] !== this.st.remote[k].hash)) return false; // non ancora allineato
    this.packing = true;
    try {
      const files = {};
      for (const k of keys) { try { files[this.st.remote[k].path] = await readLocal(this.root, this.st.remote[k].path); } catch (e) { return false; } }
      const data = zipSync(files, { level: 6 });
      // la fotografia settimanale tiene solo i testi e gli schizzi: foto e PDF cambiano di rado e restano tra le versioni di Dropbox
      const text = Object.fromEntries(Object.entries(files).filter(([p]) => /\.(md|svg|csv|txt)$/i.test(p)));
      const dumpData = Object.keys(text).length === Object.keys(files).length ? data : zipSync(text, { level: 6 });
      const put = async (key, rev, body = data) => { const meta = await this.api.upload('/' + key, body, rev); this.st.remote[key] = { path: meta.path_display.replace(/^\/+/, ''), rev: meta.rev, hash: meta.content_hash }; };
      let done = false;
      if (needDump) { try { await put(dumpKey, undefined, dumpData); done = true; } catch (e) { if (e.status !== 409) throw e; this.st.remote[dumpKey] = this.st.remote[dumpKey] || { path: dumpKey }; } } // 409: un altro dispositivo l'ha già fatta
      if (needPack) { try { await put(PACK, R && R.rev); done = true; } catch (e) { if (e.status !== 409) throw e; } this.st.packAt = Date.now(); }
      await this.saveState();
      return done;
    } finally { this.packing = false; }
  }
  async bulkDown(downs) {
    const got = new Set();
    try {
      let zip = null;
      if (this.st.remote[PACK]) try { zip = (await this.api.download('/' + this.st.remote[PACK].path)).data; } catch (e) { zip = null; }
      if (!zip && downs.length >= 300 && this.api.downloadZip) zip = await this.api.downloadZip('');
      if (!zip) return got;
      const files = unzipSync(zip);
      const names = Object.keys(files).filter(n => !n.endsWith('/'));
      const pre = names.length && names.every(n => n.includes('/') && n.split('/')[0] === names[0].split('/')[0]) ? names[0].split('/')[0] + '/' : '';
      const byKey = new Map(names.map(n => [key(n.slice(pre.length)), n])), byName = new Map(names.map(n => [bn(n).toLowerCase(), n]));
      for (const a of downs) {
        const n = byKey.get(a.k) || byName.get(bn(a.k)), R = this.st.remote[a.k]; if (!n || !R) continue;
        const data = files[n], hash = await contentHash(data);
        if (hash !== R.hash) continue; // nel frattempo è cambiato: lo scarica da solo
        const mod = await writeLocal(this.root, a.path, data);
        this.st.base[a.k] = hash; this.st.local[a.k] = { mod, size: data.length, hash }; got.add(a.k);
      }
    } catch (e) { /* archivio non disponibile (troppi file, cartella principale…): si scarica un file alla volta */ }
    return got;
  }
  async uploadPart(part, failed) {
    const { st } = this, items = [];
    for (const a of part) { try { items.push({ a, path: '/' + a.path, data: await readLocal(this.root, a.path), rev: a.rev }); } catch (e) { /* sparito nel frattempo */ } }
    if (!items.length) return;
    const res = await this.api.uploadBatch(items);
    res.forEach((r, j) => { const { a } = items[j];
      if (r.ok) { st.remote[a.k] = { path: r.meta.path_display.replace(/^\/+/, ''), rev: r.meta.rev, hash: r.meta.content_hash }; st.base[a.k] = r.meta.content_hash; }
      else if (r.conflict) this.again = true; // cambiato su Dropbox nel frattempo: si riprova al prossimo giro
      else failed.push({ path: a.path, error: r.error });
    });
  }
  async loadStateOnce() { if (!this.loaded) { await this.loadState(); this.loaded = true; } }
  async apply(a) {
    const { st, api, root } = this;
    if (a.t === 'same') { st.base[a.k] = a.hash; return false; }
    if (a.t === 'forget') { delete st.base[a.k]; return false; }
    if (a.t === 'down') {
      const { data, meta } = await api.download('/' + a.path);
      const mod = await writeLocal(root, a.path, data);
      const hash = meta.content_hash || await contentHash(data);
      st.base[a.k] = hash; st.local[a.k] = { mod, size: data.length, hash };
      if (meta.rev) st.remote[a.k] = { path: a.path, rev: meta.rev, hash };
      return true;
    }
    if (a.t === 'up') {
      const data = await readLocal(root, a.path);
      try {
        const m = await api.upload('/' + a.path, data, a.rev);
        st.remote[a.k] = { path: m.path_display.replace(/^\/+/, ''), rev: m.rev, hash: m.content_hash };
        st.base[a.k] = m.content_hash;
      } catch (e) { if (e.status === 409) { this.again = true; return false; } throw e; } // cambiato su Dropbox nel frattempo: si riprova
      return false;
    }
    if (a.t === 'delremote') { await api.remove('/' + a.path); delete st.remote[a.k]; delete st.base[a.k]; return false; }
    if (a.t === 'dellocal') { await removeLocal(root, a.path); delete st.base[a.k]; delete st.local[a.k]; return true; }
    if (a.t === 'mv') {
      const data = await readLocal(root, a.from), mod = await writeLocal(root, a.path, data); await removeLocal(root, a.from);
      delete st.base[a.fromk]; delete st.local[a.fromk]; st.base[a.k] = a.hash; st.local[a.k] = { mod, size: data.length, hash: a.hash };
      return true;
    }
    if (a.t === 'conflict') {
      // la versione locale si salva come copia in conflitto (verrà caricata al prossimo giro), l'originale prende quella di Dropbox
      const mine = await readLocal(root, a.path);
      // file ricavati (il riepilogo per Claude): niente copie, vince la versione di questo dispositivo
      if (this.derived && this.derived(a.k)) { const m = await api.upload('/' + a.rpath, mine, st.remote[a.k] && st.remote[a.k].rev); st.remote[a.k] = { path: m.path_display.replace(/^\/+/, ''), rev: m.rev, hash: m.content_hash }; st.base[a.k] = m.content_hash; return false; }
      const { data, meta } = await api.download('/' + a.rpath);
      let same = false; try { same = !!(this.equiv && this.equiv(a.path, mine, data)); } catch (e) { /* */ }
      // prima di fare una copia si prova a unire le due versioni (modifiche su proprietà diverse, stop da una parte…)
      if (!same && this.merge) {
        let merged = null;
        try { const dec = new TextDecoder(); merged = this.merge(a.rpath, await this.baseText(a.rpath, st.base[a.k]), dec.decode(mine), dec.decode(data)); } catch (e) { merged = null; }
        if (merged != null) {
          const out = new TextEncoder().encode(merged);
          if (a.rpath !== a.path) await removeLocal(root, a.path);
          const mod = await writeLocal(root, a.rpath, out);
          const rh = meta.content_hash || await contentHash(data);
          st.local[a.k] = { mod, size: out.length, hash: await contentHash(out) };
          if (st.local[a.k].hash === rh) { st.base[a.k] = rh; return true; } // l'unione coincide con la versione di Dropbox
          try {
            const m = await api.upload('/' + a.rpath, out, meta.rev);
            st.remote[a.k] = { path: m.path_display.replace(/^\/+/, ''), rev: m.rev, hash: m.content_hash }; st.base[a.k] = m.content_hash;
          } catch (e) { if (e.status === 409) this.again = true; else throw e; } // cambiato ancora su Dropbox: si riunisce al prossimo giro
          return true;
        }
      }
      if (!same) await writeLocal(root, conflictName(a.path), mine);
      if (a.rpath !== a.path) await removeLocal(root, a.path);
      const mod = await writeLocal(root, a.rpath, data);
      const hash = meta.content_hash || await contentHash(data);
      st.base[a.k] = hash; st.local[a.k] = { mod, size: data.length, hash };
      if (!same) this.again = true;
      return true;
    }
    return false;
  }
}
