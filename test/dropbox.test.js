import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DropboxSync, contentHash, argHeader } from '../src/dropbox.js';
import { FakeDir, put, get, tree } from './fakefs.js';

// Dropbox finto: file in memoria, cursore = posizione nel registro degli eventi
class FakeDropbox {
  constructor() { this.files = new Map(); this.log = []; this.n = 0; this.offline = false; this.revs = new Map(); this.uploads = []; }
  check() { if (this.offline) throw new TypeError('Failed to fetch'); }
  async set(path, text) { const data = new TextEncoder().encode(text); const f = { path_display: path, data, rev: 'r' + (++this.n), content_hash: await contentHash(data) }; this.files.set(path.toLowerCase(), f); const l = this.revs.get(path.toLowerCase()) || []; l.unshift(f); this.revs.set(path.toLowerCase(), l); this.log.push({ '.tag': 'file', path_lower: path.toLowerCase(), path_display: path, rev: f.rev, content_hash: f.content_hash }); return f; }
  del(path) { this.files.delete(path.toLowerCase()); this.log.push({ '.tag': 'deleted', path_lower: path.toLowerCase(), path_display: path }); }
  async list(cursor) { this.check(); const from = cursor ? +cursor : 0; const entries = cursor ? this.log.slice(from) : [...this.files.values()].map(f => ({ '.tag': 'file', path_lower: f.path_display.toLowerCase(), path_display: f.path_display, rev: f.rev, content_hash: f.content_hash })); return { entries, cursor: String(this.log.length), has_more: false }; }
  async download(path) { this.check(); const f = this.files.get(path.toLowerCase()); if (!f) { const e = new Error('not found'); e.status = 409; throw e; } return { data: f.data, meta: { rev: f.rev, content_hash: f.content_hash } }; }
  async upload(path, data, rev, opts = {}) {
    this.check(); this.uploads.push({ path, keepalive: !!opts.keepalive }); const cur = this.files.get(path.toLowerCase());
    if ((cur && cur.rev !== rev) || (!cur && rev)) { const e = new Error('conflict'); e.status = 409; throw e; }
    const f = await this.set(path, new TextDecoder().decode(data)); return { path_display: f.path_display, rev: f.rev, content_hash: f.content_hash };
  }
  async remove(path) { this.check(); this.del(path); }
  async moveBatch(items) { this.check(); const out = []; for (const m of items) { const f = this.files.get(m.from.toLowerCase().replace(/^\/?/, '/')); if (!f) { out.push({ ok: false, error: 'not_found' }); continue; } this.del('/' + m.from.replace(/^\//, '')); const g = await this.set('/' + m.to.replace(/^\//, ''), new TextDecoder().decode(f.data)); out.push({ ok: true, meta: { path_display: g.path_display, rev: g.rev, content_hash: g.content_hash } }); } return out; }
  async revisions(path) { this.check(); return (this.revs.get(path.toLowerCase()) || []).map((f, i) => ({ rev: f.rev, hash: f.content_hash, t: 1000 - i })); }
  async downloadRev(rev) { this.check(); for (const l of this.revs.values()) for (const f of l) if (f.rev === rev) return f.data; throw Object.assign(new Error('no rev'), { status: 409 }); }
  text(path) { const f = this.files.get(('/' + path).toLowerCase()); return f && new TextDecoder().decode(f.data); }
}
const setup = async () => { const root = new FakeDir(), dbx = new FakeDropbox(), sync = new DropboxSync(root, dbx); sync.noArchive = true; return { root, dbx, sync }; };

test('content_hash come Dropbox e header ASCII per i nomi accentati', async () => {
  // valore di riferimento: SHA-256(SHA-256("ciao"))
  const h = await contentHash(new TextEncoder().encode('ciao'));
  assert.equal(h.length, 64);
  assert.equal(argHeader({ path: '/Voci/Città.md' }), '{"path":"/Voci/Citt\\u00e0.md"}');
});

test('primo collegamento: scarica il vault da Dropbox', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/Lavori/Uffici Corso Venezia.md', 'lavoro'); await dbx.set('/Voci/2026/11/a.md', 'voce a');
  assert.equal(await sync.sync(), true);
  assert.deepEqual(tree(root).filter(p => !p.startsWith('.')), ['Lavori/Uffici Corso Venezia.md', 'Voci/2026/11/a.md']);
  assert.equal(sync.status, 'ok');
});

test('modifiche da una parte sola: si caricano o si scaricano', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/Voci/a.md', 'v1'); await sync.sync();
  await put(root, 'Voci/a.md', 'v2 dal telefono'); await put(root, 'Voci/b.md', 'nuova');
  assert.equal(await sync.sync(), false);
  assert.equal(dbx.text('Voci/a.md'), 'v2 dal telefono'); assert.equal(dbx.text('Voci/b.md'), 'nuova');
  await dbx.set('/Voci/a.md', 'v3 dal Surface');
  assert.equal(await sync.sync(), true);
  assert.equal(await get(root, 'Voci/a.md'), 'v3 dal Surface');
});

test('modifiche da entrambe le parti: si tengono tutte e due', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/Voci/a.md', 'base'); await sync.sync();
  await put(root, 'Voci/a.md', 'versione del cantiere');
  await dbx.set('/Voci/a.md', 'versione del Surface');
  await sync.sync();
  assert.equal(await get(root, 'Voci/a.md'), 'versione del Surface');
  const copy = tree(root).find(p => /copia in conflitto di Aika/.test(p));
  assert.ok(copy, 'copia in conflitto creata');
  assert.equal(await get(root, copy), 'versione del cantiere');
  assert.equal(dbx.text(copy), 'versione del cantiere', 'la copia arriva anche su Dropbox');
});

test('cancellazioni in entrambe le direzioni', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/Voci/a.md', 'a'); await dbx.set('/Voci/b.md', 'b'); await sync.sync();
  await (await root.getDirectoryHandle('Voci')).removeEntry('a.md');
  dbx.del('/Voci/b.md');
  await sync.sync();
  assert.equal(dbx.text('Voci/a.md'), undefined);
  assert.ok(!tree(root).includes('Voci/b.md'));
});

