import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vault } from '../src/vault.js';
import { parseHours, fhours } from '../src/format.js';
import { FakeDir, put, get, tree } from './fakefs.js';

const T = (d, h, m, s = 0) => new Date(2026, 11, d, h, m, s).getTime();

test('una entry per file, nome = data e ora di creazione, vault piatto', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  docs.p1 = { id: 'p1', kind: 'project', name: 'Uffici Corso Venezia', code: '24-118', color: '#2f6fde', ambito: 'lavoro' }; v.save(docs.p1);
  const id = v.newEntryId(T(2, 8, 35, 41));
  assert.equal(id, '261202-083541');
  docs[id] = { id, kind: 'entry', at: T(2, 8, 35, 41), sessions: [[T(2, 8, 35, 41), T(2, 10, 10, 3)], [T(2, 14, 0), T(2, 15, 0)]], title: 'Verifica esecutivi', project: 'p1', tags: ['controsoffitto', 'VMC'], note: 'Interferenza con i canali.', planned: 3 };
  v.save(docs[id]);
  await v.flush();
  assert.deepEqual(tree(root), ['261202-083541.md', 'aika.md']);
  const txt = await get(root, '261202-083541.md');
  console.log('\n' + txt);
  assert.match(txt, /inizio: 2026-12-02T08:35:41/);
  assert.match(txt, /- \[2026-12-02T08:35:41, 2026-12-02T10:10:03\]/);
  assert.match(txt, /durata: 2h34/);
  assert.match(txt, /progetto: Uffici Corso Venezia/);
  assert.match(txt, /tag: \[controsoffitto, VMC\]/);
  assert.match(txt, /pianificata: 3h/);
  assert.match(txt, /---\nInterferenza con i canali\.\n$/);
  // rilettura identica
  const d2 = {}, v2 = new Vault(root, d2); await v2.load();
  const e = d2[id];
  assert.equal(e.title, 'Verifica esecutivi');
  assert.equal(d2[e.project].name, 'Uffici Corso Venezia');
  assert.equal(e.sessions.length, 2);
  assert.equal(e.sessions[1][1] - e.sessions[1][0], 36e5);
  assert.deepEqual(e.tags, ['controsoffitto', 'VMC']);
  assert.equal(e.planned, 3);
  assert.equal(e.note, 'Interferenza con i canali.');
  // due entry nello stesso secondo
  docs[id] = e; assert.equal(v.newEntryId(T(2, 8, 35, 41)), '261202-083541-2');
});

test('sessione in corso, appunto senza tempo, pianificata futura', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  const A = '261202-090000', B = '261202-110000', C = '261202-120000';
  docs[A] = { id: A, kind: 'entry', at: T(2, 9, 0), sessions: [[T(2, 9, 0), null]], title: 'In corso', project: '', tags: [], note: '' };
  docs[B] = { id: B, kind: 'entry', at: T(2, 11, 0), sessions: [], title: 'Solo appunto', project: '', tags: [], note: 'idea' };
  docs[C] = { id: C, kind: 'entry', at: T(4, 9, 0), sessions: [], title: 'Computo', project: '', tags: [], note: '', planned: 2.5 };
  [A, B, C].forEach(k => v.save(docs[k])); await v.flush();
  assert.match(await get(root, A + '.md'), /- \[2026-12-02T09:00:00\]/);
  assert.doesNotMatch(await get(root, A + '.md'), /durata/);
  assert.doesNotMatch(await get(root, B + '.md'), /sessioni/);
  assert.match(await get(root, C + '.md'), /pianificata: 2h30/);
  const d2 = {}; await new Vault(root, d2).load();
  assert.deepEqual(d2[A].sessions, [[T(2, 9, 0), null]]);
  assert.equal(d2[C].planned, 2.5);
});

test('configurazione: progetti, regole, contesti, fasce, budget', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  docs.p1 = { id: 'p1', kind: 'project', name: 'Ullarc', code: '', color: '#ae3ec9', ambito: 'lavoro' };
  docs.p2 = { id: 'p2', kind: 'project', name: 'Casa nuova', code: '', color: '#0c8599', ambito: 'privato' };
  docs.s1 = { id: 's1', kind: 'slot', name: 'Weekend', days: [5, 6], from: '00:00', to: '00:00' };
  docs.settings = { id: 'settings', kind: 'settings', cap: 35, awake: 17, goals: { p2: { h: 10, t: 'min' } }, rules: [{ project: 'Ullarc', tag: '', ambito: 'attivismo politico' }], contexts: { completo: { hide: [] }, lavoro: { hide: ['privato', 'attivismo politico'] } }, views: [{ name: 'Casa: idee', f: { q: '', projects: ['p2'], themes: ['idee'], ambito: '', per: 'mese', from: '', to: '', solo: 'appunti' } }] };
  v.save(docs.settings); await v.flush();
  const cfg = await get(root, 'aika.md');
  console.log('\n' + cfg);
  assert.match(cfg, /regole:\n\s+- se:\n\s+progetto: Ullarc\n\s+allora:\n\s+ambito: attivismo politico/);
  assert.match(cfg, /lavoro:\n\s+nascondi: \[privato, attivismo politico\]/);
  assert.match(cfg, /completo: \{\}/);
  const d2 = {}; await new Vault(root, d2).load();
  const st = d2.settings, casa = Object.values(d2).find(o => o.name === 'Casa nuova');
  assert.equal(casa.ambito, 'privato');
  assert.deepEqual(st.rules, [{ project: 'Ullarc', tag: '', field: '', value: '', ambito: 'attivismo politico' }]);
  assert.deepEqual(st.contexts.lavoro.hide, ['privato', 'attivismo politico']);
  assert.deepEqual(st.goals[casa.id], { h: 10, t: 'min' });
  assert.match(cfg, /viste:\n\s+- nome: "Casa: idee"\n\s+filtri:\n\s+progetti: \[Casa nuova\]/);
  assert.deepEqual(st.views[0].f.projects, [casa.id]);
  assert.deepEqual(st.views[0].f.themes, ['idee']);
  assert.equal(st.views[0].f.per, 'mese');
  assert.equal(Object.values(d2).filter(o => o.kind === 'slot').length, 1);
});

