import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vault } from '../src/vault.js';
import { FakeDir, put, get, tree } from './fakefs.js';

const t0 = new Date(2026, 10, 24, 9, 0, 0).getTime();

test('scrive voci, lavori, planner, impostazioni e diario come file leggibili', async () => {
  const root = new FakeDir(), docs = {};
  const v = new Vault(root, docs); await v.load();
  docs.p1 = { id: 'p1', kind: 'project', name: 'Uffici Corso Venezia', code: '24-118', color: '#2f6fde', sphere: 'lavoro' }; v.save(docs.p1);
  docs.e1 = { id: 'e1', kind: 'entry', project: 'p1', title: 'Verifica esecutivi', start: t0, end: t0 + 2.5 * 36e5, note: 'Nodo [[controsoffitto]] e [[VMC]]. #sopralluogo\n\n![[Schizzo 1.svg]]' }; v.save(docs.e1);
  docs.pl1 = { id: 'pl1', kind: 'plan', date: '2026-11-25', project: 'p1', hours: 3, title: 'Computo' }; v.save(docs.pl1);
  docs.sl1 = { id: 'sl1', kind: 'slot', name: 'Sera', days: [0, 1, 2, 3, 4], from: '19:30', to: '06:00' }; v.save(docs.sl1);
  docs.sl2 = { id: 'sl2', kind: 'slot', name: 'Weekend', days: [5, 6], from: '00:00', to: '00:00' }; v.save(docs.sl2);
  docs.settings = { id: 'settings', kind: 'settings', cap: 35, awake: 17, goals: { p1: { h: 30, t: 'max' } } }; v.save(docs.settings);
  docs['c_2026-11-24'] = { id: 'c_2026-11-24', kind: 'close', date: '2026-11-24', text: 'Domani riprendo [[VMC]]', at: t0 + 10 * 36e5 }; v.save(docs['c_2026-11-24']);
  await v.flush();
  const files = tree(root);
  assert.deepEqual(files, ['Diario/2026-11-24.md', 'Impostazioni.md', 'Lavori/Uffici Corso Venezia.md', 'Planner/Settimana 2026-11-23.md', 'Voci/2026/11/2026-11-24 0900 Verifica esecutivi.md']);
  const voce = await get(root, 'Voci/2026/11/2026-11-24 0900 Verifica esecutivi.md');
  assert.match(voce, /lavoro: "\[\[Uffici Corso Venezia\]\]"/);
  assert.match(voce, /inizio: 2026-11-24T09:00:00/);
  assert.match(voce, /durata: 2h30/);
  assert.match(voce, /# Verifica esecutivi\n\nNodo \[\[controsoffitto\]\]/);
  const imp = await get(root, 'Impostazioni.md');
  assert.match(imp, /tutto_il_giorno: true/);
  assert.match(imp, /tipo: tetto/);
  console.log('\n' + voce + '\n' + imp);

  // rilettura da zero: stessi dati
  const docs2 = {}, v2 = new Vault(root, docs2); await v2.load();
  assert.equal(docs2.e1.title, 'Verifica esecutivi');
  assert.equal(docs2.e1.project, 'p1');
  assert.equal(docs2.e1.end - docs2.e1.start, 2.5 * 36e5);
  assert.equal(docs2.e1.note, docs.e1.note);
  assert.equal(docs2.pl1.hours, 3);
  assert.equal(Object.values(docs2).filter(o => o.kind === 'slot').length, 2);
  assert.deepEqual(docs2.settings.goals, { p1: { h: 30, t: 'max' } });
  assert.equal(docs2['c_2026-11-24'].text, 'Domani riprendo [[VMC]]');
});

test('rinominare un lavoro rinomina il file e aggiorna i link nelle voci', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  docs.p1 = { id: 'p1', kind: 'project', name: 'Bergognone', code: '', color: '#111111', sphere: 'lavoro' }; v.save(docs.p1);
  docs.e1 = { id: 'e1', kind: 'entry', project: 'p1', title: 'Consuntivo', start: t0, end: t0 + 36e5, note: '' }; v.save(docs.e1);
  await v.flush();
  docs.p1 = { ...docs.p1, name: 'Via Bergognone 31' }; v.save(docs.p1); await v.flush();
  assert.ok(tree(root).includes('Lavori/Via Bergognone 31.md'));
  assert.ok(!tree(root).includes('Lavori/Bergognone.md'));
  assert.match(await get(root, 'Voci/2026/11/2026-11-24 0900 Consuntivo.md'), /\[\[Via Bergognone 31\]\]/);
  // cambio titolo: il file della voce si rinomina
  docs.e1 = { ...docs.e1, title: 'Consuntivo finale' }; v.save(docs.e1); await v.flush();
  assert.deepEqual(tree(root).filter(p => p.startsWith('Voci')), ['Voci/2026/11/2026-11-24 0900 Consuntivo finale.md']);
});