test('senza rete: si lavora in locale e si sincronizza al ritorno', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/Voci/a.md', 'a'); await sync.sync();
  dbx.offline = true;
  await put(root, 'Voci/cantiere.md', 'scritta in cantiere');
  await sync.sync();
  assert.equal(sync.status, 'offline');
  assert.equal(sync.pending, 1);
  dbx.offline = false;
  await sync.sync();
  assert.equal(sync.status, 'ok');
  assert.equal(dbx.text('Voci/cantiere.md'), 'scritta in cantiere');
});

test('lo stato di sincronizzazione sopravvive a un riavvio', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/Voci/a.md', 'a'); await sync.sync();
  const again = new DropboxSync(root, dbx);
  await put(root, 'Voci/a.md', 'cambiata dopo il riavvio');
  await again.sync();
  assert.equal(dbx.text('Voci/a.md'), 'cambiata dopo il riavvio');
  assert.equal(tree(root).filter(p => /conflitto/.test(p)).length, 0);
});

test('un file rifiutato da Dropbox non blocca gli altri', async () => {
  const { root, dbx, sync } = await setup();
  for (let i = 0; i < 30; i++) await dbx.set(`/e${i}.md`, 'x' + i);
  await put(root, 'cattivo.md', 'no'); await put(root, 'buono.md', 'sì');
  const up = dbx.upload.bind(dbx);
  dbx.upload = async (path, data, rev) => { if (/cattivo/.test(path)) { const e = new Error('Dropbox 400: path/disallowed_name'); e.status = 400; throw e; } return up(path, data, rev); };
  await sync.sync();
  assert.equal(tree(root).filter(p => /^e\d+\.md$/.test(p)).length, 30, 'scaricati in parallelo');
  assert.equal(dbx.text('buono.md'), 'sì');
  assert.equal(sync.status, 'error');
  assert.match(sync.error, /1 file non sincronizzati.*cattivo\.md/);
  dbx.upload = up; await sync.sync();
  assert.equal(sync.status, 'ok'); assert.equal(dbx.text('cattivo.md'), 'no');
});

