import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { prismaTable, prismaXlsx } from '../src/prisma.js';

const rows = [
  { commessa: 'C26-0060 - SALESFORCE', attivita: 'C1T150 CONSTRUCTION MANAGEMENT', hours: [5, 0, 0, 0, 3.6] },
  { commessa: 'I25-0015 - COMMESSA DI SPESA', attivita: 'S1T079 Prevendita 30_MARSH', hours: [1] },
  { commessa: 'C26-0060 - SALESFORCE', attivita: 'C1T151 Altro', hours: [0, 0, 0, 0, 1.2] },
];

test('report Prisma: gruppi per commessa, ore arrotondate e completamento', () => {
  const t = prismaTable({ year: 2026, month: 9, rows, fill: { commessa: 'A$$_0002 - Assenze', attivita: 'Z99 A completamento TS', ore: 12 }, round: 'ora' });
  assert.equal(t.days.length, 31);
  assert.equal(t.days[0].label, '01 gio');
  assert.deepEqual(t.groups.map(g => g.commessa), ['C26-0060 - SALESFORCE', 'I25-0015 - COMMESSA DI SPESA', 'A$$_0002 - Assenze']);
  assert.equal(t.groups[0].rows.length, 2);
  assert.equal(t.groups[0].rows[0].vals[4], 4);
  const fill = t.groups[2].rows[0].vals;
  assert.equal(fill[0], 6);   // gio 1: 12 - 5 - 1
  assert.equal(fill[2], 0);   // sab 3: niente ore, niente completamento
  assert.equal(fill[4], 7);   // lun 5: 12 - 4 - 1
});

test('report Prisma: file Excel leggibile', () => {
  const z = unzipSync(prismaXlsx({ year: 2026, month: 9, person: 'SULLAM MAURO', rows, round: 'ora' }));
  const sh = strFromU8(z['xl/worksheets/sheet1.xml']);
  assert.ok(z['xl/styles.xml'] && z['[Content_Types].xml'] && z['xl/workbook.xml']);
  assert.match(sh, /CONSTRUCTION MANAGEMENT/);
  assert.match(sh, /<mergeCell ref="A5:AG5"\/>/);
  assert.match(sh, /Totali per giornata/);
  assert.match(sh, /<f>SUM\(B6:AF6\)<\/f><v>9<\/v>/);
  assert.match(strFromU8(z['xl/workbook.xml']), /name="ottobre 2026"/);
});
