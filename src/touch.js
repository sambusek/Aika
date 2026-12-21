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