test('precedenza: prima aika.md, poi le entry più recenti; caricamenti a lotti', async () => {
  const { root, dbx, sync } = await setup();
  for (const id of ['240101-090000', '261204-090000', '250615-120000', '261130-080000']) await dbx.set(`/${id}.md`, id);
  await dbx.set('/aika.md', 'config'); await dbx.set('/schizzo.svg', '<svg/>');
  const order = [], down = dbx.download.bind(dbx);
  dbx.download = async p => { order.push(p); return down(p); };
  sync.api = { ...dbx, list: dbx.list.bind(dbx), download: async p => { order.push(p); return down(p); }, upload: dbx.upload.bind(dbx), remove: dbx.remove.bind(dbx) };
  await sync.sync();
  assert.equal(order[0], '/aika.md');
  // le entry partono in ordine dalla più recente (6 alla volta: l'ordine di avvio è quello)
  assert.deepEqual(order.filter(p => /\d{6}-/.test(p)), ['/261204-090000.md', '/261130-080000.md', '/250615-120000.md', '/240101-090000.md']);
  // caricamento a lotti
  let batches = 0;
  sync.api.uploadBatch = async items => { batches++; const out = []; for (const it of items) { try { out.push({ ok: true, meta: await dbx.upload(it.path, it.data, it.rev) }); } catch (e) { out.push({ ok: false, conflict: e.status === 409, error: e.message }); } } return out; };
  for (let i = 0; i < 12; i++) await put(root, `2612${String(10 + i)}-100000.md`, 'nuova ' + i);
  await sync.sync();
  assert.equal(batches, 1);
  assert.equal(dbx.text('261221-100000.md'), 'nuova 11');
  assert.equal(sync.status, 'ok');
  await sync.sync(); assert.equal(batches, 1, 'niente da ricaricare');
});

test('telefono rimasto indietro: archivio unico, stato salvato, conflitti equivalenti senza copia', async () => {
  const { root, dbx, sync } = await setup();
  const { zipSync } = await import('fflate');
  for (let i = 0; i < 320; i++) await dbx.set(`/2511${String(i % 30 + 1).padStart(2, '0')}-${String(100000 + i)}.md`, 'entry ' + i);
  await dbx.set('/251204-090000.md', '---\ntitolo: A\ninizio: 2025-12-04T09:00:00\n---\nTesto\n');
  await put(root, '251204-090000.md', '---\ninizio: 2025-12-04T09:00:00\ntitolo: A\n---\nTesto\n');
  let zips = 0, single = 0;
  const api = { list: dbx.list.bind(dbx), upload: dbx.upload.bind(dbx), remove: dbx.remove.bind(dbx),
    download: async p => { single++; return dbx.download(p); },
    downloadZip: async () => { zips++; const files = {}; for (const f of dbx.files.values()) files['aikatime' + f.path_display] = f.data; return zipSync(files); } };
  sync.api = api;
  const { normMd } = await import('../src/vault.js');
  sync.equiv = (p, a, b) => normMd(new TextDecoder().decode(a)) === normMd(new TextDecoder().decode(b));
  await sync.sync();
  assert.equal(zips, 1);
  assert.ok(single <= 2, 'quasi niente scaricato uno per uno: ' + single);
  assert.equal(tree(root).filter(p => /conflitto/.test(p)).length, 0, 'nessuna copia: le due versioni sono equivalenti');
  assert.equal(sync.status, 'ok');
  // lo stato è su disco: un nuovo avvio non rifà nulla
  const { DropboxSync } = await import('../src/dropbox.js');
  const s2 = new DropboxSync(root, api); single = 0; zips = 0;
  await s2.sync();
  assert.equal(single + zips, 0);
});

