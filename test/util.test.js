import test from 'node:test';
import assert from 'node:assert/strict';
import { esc, pad, dkey, hm, fromKey, addDays, monday, fdur, clock, low, idTime, dayIdx, isoWeek, at, H } from '../src/util.js';

test('esc protegge i caratteri speciali dell’HTML', () => {
  assert.equal(esc(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  assert.equal(esc(null), ''); assert.equal(esc(0), '0');
});
test('date: chiavi del giorno, ore, giorni, lunedì e settimana ISO', () => {
  const t = new Date(2026, 11, 22, 9, 5).getTime();
  assert.equal(dkey(t), '2026-12-22'); assert.equal(hm(t), '09:05'); assert.equal(pad(7), '07');
  assert.equal(fromKey('2026-12-22'), new Date(2026, 11, 22).getTime());
  assert.equal(dkey(addDays(t, 10)), '2027-01-01');
  assert.equal(dkey(monday(t)), '2026-12-21');
  assert.equal(isoWeek(t), 52); assert.equal(isoWeek(new Date(2027, 0, 1)), 53);
  assert.equal(dayIdx([fromKey('2026-12-21')], '2026-12-24'), 3);
  assert.equal(hm(at(t, '17:30')), '17:30'); assert.equal(dkey(at(t, '1:00', 1)), '2026-12-23');
  assert.equal(idTime('261222-093409'), new Date(2026, 11, 22, 9, 34, 9).getTime());
});
test('durate e testo', () => {
  assert.equal(fdur(1.5 * H), '1h30'); assert.equal(fdur(-5), '0h00');
  assert.equal(clock(3 * H + 61000), '3:01:01');
  assert.equal(low('  Salesforce '), 'salesforce'); assert.equal(low(undefined), '');
});
