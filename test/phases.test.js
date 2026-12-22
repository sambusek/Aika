import test from 'node:test';
import assert from 'node:assert/strict';
import { phaseFor, sortPhases } from '../src/phases.js';

const ps = [{ name: 'Progettazione', from: '', to: '2026-03-31' }, { name: 'Cantiere', from: '2026-04-01', to: '' }, { name: 'Varianti', from: '2026-06-01', to: '2026-06-30' }];
test('la fase si sceglie dalla data; quella iniziata più di recente vince; quella scelta a mano vince sempre', () => {
  assert.equal(phaseFor(ps, '2026-01-15').name, 'Progettazione');
  assert.equal(phaseFor(ps, '2026-03-31').name, 'Progettazione');
  assert.equal(phaseFor(ps, '2026-04-01').name, 'Cantiere');
  assert.equal(phaseFor(ps, '2026-06-10').name, 'Varianti');
  assert.equal(phaseFor(ps, '2026-07-01').name, 'Cantiere');
  assert.equal(phaseFor(ps, '2026-07-01', 'progettazione').name, 'Progettazione');
  assert.equal(phaseFor(ps, '2026-07-01', 'altro').name, 'Cantiere');
  assert.equal(phaseFor([{ name: 'A', from: '2026-05-01', to: '' }], '2026-01-01'), null);
  assert.equal(phaseFor([], '2026-01-01'), null);
  assert.deepEqual(sortPhases(ps.slice().reverse()).map(p => p.name), ['Progettazione', 'Cantiere', 'Varianti']);
});