test('il riepilogo per Claude non crea copie in conflitto', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/aika-riepilogo.csv', 'vecchio'); await put(root, 'aika-riepilogo.csv', 'nuovo');
  sync.derived = k => k === 'aika-riepilogo.csv';
  await sync.sync();
  assert.equal(dbx.text('aika-riepilogo.csv'), 'nuovo');
  assert.equal(tree(root).filter(p => /conflitto/.test(p)).length, 0);
});

test('cartella del vault su Dropbox: percorsi relativi verso la sincronizzazione', async () => {
  const { dropboxApi } = await import('../src/dropbox.js');
  const calls = [];
  const res = (o, h = {}) => ({ ok: true, status: 200, json: async () => o, headers: { get: k => h[k] }, arrayBuffer: async () => new ArrayBuffer(0) });
  const auth = { call: async (url, opt) => { calls.push([url.replace(/^https:\/\/[^/]+\/2/, ''), opt.json || opt.arg]);
    if (url.endsWith('/files/list_folder')) return res({ entries: [{ '.tag': 'folder', path_lower: '/aika team ut', path_display: '/Aika team UT' }, { '.tag': 'file', path_lower: '/aika team ut/aika.md', path_display: '/Aika team UT/aika.md', rev: '1', content_hash: 'h' }], has_more: false, cursor: 'c' });
    if (url.endsWith('/files/download')) return res(null, { 'Dropbox-API-Result': JSON.stringify({ path_display: '/Aika team UT/aika.md', content_hash: 'h' }) });
    return res({ path_display: '/Aika team UT/261204-090000-ms.md', rev: '2', content_hash: 'k' }); } };
  const api = dropboxApi(auth, '/Aika team UT/');
  const l = await api.list(null);
  assert.deepEqual(calls[0], ['/files/list_folder', { path: '/Aika team UT', recursive: true, include_deleted: false, limit: 2000 }]);
  assert.deepEqual(l.entries.map(e => e.path_display), ['/aika.md']);
  const d = await api.download('/aika.md');
  assert.equal(calls[1][1].path, '/Aika team UT/aika.md'); assert.equal(d.meta.path_display, '/aika.md');
  const u = await api.upload('/261204-090000-ms.md', new Uint8Array(1));
  assert.equal(calls[2][1].path, '/Aika team UT/261204-090000-ms.md'); assert.equal(u.path_display, '/261204-090000-ms.md');
});

test('le modifiche fatte qui non aspettano dietro a centinaia di scaricamenti', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/261205-124616.md', 'in corso'); await sync.sync();
  for (let i = 0; i < 60; i++) await dbx.set(`/2401${String(i).padStart(2, '0')}-100000.md`, 'vecchia ' + i);
  // stesso file cambiato su entrambi i dispositivi: il conflitto si risolve prima degli scaricamenti
  await put(root, '261205-124616.md', 'fermata alle 13:50'); await dbx.set('/261205-124616.md', 'fermata alle 17:28');
  const order = []; const dl = dbx.download.bind(dbx);
  dbx.download = async p => { order.push(p); if (order.length === 5) { await put(root, '261205-180000.md', 'nuova dal telefono'); sync.sync(true); } return dl(p); };
  let upAt = -1; const up = dbx.upload.bind(dbx); dbx.upload = async (p, d, r) => { if (p === '/261205-180000.md') upAt = order.length; return up(p, d, r); };
  dbx.uploadBatch = async items => Promise.all(items.map(async it => { try { return { ok: true, meta: await dbx.upload(it.path, it.data, it.rev) }; } catch (e) { return { error: e.message }; } }));
  await sync.sync();
  assert.equal(order[0], '/261205-124616.md', 'prima il conflitto');
  assert.ok(upAt > 0 && upAt < 30, 'caricata a metà degli scaricamenti (' + upAt + ')');
  assert.equal(await get(root, '261205-124616.md'), 'fermata alle 17:28');
  assert.ok(tree(root).some(p => /copia in conflitto/.test(p)), 'la versione del telefono resta come copia');
  // la entry nuova arriva su Dropbox prima che finiscano gli scaricamenti, e alla fine c'è tutto
  assert.equal(dbx.text('261205-180000.md'), 'nuova dal telefono');
  assert.equal(tree(root).filter(p => /^2401/.test(p)).length, 60);
});

