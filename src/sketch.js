// Aika — schizzi a pennino salvati come SVG leggero.
// Ogni tratto diventa un <path> con contorno semplificato e coordinate
// a un decimale: uno schizzo fitto resta nell'ordine delle decine di KB.
import { getStroke } from 'perfect-freehand';

const COLORS = ['#111111', '#c92a2a', '#1864ab', '#2b8a3e', '#e67700'];
const SIZES = [['Fine', 2.5], ['Medio', 5], ['Grosso', 10]];
const pad = n => String(n).padStart(2, '0');

// Ramer–Douglas–Peucker: toglie i punti che non cambiano la forma
export function simplify(pts, eps) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-9;
    let max = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > max) { max = d; idx = i; }
    }
    if (max > eps && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const num = n => { const s = (Math.round(n * 10) / 10).toString(); return s.replace(/^0\./, '.').replace(/^-0\./, '-.').replace(/^-0$/, '0'); };
// dec = 1 per i tratti fini, 0 (pixel interi) per gli altri: -40% di testo
export function toPathD(pts, dec = 1) {
  if (!pts.length) return '';
  const k = dec ? 10 : 1;
  const r = pts.map(([x, y]) => [Math.round(x * k) / k, Math.round(y * k) / k]);
  let d = `M${num(r[0][0])} ${num(r[0][1])}l`;
  const parts = [];
  for (let i = 1; i < r.length; i++) parts.push(num(r[i][0] - r[i - 1][0]) + ' ' + num(r[i][1] - r[i - 1][1]));
  return d + parts.join(' ') + 'z';
}

export async function compressImage(file, max = 1600) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  let blob = await new Promise(r => c.toBlob(r, 'image/webp', 0.72));
  let ext = 'webp';
  if (!blob || blob.type !== 'image/webp') { blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.75)); ext = 'jpg'; }
  return { blob, ext, w: c.width, h: c.height };
}

