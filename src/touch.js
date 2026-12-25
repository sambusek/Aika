// Aika — registro dei file toccati nella copia locale (OPFS). Chi scrive o cancella un file lo segnala qui;
// la rilettura del vault e il confronto con Dropbox possono così guardare solo quei file invece di rileggerli tutti
// (migliaia di file: sul telefono una rilettura completa a ogni salvataggio rende l'app lenta).
// Le segnalazioni passano anche alle altre schede aperte con BroadcastChannel.
const subs = new Set();
let bc = null;
try { bc = new BroadcastChannel('aika-touch'); bc.onmessage = e => { const d = e.data || {}; for (const f of subs) f(d.r, d.p); }; if (bc.unref) bc.unref(); } catch (e) { /* non disponibile (Node) */ }
export function onTouch(f) { subs.add(f); return () => subs.delete(f); }
export function touched(root, path) {
  const r = root && root.name || '';
  for (const f of subs) f(r, path);
  try { bc && bc.postMessage({ r, p: path }); } catch (e) { /* ignora */ }
}

// ---------- registro persistente delle scritture (per un avvio rapido) ----------
// Per ogni copia locale (root) si tiene in localStorage l'elenco dei file scritti o tolti dopo l'ultima .aika-cache.json:
// all'avvio i file fuori dall'elenco si prendono dalla cache senza controllarne data e dimensione uno per uno.
// Il file si segna PRIMA di scriverlo (un'interruzione a metà lascia l'elenco più lungo, mai più corto). Se l'elenco non
// si può scrivere o diventa troppo lungo si cancella: al prossimo avvio si controllano tutti i file come prima.
const JMAX = 300;
const jkey = root => 'aika-j:' + ((root && root.name) || '');
const ls = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } };
export function jRead(root) {
  const L = ls(); if (!L) return null;
  try { const j = JSON.parse(L.getItem(jkey(root)) || 'null'); return j && Array.isArray(j.p) ? j : null; } catch (e) { return null; }
}
export function jDrop(root) { const L = ls(); try { L && L.removeItem(jkey(root)); } catch (e) { /* ignora */ } }
export function jWrite(root, j) {
  const L = ls(); if (!L) return false;
  try { L.setItem(jkey(root), JSON.stringify(j)); return true; } catch (e) { jDrop(root); return false; }
}
export function journal(root, path) {
  const j = jRead(root); if (!j) return; // nessun registro attivo: all'avvio si controllerà tutto
  if (j.p.includes(path)) return;
  j.p.push(path);
  if (j.p.length > JMAX) jDrop(root); else jWrite(root, j);
}