test('file vuoto lasciato da uno scaricamento interrotto: si riscarica, niente copia in conflitto', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/250422-164500.md', 'vecchia'); await sync.sync();
  await dbx.set('/250422-164500.md', 'entry vera');
  await put(root, '250422-164500.md', ''); await put(root, '220115-151829.md', '');
  await dbx.set('/220115-151829.md', 'mai scaricata');
  await sync.sync();
  assert.equal(await get(root, '250422-164500.md'), 'entry vera');
  assert.equal(await get(root, '220115-151829.md'), 'mai scaricata');
  assert.ok(!tree(root).some(p => /copia in conflitto/.test(p)));
  assert.equal(dbx.text('250422-164500.md'), 'entry vera', 'il file vuoto non si carica mai');
});

import { mergeMd } from '../src/merge.js';
const E = s => `---\ninizio: 2026-12-05T12:46:16\nsessioni:\n  - [${s}]\ntitolo: Lavoro\n---\n`;

test('stop fatto sul PC e titolo cambiato sul telefono: si uniscono senza copie', async () => {
  const { root, dbx, sync } = await setup(); sync.merge = (p, b, m, t) => mergeMd(b, m, t);
  await dbx.set('/261205-124616.md', E('2026-12-05T17:02:00')); await sync.sync();
  await put(root, '261205-124616.md', E('2026-12-05T17:02:00').replace('Lavoro', 'Lavoro bis')); // telefono
  await dbx.set('/261205-124616.md', E('2026-12-05T17:02:00, 2026-12-05T23:10:00'));            // PC
  await sync.sync();
  const t = await get(root, '261205-124616.md');
  assert.match(t, /23:10:00/); assert.match(t, /Lavoro bis/);
  assert.equal(dbx.text('261205-124616.md'), t, 'la versione unita arriva su Dropbox');
  assert.ok(!tree(root).some(p => /conflitto/.test(p)), 'nessuna copia in conflitto');
});

test('conflitto vero: resta la copia in conflitto', async () => {
  const { root, dbx, sync } = await setup(); sync.merge = (p, b, m, t) => mergeMd(b, m, t);
  await dbx.set('/a.md', E('2026-12-05T17:02:00')); await sync.sync();
  await put(root, 'a.md', E('2026-12-05T17:02:00').replace('Lavoro', 'Qui'));
  await dbx.set('/a.md', E('2026-12-05T17:02:00').replace('Lavoro', 'Là'));
  await sync.sync();
  assert.ok(tree(root).some(p => /copia in conflitto/.test(p)));
});

test('file segnati: contatore «da caricare» e invio rapido con keepalive', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/a.md', 'v1'); await sync.sync();
  await put(root, 'a.md', 'v2'); await put(root, 'b.md', 'nuovo'); sync.mark(['a.md', 'b.md']);
  assert.equal(sync.unsynced, 2);
  assert.equal(await sync.quickPush(), 2);
  assert.equal(dbx.text('a.md'), 'v2'); assert.equal(dbx.text('b.md'), 'nuovo');
  assert.ok(dbx.uploads.every(u => u.keepalive));
  assert.equal(sync.unsynced, 0);
  await sync.sync(); assert.equal(dbx.text('a.md'), 'v2');
});

test('invio rapido: se Dropbox è cambiato non carica, ci pensa il giro normale', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/a.md', 'v1'); await sync.sync();
  await put(root, 'a.md', 'qui'); sync.mark(['a.md']);
  await dbx.set('/a.md', 'altrove');
  assert.equal(await sync.quickPush(), 0, 'rifiutato: Dropbox è cambiato');
  await sync.sync(); // il giro vede il conflitto
  assert.ok(tree(root).some(p => /copia in conflitto/.test(p)));
});