export function openSketch({ vault, file, baseName, onSaved }) {
  const ov = document.createElement('div');
  ov.className = 'skov';
  ov.innerHTML = `<div class="sktb">
    <div class="skg">${COLORS.map((c, i) => `<button type="button" class="skc${i ? '' : ' on'}" data-c="${c}" style="--c:${c}" aria-label="Colore ${i + 1}"></button>`).join('')}</div>
    <div class="skg">${SIZES.map(([l, s], i) => `<button type="button" class="ghost sks${i === 1 ? ' on' : ''}" data-s="${s}">${l}</button>`).join('')}</div>
    <div class="skg"><button type="button" class="ghost skt on" data-t="pen">Penna</button><button type="button" class="ghost skt" data-t="hl">Evidenziatore</button><button type="button" class="ghost skt" data-t="eraser">Gomma</button></div>
    <div class="skg"><button type="button" class="ghost" data-k="undo" aria-label="Annulla">↶</button><button type="button" class="ghost" data-k="redo" aria-label="Ripeti">↷</button>
      <button type="button" class="ghost" data-k="zout" aria-label="Riduci">−</button><button type="button" class="ghost" data-k="fit">Adatta</button><button type="button" class="ghost" data-k="zin" aria-label="Ingrandisci">+</button></div>
    <div class="skg"><button type="button" class="ghost" data-k="bg">Sfondo…</button><button type="button" class="ghost" data-k="finger">Dito: disegna</button><span class="small mute sksize"></span></div>
    <div class="skg" style="margin-left:auto"><button type="button" class="ghost" data-k="close">Chiudi</button><button type="button" data-k="save">Salva schizzo</button></div>
    <input type="file" accept="image/*" hidden>
  </div><div class="skarea"><canvas></canvas><p class="skhint small mute">Disegna con il pennino. Con il dito sposti il foglio, con due dita lo ingrandisci.</p></div>`;
  document.body.appendChild(ov);
  const cv = ov.querySelector('canvas'), ctx = cv.getContext('2d'), area = ov.querySelector('.skarea');
  const hit = document.createElement('canvas').getContext('2d');
  let W = 1600, H = 1200, bg = null; // {name, img, blob, isNew, ext}
  let strokes = [], undo = [], redo = [], cur = null, changed = false;
  let color = COLORS[0], size = 5, tool = 'pen', penSeen = false, fingerDraw = null; // null = automatico
  let s = 1, ox = 0, oy = 0, dpr = 1, raf = 0;
  const touches = new Map(); let gesture = null;

  const opts = st => ({ size: st.size, thinning: st.tool === 'hl' ? 0 : 0.6, smoothing: 0.5, streamline: 0.45, simulatePressure: !st.pen, start: { taper: 0 }, end: { taper: st.tool === 'hl' ? 0 : 8 }, last: true });
  const mkStroke = (fill, alpha, d) => ({ fill, alpha, d, p: new Path2D(d) });

  function resize() {
    dpr = window.devicePixelRatio || 1;
    const r = area.getBoundingClientRect();
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px';
    draw();
  }
  function fit() { const r = area.getBoundingClientRect(); s = Math.min(r.width / W, r.height / H) * 0.96; ox = (r.width - W * s) / 2; oy = (r.height - H * s) / 2; draw(); }
  function zoom(k, cx, cy) { const r = area.getBoundingClientRect(); cx ??= r.width / 2; cy ??= r.height / 2; const ns = Math.min(8, Math.max(0.15, s * k)); ox = cx - (cx - ox) * ns / s; oy = cy - (cy - oy) * ns / s; s = ns; draw(); }
  function draw() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#d9d9d4'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.translate(ox, oy); ctx.scale(s, s);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      if (bg && bg.img) ctx.drawImage(bg.img, 0, 0, W, H);
      for (const st of strokes) { ctx.globalAlpha = st.alpha; ctx.fillStyle = st.fill; ctx.fill(st.p); }
      if (cur && cur.pts.length) { const o = getStroke(cur.pts, { ...opts(cur), last: false }); ctx.globalAlpha = cur.alpha; ctx.fillStyle = cur.fill; ctx.fill(new Path2D(toPathD(o))); }
      ctx.globalAlpha = 1;
    });
  }
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left - ox) / s, (e.clientY - r.top - oy) / s]; };
  const local = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const fingerDraws = () => fingerDraw === null ? !penSeen : fingerDraw;
  const updateSize = () => { const kb = svgText().length / 1024; ov.querySelector('.sksize').textContent = strokes.length ? `${strokes.length} tratti · ${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB` : ''; };
  const fingerLabel = () => { ov.querySelector('[data-k=finger]').textContent = 'Dito: ' + (fingerDraws() ? 'disegna' : 'sposta'); };

  function erase(e) {
    const [x, y] = pos(e); hit.lineWidth = 14 / s;
    for (let i = strokes.length - 1; i >= 0; i--) {
      const st = strokes[i];
      if (hit.isPointInPath(st.p, x, y) || hit.isPointInStroke(st.p, x, y)) { strokes.splice(i, 1); undo.push({ del: st, i }); redo = []; changed = true; draw(); updateSize(); return; }
    }
  }
  function down(e) {
    if (e.pointerType === 'pen' && !penSeen) { penSeen = true; fingerLabel(); }
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* evento sintetico */ }
    if (e.pointerType === 'touch' && !fingerDraws()) {
      touches.set(e.pointerId, local(e));
      gesture = touches.size === 1 ? { pan: local(e), ox, oy } : pinchStart();
      return;
    }
    if (e.button === 1 || (e.pointerType === 'mouse' && e.buttons === 4)) return;
    if (tool === 'eraser' || e.button === 5) { cur = { eraser: true }; erase(e); return; }
    const [x, y] = pos(e);
    const hl = tool === 'hl';
    cur = { pts: [[x, y, e.pointerType === 'pen' ? (e.pressure || 0.5) : 0.5]], pen: e.pointerType === 'pen', size: hl ? 22 : size, tool, fill: hl ? '#ffd43b' : color, alpha: hl ? 0.4 : 1 };
    draw();
  }
  function pinchStart() { const [a, b] = [...touches.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], s, ox, oy }; }
  function move(e) {
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, local(e));
      if (touches.size === 1 && gesture && gesture.pan) { const p = local(e); ox = gesture.ox + p[0] - gesture.pan[0]; oy = gesture.oy + p[1] - gesture.pan[1]; draw(); }
      else if (touches.size === 2 && gesture && gesture.d) {
        const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const ns = Math.min(8, Math.max(0.15, gesture.s * d / gesture.d));
        ox = c[0] - (gesture.c[0] - gesture.ox) * ns / gesture.s; oy = c[1] - (gesture.c[1] - gesture.oy) * ns / gesture.s; s = ns; draw();
      }
      return;
    }
    if (!cur) return;
    if (cur.eraser) { erase(e); return; }
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of (evs.length ? evs : [e])) { const [x, y] = pos(ev); cur.pts.push([x, y, cur.pen ? (ev.pressure || 0.5) : 0.5]); }
    draw();
  }
  function up(e) {
    if (touches.has(e.pointerId)) { touches.delete(e.pointerId); gesture = touches.size === 1 ? { pan: [...touches.values()][0], ox, oy } : null; return; }
    if (!cur) return;
    if (!cur.eraser && cur.pts.length) {
      if (cur.pts.length === 1) cur.pts.push([cur.pts[0][0] + 0.1, cur.pts[0][1] + 0.1, cur.pts[0][2]]);
      const d = toPathD(simplify(getStroke(cur.pts, opts(cur)), 0.4), cur.size < 4 ? 1 : 0);
      const st = mkStroke(cur.fill, cur.alpha, d); strokes.push(st); undo.push({ add: st }); redo = []; changed = true;
    }
    cur = null; draw(); updateSize();
  }
  cv.addEventListener('pointerdown', down);
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY / 300), ...local(e)); else { ox -= e.deltaX; oy -= e.deltaY; draw(); } }, { passive: false });

  function doUndo() { const a = undo.pop(); if (!a) return; if (a.add) strokes.splice(strokes.lastIndexOf(a.add), 1); else strokes.splice(a.i, 0, a.del); redo.push(a); changed = true; draw(); updateSize(); }
  function doRedo() { const a = redo.pop(); if (!a) return; if (a.add) strokes.push(a.add); else strokes.splice(strokes.indexOf(a.del), 1); undo.push(a); changed = true; draw(); updateSize(); }
  const onKey = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); } if (e.key === 'Escape') shut(); };
  document.addEventListener('keydown', onKey);
  const ro = new ResizeObserver(() => { resize(); }); ro.observe(area);

  function svgText(bgName) {
    let t = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" data-aika="1">\n<rect width="${W}" height="${H}" fill="#fff"/>\n`;
    if (bg) t += `<image href="${bgName || bg.name || ''}" width="${W}" height="${H}"/>\n`;
    for (const st of strokes) t += `<path fill="${st.fill}"${st.alpha < 1 ? ` fill-opacity="${st.alpha}"` : ''} d="${st.d}"/>\n`;
    return t + '</svg>\n';
  }
  function shut() {
    if (changed && strokes.length && !window.confirm('Chiudere senza salvare lo schizzo?')) return;
    document.removeEventListener('keydown', onKey); ro.disconnect(); if (bg && bg.url) URL.revokeObjectURL(bg.url); ov.remove();
  }
  async function save() {
    const btn = ov.querySelector('[data-k=save]'); btn.disabled = true; btn.textContent = 'Salvo…';
    try {
      const now = new Date();
      const dir = file && vault.assetPath(file) ? vault.assetPath(file).replace(/[^/]+$/, '') : `Schizzi/${now.getFullYear()}/${pad(now.getMonth() + 1)}/`;
      const name = file || `${baseName || 'Schizzo'}.svg`;
      let bgName = bg && bg.name;
      if (bg && bg.isNew) { bgName = name.replace(/\.svg$/, '') + ' sfondo.' + bg.ext; await vault.writeAsset(dir + bgName, bg.blob); bg.isNew = false; bg.name = bgName; }
      await vault.writeAsset(dir + name, svgText(bgName));
      changed = false;
      onSaved && onSaved(name);
      shut();
    } catch (e) { btn.disabled = false; btn.textContent = 'Salva schizzo'; window.alert('Salvataggio non riuscito: ' + e.message); }
  }
  ov.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.c) { color = b.dataset.c; if (tool !== 'pen') { tool = 'pen'; ov.querySelectorAll('.skt').forEach(x => x.classList.toggle('on', x.dataset.t === 'pen')); } ov.querySelectorAll('.skc').forEach(x => x.classList.toggle('on', x === b)); }
    if (b.dataset.s) { size = +b.dataset.s; ov.querySelectorAll('.sks').forEach(x => x.classList.toggle('on', x === b)); }
    if (b.dataset.t) { tool = b.dataset.t; ov.querySelectorAll('.skt').forEach(x => x.classList.toggle('on', x === b)); }
    const k = b.dataset.k;
    if (k === 'undo') doUndo(); if (k === 'redo') doRedo();
    if (k === 'zin') zoom(1.25); if (k === 'zout') zoom(0.8); if (k === 'fit') fit();
    if (k === 'finger') { fingerDraw = !fingerDraws(); fingerLabel(); }
    if (k === 'bg') { if (strokes.length && !window.confirm('Lo sfondo cambia le proporzioni del foglio: i tratti già fatti potrebbero spostarsi. Continuare?')) return; ov.querySelector('input[type=file]').click(); }
    if (k === 'close') shut();
    if (k === 'save') save();
  });
  ov.querySelector('input[type=file]').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    const c = await compressImage(f);
    const url = URL.createObjectURL(c.blob), img = new Image();
    img.onload = () => { if (bg && bg.url) URL.revokeObjectURL(bg.url); bg = { blob: c.blob, ext: c.ext, isNew: true, url, img }; W = c.w; H = c.h; changed = true; fit(); updateSize(); };
    img.src = url;
  });

  // riapertura di uno schizzo esistente
  (async () => {
    resize(); fit(); fingerLabel();
    if (!file) return;
    const blob = await vault.readAsset(file); if (!blob) return;
    const doc = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
    const svg = doc.documentElement;
    const vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
    if (vb.length === 4 && vb[2] > 0) { W = vb[2]; H = vb[3]; }
    const im = svg.querySelector('image');
    const href = im && (im.getAttribute('href') || im.getAttribute('xlink:href'));
    if (href && !/^data:/.test(href)) {
      const b = await vault.readAsset(href.split('/').pop());
      if (b) { const url = URL.createObjectURL(b), img = new Image(); img.onload = () => draw(); img.src = url; bg = { name: href.split('/').pop(), url, img, isNew: false }; }
    }
    strokes = [...svg.querySelectorAll('path')].map(p => mkStroke(p.getAttribute('fill') || '#111', +(p.getAttribute('fill-opacity') || 1), p.getAttribute('d') || ''));
    fit(); updateSize();
  })();
}

// URL visualizzabile di uno schizzo (con il suo sfondo) o di un'immagine del vault
const cache = new Map();
export async function assetUrl(vault, name) {
  if (cache.has(name)) return cache.get(name);
  const blob = await vault.readAsset(name);
  if (!blob) return null;
  let out = blob;
  if (/\.svg$/i.test(name)) {
    let t = await blob.text();
    const m = t.match(/<image[^>]*href="([^"]+)"/);
    if (m && !/^data:/.test(m[1])) { const u = await assetUrl(vault, m[1].split('/').pop()); t = t.replace(m[1], u || ''); }
    out = new Blob([t], { type: 'image/svg+xml' });
  }
  const url = URL.createObjectURL(out);
  cache.set(name, url);
  return url;
}
export function forgetAsset(name) { const u = cache.get(name); if (u) { URL.revokeObjectURL(u); cache.delete(name); } }
