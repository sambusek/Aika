import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeMd } from '../src/merge.js';
import { parseMd } from '../src/format.js';

const entry = (sess, extra = '', body = '') => `---\ninizio: 2026-12-05T12:46:16\nsessioni:\n${sess.map(s => `  - [${s.join(', ')}]`).join('\n')}\n${extra}titolo: Sviluppo progetto\nprogetto: Casa Galvalade\n---\n${body}`;

test('stop su un dispositivo, nessuna modifica sull’altro: vince lo stop', () => {
  const base = entry([['2026-12-05T12:46:16', '2026-12-05T12:51:16'], ['2026-12-05T17:02:00']]);
  const pc = entry([['2026-12-05T12:46:16', '2026-12-05T12:51:16'], ['2026-12-05T17:02:00', '2026-12-05T23:10:00']]);
  const m = parseMd(mergeMd(base, base.replace('titolo: Sviluppo progetto', 'titolo: Sviluppo progetto trasformativo'), pc)).fm;
  assert.deepEqual(m.sessioni[1], ['2026-12-05T17:02:00', '2026-12-05T23:10:00']);
  assert.equal(m.titolo, 'Sviluppo progetto trasformativo', 'il titolo cambiato sul telefono resta');
  assert.equal(m.durata, '6h13', 'durata ricalcolata');
});

test('senza base: la sessione chiusa vale più di quella aperta', () => {
  const open = entry([['2026-12-05T17:02:00']]), closed = entry([['2026-12-05T17:02:00', '2026-12-05T19:00:00']]);
  assert.deepEqual(parseMd(mergeMd(null, open, closed)).fm.sessioni, [['2026-12-05T17:02:00', '2026-12-05T19:00:00']]);
  assert.deepEqual(parseMd(mergeMd(null, closed, open)).fm.sessioni, [['2026-12-05T17:02:00', '2026-12-05T19:00:00']]);
});

test('sessioni aggiunte su due dispositivi si sommano; una tolta da una parte resta tolta', () => {
  const s1 = ['2026-12-05T09:00:00', '2026-12-05T10:00:00'], s2 = ['2026-12-05T11:00:00', '2026-12-05T12:00:00'], s3 = ['2026-12-05T14:00:00', '2026-12-05T15:00:00'];
  const base = entry([s1, s2]);
  const m = parseMd(mergeMd(base, entry([s1]), entry([s1, s2, s3]))).fm;
  assert.deepEqual(m.sessioni, [s1, s3]);
});

test('stesso campo cambiato in due modi diversi: conflitto (null)', () => {
  const base = entry([['2026-12-05T09:00:00', '2026-12-05T10:00:00']]);
  assert.equal(mergeMd(base, base.replace('Casa Galvalade', 'Ullarc'), base.replace('Casa Galvalade', 'Bergognone')), null);
  assert.equal(mergeMd(base, entry([['2026-12-05T09:00:00', '2026-12-05T10:30:00']]), entry([['2026-12-05T09:00:00', '2026-12-05T11:00:00']])), null);
  assert.equal(mergeMd(base, base + 'nota del PC\n', base + 'nota del telefono\n'), null);
});

test('testo e tag cambiati da parti diverse si uniscono', () => {
  const base = entry([['2026-12-05T09:00:00', '2026-12-05T10:00:00']], 'tag: [a, b]\n', 'appunto\n');
  const mine = base.replace('appunto', 'appunto più lungo'), theirs = base.replace('tag: [a, b]', 'tag: [a, b, c]').replace('[a, b, c]', '[b, c]');
  const r = parseMd(mergeMd(base, mine, theirs));
  assert.deepEqual(r.fm.tag, ['b', 'c']);
  assert.equal(r.body.trim(), 'appunto più lungo');
});

test('file senza frontmatter: niente unione', () => {
  assert.equal(mergeMd('a', 'b', 'c'), null);
});
