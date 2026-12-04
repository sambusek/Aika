// Aika: funziona anche senza rete o con rete scarsa (cantiere).
// - file con l'impronta nel nome (/assets/…): non cambiano mai, prima la cache;
// - pagina e resto: prima la rete, ma se non risponde entro 3,5 secondi si usa la copia in cache
//   (e la rete, quando arriva, aggiorna la cache per la volta dopo).
const C = 'aika-v2';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const put = (r, res) => { if (res && res.ok) { const cp = res.clone(); caches.open(C).then(c => c.put(r, cp)); } return res; };
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => put(r, res))));
    return;
  }
  const net = fetch(r).then(res => put(r, res));
  e.respondWith(new Promise(resolve => {
    let done = false;
    const fallback = () => caches.match(r).then(m => m || (r.mode === 'navigate' ? caches.match('/') : null));
    const t = setTimeout(() => fallback().then(m => { if (m && !done) { done = true; resolve(m); } }), 3500);
    net.then(res => { clearTimeout(t); if (!done) { done = true; resolve(res); } })
      .catch(() => { clearTimeout(t); fallback().then(m => { if (!done) { done = true; resolve(m || Response.error()); } }); });
  }));
  e.waitUntil(net.catch(() => {}));
});