test('rinominare un progetto aggiorna le entry che lo citano', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  docs.p1 = { id: 'p1', kind: 'project', name: 'Bergognone', ambito: 'lavoro' }; v.save(docs.p1);
  docs.e = { id: 'e', kind: 'entry', at: T(1, 9, 0), sessions: [], title: 'x', project: 'p1', tags: [], note: '' }; v.save(docs.e);
  await v.flush();
  docs.p1 = { ...docs.p1, name: 'Via Bergognone 31' }; v.save(docs.p1); await v.flush();
  assert.match(await get(root, 'e.md'), /progetto: Via Bergognone 31/);
});

test('legge entry scritte a mano e conserva proprietà e note libere', async () => {
  const root = new FakeDir();
  await put(root, '261130-140000.md', '---\ninizio: 2026-11-30T14:00\nfine: 2026-11-30T15:30\ntitolo: Sopralluogo vetrine\nprogetto: Showroom Brera\ntag: sopralluogo, serramenti\nstato: da rivedere\n---\nTelai fuori squadra.\n');
  await put(root, 'Appunti liberi.md', 'una nota qualunque');
  const docs = {}, v = new Vault(root, docs); await v.load();
  const e = docs['261130-140000'];
  assert.equal(e.title, 'Sopralluogo vetrine');
  assert.deepEqual(e.tags, ['sopralluogo', 'serramenti']);
  assert.equal(e.sessions[0][1] - e.sessions[0][0], 1.5 * 36e5);
  assert.equal(docs[e.project].name, 'Showroom Brera');
  v.save(e); await v.flush();
  const txt = await get(root, '261130-140000.md');
  assert.match(txt, /stato: da rivedere/);
  // aprire il vault non riscrive aika.md: un progetto citato solo nelle entry vive in memoria
  // (un dispositivo che riceve le entry prima di aika.md non deve creare copie in conflitto)
  assert.ok(!tree(root).includes('aika.md'));
  // se poi arriva un aika.md da un altro dispositivo, il progetto delle entry resta collegato
  await put(root, 'aika.md', '---\nprogetti:\n  - nome: Altro\n---\n');
  await v.rescan();
  assert.equal(docs[docs['261130-140000'].project].name, 'Showroom Brera');
  assert.ok(Object.values(docs).some(o => o.kind === 'project' && o.name === 'Altro'));
  assert.equal(await get(root, 'Appunti liberi.md'), 'una nota qualunque');
});

test('converte il formato precedente e archivia i file vecchi', async () => {
  const root = new FakeDir();
  await put(root, 'Lavori/Uffici Corso Venezia.md', '---\ntipo: lavoro\nid: p_old\ncommessa: 24-118\ncolore: "#2f6fde"\nsfera: lavoro\n---\nnote\n');
  await put(root, 'Lavori/Casa nuova.md', '---\ntipo: lavoro\nid: p_casa\nsfera: personale\n---\n');
  await put(root, 'Voci/2026/11/2026-11-24 0900 Verifica.md', '---\ntipo: voce\nid: e_1\nlavoro: "[[Uffici Corso Venezia]]"\ninizio: 2026-11-24T09:00:00\nfine: 2026-11-24T11:30:00\npianificazione: pl_1\n---\n# Verifica\n\nNodo [[controsoffitto]].\n\n![[Schizzo 1.svg]]\n');
  await put(root, 'Planner/Settimana 2026-11-23.md', '---\ntipo: planner\nsettimana: 2026-11-23\nvoci:\n  - id: pl_1\n    data: 2026-11-24\n    lavoro: "[[Uffici Corso Venezia]]"\n    ore: 3\n    cosa: Verifica\n  - id: pl_2\n    data: 2026-11-26\n    lavoro: "[[Casa nuova]]"\n    ore: 2\n---\n');
  await put(root, 'Diario/2026-11-24.md', '---\ntipo: giornata\ndata: 2026-11-24\nchiusa_alle: "19:05"\n---\nDomani [[VMC]].\n');
  await put(root, 'Impostazioni.md', '---\ntipo: impostazioni\nbudget:\n  tetto_lavoro: 32\nobiettivi:\n  - lavoro: "[[Casa nuova]]"\n    ore: 10\n    tipo: minimo\nfasce_protette:\n  - nome: Sera\n    giorni: [lun, mar]\n    dalle: "19:30"\n    alle: "06:00"\n---\nPerché 32 ore.\n');
  await put(root, 'Schizzi/2026/11/Schizzo 1.svg', '<svg/>');
  const docs = {}, v = new Vault(root, docs); await v.load();
  const files = tree(root);
  console.log(files.join('\n'));
  assert.ok(files.includes('261124-090000.md'));
  assert.ok(files.includes('261126-090000.md'), 'pianificazione senza tempo diventa entry');
  assert.ok(files.includes('261124-190500.md'), 'chiusura della giornata diventa entry');
  assert.ok(files.includes('aika.md'));
  assert.ok(files.includes('Schizzo 1.svg'), 'lo schizzo va nella radice');
  assert.ok(files.includes('Archivio formato precedente/Voci/2026/11/2026-11-24 0900 Verifica.md'));
  assert.ok(!files.some(p => /^(Voci|Lavori|Diario|Planner)\//.test(p) || p === 'Impostazioni.md'));
  const e = await get(root, '261124-090000.md');
  assert.match(e, /pianificata: 3h/); // pianificato ed effettivo nella stessa entry
  assert.match(e, /progetto: Uffici Corso Venezia/);
  assert.match(await get(root, '261124-190500.md'), /tipo: chiusura/);
  const cfg = await get(root, 'aika.md');
  assert.match(cfg, /ambito: privato/);
  assert.match(cfg, /tetto_lavoro: 32/);
  assert.match(cfg, /progetto: Casa nuova/);
  assert.match(cfg, /Perché 32 ore\./);
  // al riavvio non riconverte nulla
  const d2 = {}, v2 = new Vault(root, d2); await v2.load();
  assert.equal(v2.converted, 0);
  assert.equal(Object.values(d2).filter(o => o.kind === 'entry').length, 3);
});

test('importa il backup della prima versione', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  const n = v.importBackup([
    { id: 'p1', kind: 'project', name: 'Bergognone', sphere: 'lavoro', color: '#111' },
    { id: 'e1', kind: 'entry', project: 'p1', title: 'Consuntivo', start: T(1, 9, 0), end: T(1, 12, 0), note: 'ok' },
    { id: 'c_2026-12-01', kind: 'close', date: '2026-12-01', text: 'fine', at: T(1, 19, 0) },
  ]);
  await v.flush();
  assert.equal(n, 3);
  assert.deepEqual(tree(root), ['261201-090000.md', '261201-190000.md', 'aika.md']);
});

test('rilegge modifiche esterne e cancellazioni', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  docs['261202-090000'] = { id: '261202-090000', kind: 'entry', at: T(2, 9, 0), sessions: [], title: 'Prova', project: '', tags: [], note: 'a' };
  v.save(docs['261202-090000']); await v.flush();
  await put(root, '261202-090000.md', '---\ninizio: 2026-12-02T09:00:00\ntitolo: Prova\n---\nmodificata in Obsidian\n');
  await put(root, '261202-100000.md', '---\ntitolo: Nuova dal telefono\n---\n');
  assert.equal(await v.rescan(), true);
  assert.equal(docs['261202-090000'].note, 'modificata in Obsidian');
  assert.equal(docs['261202-100000'].at, T(2, 10, 0), 'senza inizio vale il nome del file');
  await root.removeEntry('261202-090000.md');
  await v.rescan();
  assert.equal(docs['261202-090000'], undefined);
});