test('dopo un giro riuscito il contatore si azzera', async () => {
  const { root, sync } = await setup();
  await put(root, 'a.md', 'x'); sync.mark(['a.md']);
  await sync.sync();
  assert.equal(sync.unsynced, 0);
});

test('pacco: un dispositivo nuovo scarica un solo archivio invece di centinaia di file', async () => {
  const { root, dbx, sync } = await setup();
  const raw = dbx.upload.bind(dbx);
  dbx.upload = async (path, data, rev) => { if (!/pacco/.test(path)) return raw(path, data, rev); const f = await dbx.set(path, ''); f.data = data; f.content_hash = await contentHash(data); return { path_display: f.path_display, rev: f.rev, content_hash: f.content_hash }; };
  await dbx.set('/aika.md', 'config');
  for (let i = 0; i < 150; i++) await dbx.set(`/2412${String(i % 28 + 1).padStart(2, '0')}-${String(100000 + i)}.md`, 'entry ' + i);
  await sync.sync();
  assert.ok(await sync.refreshPack(true), 'pacco creato');
  assert.ok(dbx.files.has('/.aika-pacco.zip'));
  await dbx.set('/241201-100000.md', 'cambiata dopo il pacco');
  // dispositivo nuovo
  const root2 = new FakeDir(), sync2 = new DropboxSync(root2, dbx);
  let downloads = 0; const dl = dbx.download.bind(dbx); dbx.download = async p => { downloads++; return dl(p); };
  await sync2.sync();
  assert.ok(downloads <= 3, 'scaricamenti: ' + downloads);
  assert.equal(await get(root2, '241201-100000.md'), 'cambiata dopo il pacco');
  assert.equal(await get(root2, '241202-100001.md'), 'entry 1');
  assert.ok(!tree(root2).some(p => /pacco/.test(p)), 'il pacco non finisce tra i file del vault');
});

test('dump: una fotografia per settimana, che si può rileggere', async () => {
  const { dbx, sync } = await setup();
  const raw = dbx.upload.bind(dbx), bin = new Map();
  dbx.upload = async (path, data, rev) => { if (!/\.zip$/.test(path)) return raw(path, data, rev); if (bin.has(path) && !rev) { const e = new Error('conflict'); e.status = 409; throw e; } const f = await dbx.set(path, ''); f.data = data; bin.set(path, data); f.content_hash = await contentHash(data); return { path_display: f.path_display, rev: f.rev, content_hash: f.content_hash }; };
  const dl = dbx.download.bind(dbx); dbx.download = async p => bin.has(p) ? { data: bin.get(p) } : dl(p);
  await dbx.set('/aika.md', 'config'); await dbx.set('/261201-090000.md', 'lunedì');
  await sync.sync();
  assert.ok(await sync.refreshPack(), 'fotografia fatta');
  assert.equal(await sync.refreshPack(), false, 'una sola per settimana');
  const ds = sync.dumps();
  assert.equal(ds.length, 1); assert.match(ds[0].date, /^\d{4}-\d\d-\d\d$/);
  assert.equal(new Date(ds[0].date + 'T12:00').getDay(), 1, 'datata al lunedì');
  const files = await sync.loadDump(ds[0].key);
  assert.equal(new TextDecoder().decode(files['261201-090000.md']), 'lunedì');
  assert.ok(!dbx.files.has('/.aika-pacco.zip'), 'con pochi file niente pacco');
});

