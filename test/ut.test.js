import test from 'node:test';
import assert from 'node:assert/strict';
import { utRows, utXlsx, readXlsx, utFromWorkbook, utTsv, guessAttivita, utKey } from '../src/ut.js';

const T = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
const sessions = [
  { start: T(14, 9), end: T(14, 11, 20), project: 'Salesforce', title: 'Riunione interna PCSA' },
  { start: T(14, 14), end: T(14, 15), project: 'Salesforce', title: 'Riunione interna PCSA' },
  { start: T(14, 15), end: T(14, 17), project: 'Organizzazione', title: 'Pianificazione settimana' },
  { start: T(15, 9), end: T(15, 13), project: 'Marsh', title: 'Tavole arredo' },
  { start: T(16, 9), end: null, project: 'Marsh', title: 'In corso' },
];

test('foglio ore UT: righe per giorno, progetto e titolo, con progetto/fase/attività proposti', () => {
  const rows = utRows({ sessions, from: T(1, 0), to: T(31, 0), commesse: ['Salesforce', 'Marsh', 'Interna il Prisma'],
    cfg: { round: 'ora', map: { Organizzazione: { ut: 'Interna il Prisma', fase: 'Gestione interna' } } },
    mem: { 'riunione interna pcsa': { p: 'Salesforce', f: 'Preconstruction services', a: 'Riunione' } },
    known: new Set([utKey(12, 15, 'Marsh', 'Tavole arredo')]) });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map(r => [r.mese, r.giorno, r.progetto, r.ore, r.fase, r.attivita, r.spec, r.gia]), [
    [12, 14, 'Salesforce', 3, 'Preconstruction services', 'Riunione', 'Riunione interna PCSA', false],
    [12, 14, 'Interna il Prisma', 2, 'Gestione interna', 'Organizzazione e coordinamento', 'Pianificazione settimana', false],
    [12, 15, 'Marsh', 4, '', 'Disegno', 'Tavole arredo', true],
  ]);
  assert.equal(utTsv(rows.slice(0, 1), 'MS'), 'MS\t12\t14\tSalesforce\t3\tPreconstruction services\tRiunione\tRiunione interna PCSA');
});

test('foglio ore UT: attività suggerite dal titolo', () => {
  assert.equal(guessAttivita('Call con ARUP'), 'Riunione');
  assert.equal(guessAttivita('Sopralluogo cantiere'), 'Sopralluoghi e rilievi');
  assert.equal(guessAttivita('Computo opere edili'), 'Computazione');
  assert.equal(guessAttivita('Invio technical package'), 'Corrispondenza');
  assert.equal(guessAttivita('Boh'), '');
});

test('foglio ore UT: il file Excel generato si rilegge, e dal foglio della persona si ricavano righe e ricordi', () => {
  const rows = utRows({ sessions, from: T(1, 0), to: T(31, 0) });
  const sh = readXlsx(utXlsx(rows, 'MS'));
  assert.deepEqual(sh.MS[0], ['Persona', 'Mese', 'Giorno', 'Progetto', 'Ore', 'Fase', 'Attività', 'Specifiche']);
  assert.deepEqual(sh.MS[1].slice(0, 3), ['MS', 12, 14]);
  const w = utFromWorkbook(utXlsx(rows, 'MS'), 'ms');
  assert.equal(w.sheet, 'MS'); assert.equal(w.rows, 3);
  assert.ok(w.known.has(utKey(12, 15, 'Marsh', 'Tavole arredo')));
  assert.equal(new Date(w.last).getDate(), 15);
});

test('foglio ore UT: la fase del progetto vince sui ricordi e sugli abbinamenti; fasi diverse fanno righe diverse', () => {
  const rows = utRows({ sessions: [
    { start: T(14, 9), end: T(14, 11), project: 'Salesforce', title: 'Riunione interna PCSA', fase: 'Cantiere' },
    { start: T(14, 14), end: T(14, 15), project: 'Salesforce', title: 'Riunione interna PCSA', fase: 'Snaglist' },
  ], from: T(1, 0), to: T(31, 0), cfg: { map: { Salesforce: { ut: 'Salesforce', fase: 'Progettazione' } } }, mem: { 'riunione interna pcsa': { p: 'Salesforce', f: 'Preconstruction services', a: 'Riunione' } } });
  assert.deepEqual(rows.map(r => [r.progetto, r.ore, r.fase]), [['Salesforce', 2, 'Cantiere'], ['Salesforce', 1, 'Snaglist']]);
});