test('ignora le copie in conflitto', async () => {
  const root = new FakeDir();
  await put(root, '261202-090000.md', '---\ntitolo: a\n---\noriginale\n');
  await put(root, "261202-090000 (copia in conflitto di Mauro 2026-12-02).md", '---\ntitolo: a\n---\naltra\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  assert.equal(Object.values(docs).filter(o => o.kind === 'entry').length, 1);
  assert.equal(v.conflicts.length, 1);
});

test('ore pianificate in testo', () => {
  assert.equal(parseHours('3h'), 3); assert.equal(parseHours('2h30'), 2.5); assert.equal(parseHours('90m'), 1.5); assert.equal(parseHours('1,5'), 1.5); assert.equal(parseHours(2), 2);
  assert.equal(fhours(2.5), '2h30'); assert.equal(fhours(3), '3h');
});

test('campi personalizzati: committente, campi di progetto e di entry, regole e viste per campo', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  docs.p1 = { id: 'p1', kind: 'project', name: '3VSM', code: '25-01', client: 'Goldman Sachs', color: '#2f6fde', ambito: 'lavoro', fields: { citta: 'Milano', mq: 4200 } };
  const id = '261204-091500';
  docs[id] = { id, kind: 'entry', at: T(4, 9, 15), sessions: [], title: 'Appunto in riunione', project: 'p1', tags: [], note: 'x', fields: { fase: 'cantiere', urgente: true } };
  docs.settings = { ...docs.settings, defs: { project: [{ name: 'citta', type: 'testo', options: [] }, { name: 'mq', type: 'numero', options: [] }], entry: [{ name: 'fase', type: 'scelta', options: ['rilievo', 'progetto', 'cantiere'] }, { name: 'urgente', type: 'sì/no', options: [] }] },
    rules: [{ project: '', tag: '', field: 'progetto.committente', value: 'Goldman Sachs', ambito: 'riservato' }],
    views: [{ name: 'Cantiere', f: { q: '', projects: [], themes: [], ambito: '', per: 'tutto', from: '', to: '', solo: '', fields: [{ k: 'fase', v: 'cantiere' }] } }] };
  v.save(docs.settings); v.save(docs[id]); await v.flush();
  const e = await get(root, id + '.md'), cfg = await get(root, 'aika.md');
  console.log('\n' + e + '\n' + cfg);
  assert.match(e, /fase: cantiere\nurgente: true/);
  assert.match(cfg, /committente: Goldman Sachs\n\s+citta: Milano\n\s+mq: 4200/);
  assert.match(cfg, /campi:\n\s+progetti:\n\s+- nome: citta/);
  assert.match(cfg, /opzioni: \[rilievo, progetto, cantiere\]/);
  assert.match(cfg, /campo: progetto\.committente\n\s+valore: Goldman Sachs/);
  const d2 = {}; await new Vault(root, d2).load();
  const p = Object.values(d2).find(o => o.kind === 'project');
  assert.equal(p.client, 'Goldman Sachs'); assert.deepEqual(p.fields, { citta: 'Milano', mq: 4200 });
  assert.deepEqual(d2[id].fields, { fase: 'cantiere', urgente: true });
  assert.equal(d2.settings.defs.entry[0].options.length, 3);
  assert.equal(d2.settings.rules[0].field, 'progetto.committente');
  assert.deepEqual(d2.settings.views[0].f.fields, [{ k: 'fase', v: 'cantiere' }]);
});