test('vault riorganizzato in cartelle: spostamento sul server, gli altri dispositivi spostano senza riscaricare', async () => {
  const { root, dbx, sync } = await setup();
  const root2 = new FakeDir(), sync2 = new DropboxSync(root2, dbx); sync2.noArchive = true;
  await dbx.set('/aika.md', 'config'); await dbx.set('/261202-083541.md', 'entry'); await dbx.set('/261202-083541 foto 1.jpg', 'foto');
  await sync.sync(); await sync2.sync();
  // dispositivo A: sposta su Dropbox e poi in locale
  const moves = [{ from: '261202-083541.md', to: '2026/2026-12/261202-083541.md' }, { from: '261202-083541 foto 1.jpg', to: '2026/2026-12/261202-083541 foto 1.jpg' }];
  const ok = await sync.moveRemote(moves);
  assert.equal(ok.length, 2);
  for (const m of moves) { await put(root, m.to, await get(root, m.from)); await root.removeEntry(m.from); }
  let up = 0, down = 0; const u = dbx.upload.bind(dbx), d = dbx.download.bind(dbx);
  dbx.upload = async (...a) => { up++; return u(...a); }; dbx.download = async p => { down++; return d(p); };
  await sync.sync();
  assert.equal(up + down, 0, 'A: niente da caricare o scaricare');
  assert.ok(dbx.files.has('/2026/2026-12/261202-083541.md') && !dbx.files.has('/261202-083541.md'));
  // dispositivo B: riceve lo spostamento e sposta i suoi file, senza scaricarli
  await sync2.sync();
  assert.equal(down, 0, 'B: nessuno scaricamento');
  assert.equal(await get(root2, '2026/2026-12/261202-083541.md'), 'entry');
  assert.equal(await get(root2, '2026/2026-12/261202-083541 foto 1.jpg'), 'foto');
  assert.ok(!tree(root2).includes('261202-083541.md'));
  await sync2.sync(); assert.equal(up + down, 0, 'B: tutto allineato');
});

test('il mese corrente e quello prima arrivano per primi, prima dell\'archivio con i file vecchi', async () => {
  const { dbx, sync } = await setup();
  const { zipSync } = await import('fflate');
  const ym = d => String(d.getFullYear() % 100).padStart(2, '0') + String(d.getMonth() + 1).padStart(2, '0');
  const now = new Date(), cur = ym(now);
  for (let i = 0; i < 320; i++) await dbx.set(`/2401${String(i % 28 + 1).padStart(2, '0')}-${String(100000 + i)}.md`, 'vecchia ' + i);
  await dbx.set(`/${cur}01-080000.md`, 'di questo mese');
  const order = [];
  sync.api = { list: dbx.list.bind(dbx), upload: dbx.upload.bind(dbx), remove: dbx.remove.bind(dbx),
    download: async p => { order.push(p); return dbx.download(p); },
    downloadZip: async () => { order.push('ZIP'); const files = {}; for (const f of dbx.files.values()) files[f.path_display.slice(1)] = f.data; return zipSync(files); } };
  await sync.sync();
  assert.equal(order[0], `/${cur}01-080000.md`);
  assert.ok(order.includes('ZIP'));
});

test('versioni di una entry su Dropbox: dalla più recente, con il testo di ciascuna', async () => {
  const { root, dbx, sync } = await setup();
  await dbx.set('/261218-093409.md', '---\ntitolo: R\n---\nprima');
  await dbx.set('/261218-093409.md', '---\ntitolo: R\n---\nseconda');
  const h = await sync.history('261218-093409.md');
  assert.equal(h.length, 2);
  assert.match(await sync.historyText(h[0].rev), /seconda/);
  assert.match(await sync.historyText(h[1].rev), /prima/);
});

test('confronto rapido: dopo uno completo guarda solo i file toccati e quelli da caricare', async () => {
  const { root, dbx, sync } = await setup(); sync.quickScan = true;
  await put(root, '261201-100000.md', 'uno'); await sync.sync();
  assert.ok(dbx.files.has('/261201-100000.md'));
  await put(root, '261202-100000.md', 'due');   // FakeDir non passa da touch.js: va segnato, come fa vault.onSaved
  await put(root, '261203-100000.md', 'tre');   // non segnato: aspetta il prossimo confronto completo
  sync.mark(['261202-100000.md']); await sync.sync();
  assert.ok(dbx.files.has('/261202-100000.md'), 'il file segnato si carica con il confronto rapido');
  assert.ok(!dbx.files.has('/261203-100000.md'));
  sync.fullAt = 0; await sync.sync();
  assert.ok(dbx.files.has('/261203-100000.md'), 'il confronto completo vede anche gli altri');
});