test('legge file scritti a mano in Obsidian e conserva le proprietà extra', async () => {
  const root = new FakeDir();
  await put(root, 'Voci/2026/11/2026-11-20 1400 Sopralluogo.md', '---\nlavoro: "[[Showroom Brera]]"\ninizio: 2026-11-20T14:00\nfine: 2026-11-20T15:30\ntags: [cantiere]\n---\n# Sopralluogo vetrine\n\nTelai fuori squadra. [[serramenti]]\n');
  await put(root, 'Lavori/Showroom Brera.md', '---\nsfera: lavoro\n---\nNote mie sul cantiere, da non toccare.\n');
  await put(root, 'Appunti liberi.md', 'una nota qualunque');
  const docs = {}, v = new Vault(root, docs); await v.load();
  const e = Object.values(docs).find(o => o.kind === 'entry');
  assert.equal(e.title, 'Sopralluogo vetrine');
  assert.equal(docs[e.project].name, 'Showroom Brera');
  assert.equal(e.end - e.start, 1.5 * 36e5);
  await v.flush(); // assegna gli id mancanti
  const txt = await get(root, 'Voci/2026/11/2026-11-20 1400 Sopralluogo vetrine.md');
  assert.match(txt, /tags: \[cantiere\]/);
  assert.match(txt, /id: e_/);
  assert.match(await get(root, 'Lavori/Showroom Brera.md'), /Note mie sul cantiere, da non toccare\./);
  assert.equal(await get(root, 'Appunti liberi.md'), 'una nota qualunque');
});

test('rilegge le modifiche esterne', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  docs.e1 = { id: 'e1', kind: 'entry', project: '', title: 'Prova', start: t0, end: t0 + 36e5, note: 'a' }; v.save(docs.e1); await v.flush();
  await put(root, 'Voci/2026/11/2026-11-24 0900 Prova.md', '---\ntipo: voce\nid: e1\ninizio: 2026-11-24T09:00:00\nfine: 2026-11-24T11:00:00\n---\n# Prova\n\nmodificata in Obsidian\n');
  let called = 0; v.onChange = () => called++;
  assert.equal(await v.rescan(), true);
  assert.equal(docs.e1.note, 'modificata in Obsidian');
  assert.equal(docs.e1.end - docs.e1.start, 2 * 36e5);
  assert.equal(called, 1);
  await (await root.getDirectoryHandle('Voci')).getDirectoryHandle('2026').then(d => d.getDirectoryHandle('11')).then(d => d.removeEntry('2026-11-24 0900 Prova.md'));
  await v.rescan();
  assert.equal(docs.e1, undefined);
});

test('pianificazioni: spostare una voce di settimana riscrive entrambi i file', async () => {
  const root = new FakeDir(), docs = {}, v = new Vault(root, docs); await v.load();
  docs.pl = { id: 'pl', kind: 'plan', date: '2026-11-25', project: '', hours: 2, title: 'x' }; v.save(docs.pl); await v.flush();
  docs.pl = { ...docs.pl, date: '2026-12-02' }; v.save(docs.pl); await v.flush();
  assert.deepEqual(tree(root).filter(p => p.startsWith('Planner')), ['Planner/Settimana 2026-11-30.md']);
});

test('ignora le copie in conflitto di Dropbox e le segnala', async () => {
  const root = new FakeDir();
  const v1 = '---\ntipo: voce\nid: e1\ninizio: 2026-11-24T09:00:00\nfine: 2026-11-24T10:00:00\n---\n# Prova\n\noriginale\n';
  await put(root, 'Voci/2026/11/2026-11-24 0900 Prova.md', v1);
  await put(root, 'Voci/2026/11/2026-11-24 0900 Prova (copia in conflitto di Mauro 2026-11-28).md', v1.replace('originale', 'altra versione'));
  await put(root, 'Voci/2026/11/2026-11-24 0900 Prova (Mauro\'s conflicted copy 2026-11-28).md', v1.replace('originale', 'terza'));
  const docs = {}, v = new Vault(root, docs); await v.load();
  assert.equal(Object.values(docs).filter(o => o.kind === 'entry').length, 1);
  assert.equal(docs.e1.note, 'originale');
  assert.equal(v.conflicts.length, 2);
});
