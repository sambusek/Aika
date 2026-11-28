import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getStroke } from 'perfect-freehand';
import { simplify, toPathD } from '../src/sketch.js';

test('un tratto a pennino diventa un path SVG compatto', () => {
  // tratto ondulato di 300 punti, come lo registra un pennino
  const pts = [...Array(300)].map((_, i) => [100 + i * 3, 400 + Math.sin(i / 15) * 60, 0.3 + 0.4 * Math.abs(Math.sin(i / 40))]);
  const outline = getStroke(pts, { size: 5, thinning: 0.6, smoothing: 0.5, streamline: 0.45, last: true });
  const simple = simplify(outline, 0.35);
  const d = toPathD(simple);
  assert.ok(simple.length < outline.length / 2, `${simple.length} punti su ${outline.length}`);
  assert.match(d, /^M[\d.]+ [\d.]+l/);
  assert.ok(d.endsWith('z'));
  const raw = JSON.stringify(pts).length;
  console.log(`punti pennino ${pts.length} → contorno ${outline.length} → semplificato ${simple.length}; path ${d.length} caratteri (grezzo ${raw})`);
  assert.ok(d.length < 2500);
});