test('importa da Toggl: una entry per riga, committente nel progetto, ambito per committente, niente doppioni', async () => {
  const { readToggl } = await import('../src/toggl.js');
  const csv = '\uFEFF"User","Email","Client","Project","Task","Description","Billable","Start date","Start time","End date","End time","Duration","Tags"\n'
    + '"Mauro","m@x","Il Prisma","Salesforce","","Riunione UT per PCSA","No","2026-12-03","09:30:00","2026-12-03","10:45:00","75:00 min",""\n'
    + '"Mauro","m@x","Unione","Unione","","Assemblea, mozione","No","2026-12-03","18:00:00","2026-12-03","20:00:00","120:00 min",""\n'
    + '"Mauro","m@x","Il Prisma","Salesforce","","Timer dimenticato","No","2026-12-02","08:00:00","2026-12-02","08:00:00","0:00 min",""\n';
  const rows = readToggl(csv);
  assert.equal(rows.length, 3); assert.equal(rows[1].desc, 'Assemblea, mozione');
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  const r1 = v.importToggl(rows, { Unione: 'attivismo politico' }); await v.flush();
  assert.deepEqual(r1, { added: 3, skipped: 0, flagged: 1 });
  const e = await get(root, '261203-093000.md');
  assert.match(e, /progetto: Salesforce/); assert.match(e, /titolo: Riunione UT per PCSA/); assert.match(e, /fonte: toggl/); assert.match(e, /durata: 1h15/);
  assert.match(await get(root, '261202-080000.md'), /tag: \[da-verificare\]/);
  const cfg = await get(root, 'aika.md');
  assert.match(cfg, /nome: Salesforce\n\s+committente: Il Prisma/);
  assert.match(cfg, /nome: Unione\n\s+committente: Unione\n\s+colore: [^\n]+\n\s+ambito: attivismo politico/);
  const r2 = v.importToggl(rows, {}); assert.deepEqual(r2, { added: 0, skipped: 3, flagged: 0 });
});

test('pianificazione su più giorni: fino al giorno compreso', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  const id = v.newEntryId(T(7, 9, 0));
  docs[id] = { id, kind: 'entry', at: T(7, 9, 0), sessions: [], title: 'Esecutivi controsoffitti', project: '', tags: [], note: '', planned: 16, until: '2026-12-10' };
  v.save(docs[id]); await v.flush();
  const txt = await get(root, id + '.md');
  assert.match(txt, /pianificata: 16h\nfino: 2026-12-10\n/);
  const d2 = {}, v2 = new Vault(root, d2); await v2.load();
  assert.equal(d2[id].until, '2026-12-10');
  assert.equal(d2[id].planned, 16);
  assert.equal(d2[id].fields.fino, undefined);
  // scritto a mano, anche come data YAML
  await put(root, '261214-090000.md', '---\ninizio: 2026-12-14T09:00:00\npianificata: 8h\nfino: 2026-12-15\n---\n');
  const d3 = {}, v3 = new Vault(root, d3); await v3.load();
  assert.equal(d3['261214-090000'].until, '2026-12-15');
});

test('copie in conflitto: si tolgono solo quelle uguali all’originale', async () => {
  const root = new FakeDir();
  await put(root, '261204-090000.md', '---\ninizio: 2026-12-04T09:00:00\ntitolo: A\n---\nTesto\n');
  await put(root, '261204-090000 (copia in conflitto di Aika 2026-12-04 1002).md', '---\ntitolo: A\ninizio: 2026-12-04T09:00:00\n---\nTesto\n');
  await put(root, '261204-100000.md', '---\ninizio: 2026-12-04T10:00:00\ntitolo: B\n---\n');
  await put(root, '261204-100000 (copia in conflitto di Aika 2026-12-04 1002).md', '---\ninizio: 2026-12-04T10:00:00\ntitolo: B diverso\n---\n');
  await put(root, '261204-110000.md', '---\ninizio: 2026-12-04T11:00:00\ntitolo: C\n---\n');
  await put(root, '261204-110000 (copia in conflitto di Aika 2026-12-05 1809).md', '');
  const docs = {}, v = new Vault(root, docs); await v.load();
  assert.equal(v.conflicts.length, 3);
  const r = await v.cleanConflicts();
  assert.deepEqual(r, { removed: 2, left: 1 });
  assert.ok(tree(root).includes('261204-100000 (copia in conflitto di Aika 2026-12-04 1002).md'));
});

test('copia in conflitto risolta a mano: si tiene una versione e la copia sparisce', async () => {
  const root = new FakeDir();
  const C = '261204-100000 (copia in conflitto di Aika 2026-12-04 1002).md';
  await put(root, '261204-100000.md', '---\ninizio: 2026-12-04T10:00:00\ntitolo: B\n---\n');
  await put(root, C, '---\ninizio: 2026-12-04T10:00:00\ntitolo: B diverso\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  const saved = []; v.onSaved = p => saved.push(...p);
  const pair = await v.conflictPair(C);
  assert.equal(pair.orig, '261204-100000.md');
  assert.match(pair.copy, /B diverso/); assert.match(pair.original, /titolo: B\n/);
  await v.resolveConflict(C, pair.copy);
  assert.equal(v.conflicts.length, 0);
  assert.ok(!tree(root).includes(C));
  assert.equal(docs['261204-100000'].title, 'B diverso');
  assert.deepEqual(saved, ['261204-100000.md']);
});

test('colori per committente, ambito e tag in aika.md', async () => {
  const root = new FakeDir();
  await put(root, 'aika.md', '---\nprogetti:\n  - nome: Salesforce\n    committente: Il Prisma\ncolori:\n  committenti:\n    Il Prisma: "#7048e8"\n  ambiti:\n    privato: "#f08c00"\n    attivismo politico: "rosso"\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  assert.deepEqual(docs.settings.colors, { client: { 'Il Prisma': '#7048e8' }, ambito: { privato: '#f08c00' }, tag: {} });
  docs.settings = { ...docs.settings, colors: { ...docs.settings.colors, tag: { VMC: '#2b8a3e' } } }; v.save(docs.settings); await v.flush();
  const txt = await get(root, 'aika.md');
  assert.match(txt, /colori:\n  committenti:\n    Il Prisma: "#7048e8"\n  ambiti:\n    privato: "#f08c00"\n  tag:\n    VMC: "#2b8a3e"/);
});

test('riepilogo per Claude: impostazione in aika.md', async () => {
  const root = new FakeDir();
  await put(root, 'aika.md', '---\nriepilogo_claude:\n  attivo: true\n  escludi: [privato]\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  assert.deepEqual(docs.settings.summary, { on: true, hide: ['privato'] });
  docs.settings = { ...docs.settings, summary: { on: true, hide: ['privato', 'attivismo politico'] } }; v.save(docs.settings); await v.flush();
  assert.match(await get(root, 'aika.md'), /riepilogo_claude:\n  attivo: true\n  escludi: \[privato, attivismo politico\]/);
});

test('vault di team: sigla nei nomi, autore, membri; il vault personale ignora gli oggetti del team', async () => {
  // vault di team
  const troot = new FakeDir(), tdocs = {}, tv = new Vault(troot, tdocs); await tv.load(); tv.suffix = 'ms';
  tdocs.settings = { ...tdocs.settings, team: 'Ufficio tecnico', members: [{ name: 'Mauro Sullam', sigla: 'ms', email: 'mauro@example.com', role: 'amministratore' }, { name: 'Anna Rossi', sigla: 'ar', email: 'anna@example.com', role: 'membro' }] };
  tdocs.p1 = { id: 'p1', kind: 'project', name: 'Salesforce', client: 'Il Prisma', color: '#2f6fde', ambito: 'lavoro', fields: {} };
  const id = tv.newEntryId(T(4, 9, 30)); assert.equal(id, '261204-093000-ms');
  tdocs[id] = { id, kind: 'entry', at: T(4, 9, 30), sessions: [[T(4, 9, 30), T(4, 11, 0)]], title: 'Verifica controsoffitti', project: 'p1', tags: [], note: 'Appunto comune', author: 'ms' };
  tv.save(tdocs.settings); tv.save(tdocs[id]); await tv.flush();
  const txt = await get(troot, '261204-093000-ms.md');
  assert.match(txt, /progetto: Salesforce\n/); assert.match(txt, /autore: ms\n/);
  assert.match(await get(troot, 'aika.md'), /team: Ufficio tecnico\nmembri:\n  - nome: Mauro Sullam\n    sigla: ms\n    email: mauro@example.com\n    ruolo: amministratore/);
  const d2 = {}, v2 = new Vault(troot, d2); await v2.load();
  assert.equal(d2[id].author, 'ms'); assert.equal(d2.settings.members[1].role, 'membro'); assert.equal(d2.settings.team, 'Ufficio tecnico');
  // vault personale con dentro anche gli oggetti del team (marcati)
  const proot = new FakeDir(), docs = {}, pv = new Vault(proot, docs); await pv.load();
  docs.p9 = { id: 'p9', kind: 'project', name: 'Casa', color: '#000', ambito: 'privato', fields: {} };
  docs['tp1'] = { ...tdocs.p1, id: 'tp1', vault: 't1' };
  docs[id] = { ...tdocs[id], project: 'tp1', vault: 't1' };
  pv.save(docs.p9); await pv.flush();
  const conf = await get(proot, 'aika.md');
  assert.match(conf, /nome: Casa/); assert.doesNotMatch(conf, /Salesforce/);
  assert.ok(!tree(proot).includes(id + '.md'));
  await pv.load();
  assert.ok(docs[id] && docs.tp1, 'il caricamento del personale non toglie gli oggetti del team');
});

test('regole del plumber in aika.md (le espressioni non valide restano nel file ma non si usano)', async () => {
  const root = new FakeDir();
  await put(root, 'aika.md', "---\nplumber:\n  - nome: Tavole\n    schema: '[A-Z]-\\d{3}'\n    azione: cerca\n  - nome: Commesse\n    schema: 'C(\\d{2}-\\d{3})'\n    azione: link\n    link: https://gestionale.example/commesse/$1\n  - nome: Rotta\n    schema: '(['\n---\n");
  const docs = {}, v = new Vault(root, docs); await v.load();
  assert.deepEqual(docs.settings.plumb, [{ name: 'Tavole', re: '[A-Z]-\\d{3}', act: 'cerca', url: '' }, { name: 'Commesse', re: 'C(\\d{2}-\\d{3})', act: 'link', url: 'https://gestionale.example/commesse/$1' }, { name: 'Rotta', re: '([', act: 'cerca', url: '', bad: true }]);
  v.save(docs.settings); await v.flush();
  const txt = await get(root, 'aika.md');
  const again = {}, v2 = new Vault(root, again); await v2.load();
  assert.deepEqual(again.settings.plumb, docs.settings.plumb, txt);
});

test('file di testo liberi (comandi.md): letti e scritti così come sono, senza diventare entry', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  assert.equal(await v.readText('comandi.md'), null);
  let saved = null; v.onSaved = p => { saved = p; };
  await v.writeText('comandi.md', '- [ ] avvia Salesforce: riunione\n');
  assert.deepEqual(saved, ['comandi.md']);
  assert.equal(await v.readText('comandi.md'), '- [ ] avvia Salesforce: riunione\n');
  await v.load();
  assert.equal(Object.values(docs).filter(o => o.kind === 'entry').length, 0);
});

test('contesti come namespace: vault, committenti e progetti montati', async () => {
  const root = new FakeDir();
  await put(root, 'aika.md', '---\ncontesti:\n  ufficio:\n    nascondi: [privato]\n    vault: [personale, Ufficio tecnico]\n    committenti: [Il Prisma]\n    progetti:\n      - Salesforce\n  completo: {}\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  assert.deepEqual(docs.settings.contexts.ufficio, { hide: ['privato'], vaults: ['personale', 'Ufficio tecnico'], clients: ['Il Prisma'], projects: ['Salesforce'] });
  v.save(docs.settings); await v.flush();
  assert.match(await get(root, 'aika.md'), /ufficio:\n    nascondi: \[privato\]\n    vault: \[personale, Ufficio tecnico\]\n    committenti: \[Il Prisma\]\n    progetti: \[Salesforce\]/);
});

test('vault per anno e mese: entry e allegati in AAAA/AAAA-MM, riorganizzazione, spostamenti fatti altrove', async () => {
  const root = new FakeDir();
  await put(root, 'aika.md', '---\ntipo: configurazione\n---\n');
  await put(root, '261202-083541.md', '---\ninizio: 2026-12-02T08:35:41\ntitolo: Vecchia\n---\n');
  await put(root, '261202-083541 foto 1.jpg', 'JPG');
  await put(root, '2025/2025-11/251103-090000.md', '---\ninizio: 2025-11-03T09:00:00\ntitolo: Già in cartella\n---\n');
  await put(root, 'Appunti liberi/251103-090000.md', '---\ntitolo: non è una entry\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  assert.equal(docs['261202-083541'].title, 'Vecchia');
  assert.equal(docs['251103-090000'].title, 'Già in cartella');
  // si passa alle cartelle: aika.md lo dice a tutti i dispositivi
  docs.settings.folders = true; v.save(docs.settings); await v.flush();
  assert.match(await get(root, 'aika.md'), /cartelle: anno-mese/);
  const moves = v.planMoves();
  assert.deepEqual(moves.map(m => m.to).sort(), ['2026/2026-12/261202-083541 foto 1.jpg', '2026/2026-12/261202-083541.md']);
  await v.applyMoves(moves);
  assert.ok(!tree(root).includes('261202-083541.md'));
  assert.equal(v.assetPath('261202-083541 foto 1.jpg'), '2026/2026-12/261202-083541 foto 1.jpg');
  // una entry modificata si riscrive dove si trova; una nuova va nella sua cartella
  docs['261202-083541'] = { ...docs['261202-083541'], title: 'Aggiornata' }; v.save(docs['261202-083541']);
  const id = v.newEntryId(T(9, 12, 39)); docs[id] = { id, kind: 'entry', at: T(9, 12, 39), sessions: [], title: 'Nuova', project: '', tags: [], note: '' }; v.save(docs[id]);
  await v.flush();
  assert.match(await get(root, '2026/2026-12/261202-083541.md'), /titolo: Aggiornata/);
  assert.match(await get(root, '2026/2026-12/261209-123900.md'), /titolo: Nuova/);
  assert.equal(await v.writeAsset('261209-123900 foto 1.jpg', new TextEncoder().encode('X')), '261209-123900 foto 1.jpg');
  assert.equal(v.assetPath('261209-123900 foto 1.jpg'), '2026/2026-12/261209-123900 foto 1.jpg');
  // su un altro dispositivo i file arrivano già spostati: la rilettura non perde le entry
  const root2 = new FakeDir();
  await put(root2, 'aika.md', await get(root, 'aika.md'));
  await put(root2, '251103-090000.md', '---\ninizio: 2025-11-03T09:00:00\ntitolo: Da spostare\n---\n');
  const d2 = {}, v2 = new Vault(root2, d2); await v2.load();
  await root2.removeEntry('251103-090000.md'); await put(root2, '2025/2025-11/251103-090000.md', '---\ninizio: 2025-11-03T09:00:00\ntitolo: Da spostare\n---\n');
  await v2.rescan();
  assert.equal(d2['251103-090000'] && d2['251103-090000'].title, 'Da spostare');
});

test('report Prisma in aika.md: righe, completamento, arrotondamento', async () => {
  const root = new FakeDir();
  await put(root, 'aika.md', '---\nprogetti:\n  - nome: Salesforce\n    committente: Il Prisma\nreport_prisma:\n  persona: SULLAM MAURO\n  righe:\n    - commessa: C26-0060 - SALESFORCE\n      attivita: C1T150 CONSTRUCTION MANAGEMENT\n      progetti: [Salesforce]\n  completamento:\n    commessa: A$$_0002 - Assenze\n    attivita: Z99 A completamento TS\n    ore_giorno: 12\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  assert.deepEqual(docs.settings.prisma, { person: 'SULLAM MAURO', round: 'ora', rows: [{ commessa: 'C26-0060 - SALESFORCE', attivita: 'C1T150 CONSTRUCTION MANAGEMENT', projects: ['Salesforce'] }], fill: { commessa: 'A$$_0002 - Assenze', attivita: 'Z99 A completamento TS', ore: 12 } });
  docs.settings = { ...docs.settings, prisma: { ...docs.settings.prisma, round: 'mezz' } }; v.save(docs.settings); await v.flush();
  const txt = await get(root, 'aika.md');
  assert.match(txt, /report_prisma:\n  persona: SULLAM MAURO\n  arrotonda: mezz\n  righe:\n    - commessa: C26-0060 - SALESFORCE\n      attivita: C1T150 CONSTRUCTION MANAGEMENT\n      progetti: \[Salesforce\]\n  completamento:\n/);
});

test('una entry salvata mentre si rilegge il disco non sparisce', async () => {
  const root = new FakeDir();
  for (let i = 0; i < 30; i++) await put(root, `2611${String(10 + i % 20).padStart(2, '0')}-1000${String(10 + i).padStart(2, '0')}.md`, '---\ninizio: 2026-11-10T10:00:00\ntitolo: x\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  const id = '261217-143000'; let f;
  // il salvataggio parte subito dopo che la rilettura ha preso l'elenco dei file
  root.entries = async function* () { const snap = [...root.kids]; delete root.entries;
    docs[id] = { id, kind: 'entry', at: new Date(2026, 11, 17, 14, 30).getTime(), sessions: [[new Date(2026, 11, 17, 14, 30).getTime(), null]], title: 'nuova', project: '', tags: [], note: '' };
    v.save(docs[id]); f = v.flush();
    for (const e of snap) yield e; };
  await v.rescan(); await f;
  assert.ok(docs[id], 'la entry nuova è ancora lì');
});

test('appunti salvati mentre si rilegge un file cambiato fuori non vengono sovrascritti', async () => {
  const root = new FakeDir();
  await put(root, '261217-143754.md', '---\ninizio: 2026-12-17T14:37:54\ntitolo: Riunione\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  await put(root, '261217-143754.md', '---\ninizio: 2026-12-17T14:00:00\ntitolo: Riunione\n---\n'); // arriva da un altro dispositivo
  const replaced = []; v.onNoteReplaced = (id, n) => replaced.push(n);
  let f;
  root.entries = async function* () { const snap = [...root.kids]; delete root.entries;
    for (const e of snap) yield e;
    docs['261217-143754'] = { ...docs['261217-143754'], note: 'Appunti della riunione' }; v.save(docs['261217-143754']); f = v.flush(); };
  await v.rescan(); await f;
  assert.equal(docs['261217-143754'].note, 'Appunti della riunione');
  assert.match(await get(root, '261217-143754.md'), /Appunti della riunione/);
});

test('report Prisma: righe con soli progetti restano, anche con virgole nel nome', async () => {
  const root = new FakeDir();
  await put(root, 'aika.md', '---\nreport_prisma:\n  righe:\n    - progetti: [Salesforce]\n    - progetti: ["CBU (I22-0001 PV2: riunioni, corsi interni)"]\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  assert.deepEqual(docs.settings.prisma.rows.map(r => r.projects), [['Salesforce'], ['CBU (I22-0001 PV2: riunioni, corsi interni)']]);
  v.save(docs.settings); await v.flush();
  assert.match(await get(root, 'aika.md'), /progetti: \["CBU \(I22-0001 PV2: riunioni, corsi interni\)"\]/);
});

test('report foglio ore UT in aika.md: persona, abbinamenti ed elenchi', async () => {
  const root = new FakeDir();
  await put(root, 'aika.md', '---\nreport_ut:\n  persona: MS\n  progetti:\n    - nome: Organizzazione\n      ut: Interna il Prisma\n      fase: Gestione interna\n  commesse: [Salesforce, Interna il Prisma]\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  assert.deepEqual(docs.settings.ut, { person: 'MS', client: 'Il Prisma', round: 'ora', map: { Organizzazione: { ut: 'Interna il Prisma', fase: 'Gestione interna', attivita: '' } }, commesse: ['Salesforce', 'Interna il Prisma'], fasi: [], attivita: [] });
  v.save(docs.settings); await v.flush();
  assert.match(await get(root, 'aika.md'), /report_ut:\n  persona: MS\n  progetti:\n    - nome: Organizzazione\n      ut: Interna il Prisma\n      fase: Gestione interna\n  commesse: \[Salesforce, Interna il Prisma\]\n/);
});

test('rilettura rapida: dopo una completa si rileggono solo i file toccati (scritti, scaricati o cancellati)', async () => {
  const { touched } = await import('../src/touch.js');
  const root = new FakeDir('Rapida');
  await put(root, '261201-100000.md', '---\ninizio: 2026-12-01T10:00:00\ntitolo: A\n---\n');
  await put(root, '261202-100000.md', '---\ninizio: 2026-12-02T10:00:00\ntitolo: B\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load(); v.quickScan = true;
  await v.rescan();                                   // completa
  await put(root, '261201-100000.md', '---\ninizio: 2026-12-01T10:00:00\ntitolo: A cambiato\n---\n');   // cambiato fuori, non segnalato
  await put(root, '261203-100000.md', '---\ninizio: 2026-12-03T10:00:00\ntitolo: C\n---\n');
  touched(root, '261203-100000.md');
  await v.rescan();
  assert.equal(docs['261203-100000'].title, 'C', 'il file segnalato si legge');
  assert.equal(docs['261201-100000'].title, 'A', 'quello non segnalato aspetta la prossima rilettura completa');
  root.kids.delete('261202-100000.md'); touched(root, '261202-100000.md');
  await v.rescan();
  assert.equal(docs['261202-100000'], undefined, 'il file cancellato e segnalato sparisce');
  await v.rescan(true);
  assert.equal(docs['261201-100000'].title, 'A cambiato', 'la rilettura completa vede tutto');
});

test('fasi dei progetti in aika.md: nome, periodo, commessa e attività; si riscrivono come elenco a blocchi', async () => {
  const root = new FakeDir();
  await put(root, 'aika.md', '---\nprogetti:\n  - nome: Salesforce\n    committente: Il Prisma\n    fasi:\n      - nome: Progettazione\n        al: 2026-03-31\n        commessa: C26-0060\n        attivita: C1T150 PROGETTAZIONE\n      - nome: Cantiere\n        dal: 2026-04-01\n---\n');
  const docs = {}, v = new Vault(root, docs); await v.load();
  const p = Object.values(docs).find(o => o.kind === 'project');
  assert.deepEqual(p.phases, [{ name: 'Progettazione', from: '', to: '2026-03-31', code: 'C26-0060', act: 'C1T150 PROGETTAZIONE' }, { name: 'Cantiere', from: '2026-04-01', to: '', code: '', act: '' }]);
  assert.equal(p.fields.fasi, undefined);
  docs[p.id] = { ...p, phases: [...p.phases, { name: 'Snaglist', from: '2026-09-01', to: '', code: '', act: '' }] }; v.save(docs[p.id]); await v.flush();
  assert.match(await get(root, 'aika.md'), /    fasi:\n      - nome: Progettazione\n        al: 2026-03-31\n        commessa: C26-0060\n        attivita: C1T150 PROGETTAZIONE\n      - nome: Cantiere\n        dal: 2026-04-01\n      - nome: Snaglist\n        dal: 2026-09-01\n/);
});

test('cache delle entry: senza cambiamenti non si riscrive, un file cambiato da fuori si rilegge', async () => {
  const root = new FakeDir();
  const md = (t, title) => `---\ninizio: ${t}\nsessioni:\n  - [${t}, ${t.slice(0, 11)}23:00:00]\ntitolo: ${title}\n---\n`;
  await put(root, '2026/2026-12/261201-090000.md', md('2026-12-01T09:00:00', 'Primo'));
  await put(root, '2026/2026-11/261102-090000.md', md('2026-11-02T09:00:00', 'Secondo'));
  await put(root, '261203-090000.md', md('2026-12-03T09:00:00', 'Terzo'));
  const d1 = {}; await new Vault(root, d1).load();
  assert.deepEqual(['261201-090000', '261102-090000', '261203-090000'].map(id => d1[id] && d1[id].title), ['Primo', 'Secondo', 'Terzo'], 'entry lette anche dalle sottocartelle');
  const cacheMod = () => root.kids.get('.aika-cache.json').mod;
  const m1 = cacheMod();
  const d2 = {}; await new Vault(root, d2).load();
  assert.equal(cacheMod(), m1, 'nessun cambiamento: la cache non si riscrive');
  assert.equal(d2['261203-090000'].title, 'Terzo');
  await put(root, '261203-090000.md', md('2026-12-03T09:00:00', 'Terzo cambiato'));
  const d3 = {}; await new Vault(root, d3).load();
  assert.equal(d3['261203-090000'].title, 'Terzo cambiato', 'il file cambiato si rilegge');
  assert.notEqual(cacheMod(), m1, 'e la cache si aggiorna');
  const m3 = cacheMod();
  root.kids.delete('261203-090000.md');
  const d4 = {}; await new Vault(root, d4).load();
  assert.equal(d4['261203-090000'], undefined, 'un file tolto sparisce');
  assert.notEqual(cacheMod(), m3, 'e la cache si aggiorna anche quando un file manca');
});

test('avvio rapido nella copia locale: registro delle scritture, file non toccati presi dalla cache, controllo completo dopo', async () => {
  const { FakeFile } = await import('./fakefs.js');
  const store = new Map();
  globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const orig = FakeFile.prototype.getFile; let reads = [];
  FakeFile.prototype.getFile = function () { reads.push(this.name); return orig.call(this); };
  try {
    const root = new FakeDir('Aika');
    const md = (t, title) => `---\ninizio: ${t}\nsessioni:\n  - [${t}, ${t.slice(0, 11)}23:00:00]\ntitolo: ${title}\n---\n`;
    await put(root, 'aika.md', '---\n---\n');
    for (let d = 1; d <= 9; d++) await put(root, `26120${d}-090000.md`, md(`2026-12-0${d}T09:00:00`, 'Voce ' + d));
    const open = async () => { const docs = {}, v = new Vault(root, docs); v.quickScan = true; reads = []; await v.load(); return { v, docs, n: reads.filter(n => /^\d{6}-/.test(n)).length }; };
    let r = await open();
    assert.equal(r.v.trusted, false, 'prima apertura: nessuna fiducia, si controlla tutto');
    assert.equal(r.n, 9);
    r = await open();
    assert.equal(r.v.trusted, true, 'seconda apertura: registro valido');
    assert.equal(r.n, 0, 'nessun file da controllare uno per uno');
    assert.equal(r.docs['261203-090000'].title, 'Voce 3');
    // una modifica fatta da Aika finisce nel registro e all'apertura dopo si rilegge
    r.docs['261203-090000'] = { ...r.docs['261203-090000'], title: 'Voce 3 corretta' }; r.v.save(r.docs['261203-090000']); await r.v.flush();
    r = await open();
    assert.equal(r.docs['261203-090000'].title, 'Voce 3 corretta');
    assert.equal(r.n, 1, 'si controlla solo il file scritto');
    r = await open();
    assert.equal(r.n, 0, 'e dopo la nuova cache il registro riparte vuoto');
    // un file cambiato senza passare dal registro (non dovrebbe succedere): verify() lo trova poco dopo
    await put(root, '261205-090000.md', md('2026-12-05T09:00:00', 'Cambiata di nascosto'));
    r = await open();
    assert.equal(r.docs['261205-090000'].title, 'Voce 5', 'all\'avvio rapido si vede ancora la cache');
    await r.v.verify();
    assert.equal(r.docs['261205-090000'].title, 'Cambiata di nascosto', 'il controllo completo la corregge');
    // un file nuovo che la cache non conosce si legge sempre; un file tolto sparisce
    await put(root, '261210-090000.md', md('2026-12-10T09:00:00', 'Nuova'));
    root.kids.delete('261201-090000.md');
    r = await open();
    assert.equal(r.docs['261210-090000'].title, 'Nuova');
    assert.equal(r.docs['261201-090000'], undefined);
    // registro cancellato (spazio pieno, versione vecchia, ecc.): si torna al controllo completo
    store.clear();
    r = await open();
    assert.equal(r.v.trusted, false); assert.equal(r.n, 9);
    r = await open();
    assert.equal(r.v.trusted, true, 'e la volta dopo l\'avvio rapido torna');
  } finally { FakeFile.prototype.getFile = orig; delete globalThis.localStorage; }
});
