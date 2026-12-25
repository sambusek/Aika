// Misura dell'avvio (non fa parte delle prove): vault con N entry, processore rallentato 4x come su un telefono.
// Uso: npm run build && N=3000 node test/browser/misura.mjs — stampa i tempi di compilazione, la prima vista e le funzioni più costose.
import { run, test, fresh, writeFiles, URL, iso } from './harness.mjs';
const N = +(process.env.N || 3000);
test('misura avvio con ' + N + ' entry', async () => {
  const p = await fresh();
  const pr = ['Salesforce', 'Marsh', 'Organizzazione', 'Lab Barazzetta-Guerritore', 'Casa Galvalade', '3VSM'];
  const t0 = Date.now() - 370 * 864e5; let F = { 'aika.md': '---\nprogetti:\n' + pr.map(n => '  - nome: ' + n + '\n').join('') + '---\n' };
  for (let i = 0; i < N; i++) {
    const a = t0 + Math.floor(i / 8) * 864e5 + (8 + (i % 8)) * 36e5, n = iso(a), id = n.slice(2, 10).replace(/-/g, '') + '-' + n.slice(11).replace(/:/g, '');
    F[id + '.md'] = `---\ninizio: ${n}\nsessioni:\n  - [${n}, ${iso(a + 50 * 6e4)}]\ntitolo: Attività ${i % 37}\nprogetto: ${pr[i % 6]}\ntag: [cantiere]\n---\nAppunti della voce ${i}, con qualche riga di testo per avere un vault realistico.\n- [ ] cosa da fare\n`;
    if (i % 500 === 499) { await writeFiles(p, F); F = {}; }
  }
  await writeFiles(p, F);
  await p.reload(); await p.waitForFunction(() => document.body.classList.contains('ready') && !document.body.classList.contains('preload'), null, { timeout: 120000 }); await p.waitForTimeout(2000); // primo giro: indice e cache
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  {
    await p.goto('about:blank');
    const chunks = []; cdp.on('Tracing.dataCollected', e => chunks.push(...e.value));
    const fin = new Promise(r => cdp.once('Tracing.tracingComplete', r));
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,v8,disabled-by-default-v8.compile', transferMode: 'ReportEvents' });
    const s = Date.now();
    await p.goto(URL + '/#tracker', { waitUntil: 'commit' });
    await p.waitForFunction(() => document.querySelector('#view') && document.querySelector('#view').innerText.length > 200 && !document.body.classList.contains('aligning'), null, { timeout: 60000 });
    const tv = Date.now() - s;
    await p.waitForFunction(() => document.body.classList.contains('ready') && !document.body.classList.contains('preload'), null, { timeout: 60000 });
    const ti = Date.now() - s;
    await p.waitForTimeout(1500); await cdp.send('Tracing.end'); await fin;
    const sum = {}; for (const e of chunks) if (e.ph === 'X' && e.dur) { const k = e.name; sum[k] = (sum[k] || 0) + e.dur / 1000; }
    const nav = await p.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; const js = performance.getEntriesByType('resource').filter(r => /index-.*\.js/.test(r.name))[0]; return { dcl: Math.round(n.domContentLoadedEventEnd), js: js && Math.round(js.responseEnd) }; });
    console.log('\n== avvio tracker: vista dopo', tv, 'ms, pronta ai tocchi dopo', ti, 'ms; JS scaricato a', nav.js, 'ms; DOMContentLoaded a', nav.dcl, 'ms');
    for (const k of ['v8.compile', 'V8.CompileCode', 'v8.parseOnBackground', 'V8.ParseProgram', 'EvaluateScript', 'v8.run', 'FunctionCall', 'v8.compileModule', 'v8.evaluateModule', 'TimerFire', 'FireAnimationFrame', 'Layout', 'UpdateLayoutTree', 'Paint', 'RunTask']) if (sum[k]) console.log('  ', k.padEnd(22), sum[k].toFixed(0), 'ms');
  }
  for (const v of ['tracker']) {
    await p.goto('about:blank');
    await cdp.send('Performance.enable'); await cdp.send('Profiler.enable'); await cdp.send('Profiler.start');
    const s = Date.now();
    await p.goto(URL + '/#' + v, { waitUntil: 'commit' });
    await p.waitForFunction(() => document.querySelector('#view') && document.querySelector('#view').innerText.length > 200 && !document.body.classList.contains('aligning'), null, { timeout: 60000 });
    const tFirst = Date.now() - s;
    const nEnt = await p.evaluate(() => document.querySelector('#view').innerText.length);
    await p.waitForTimeout(2500);
    const { profile } = await cdp.send('Profiler.stop');
    const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
    // tempo proprio per funzione
    const dt = {}; const ids = profile.samples; const td = profile.timeDeltas; const byId = new Map(profile.nodes.map(n => [n.id, n]));
    for (let i = 0; i < ids.length; i++) { const n = byId.get(ids[i]); const k = n.callFrame.functionName + ' ' + (n.callFrame.url.split('/').pop() || '') + ':' + n.callFrame.lineNumber; dt[k] = (dt[k] || 0) + td[i] / 1000; }
    const top = Object.entries(dt).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `   ${v.toFixed(0).padStart(5)} ms  ${k}`).join('\n');
    console.log(`\n== ${v}: prima vista dopo ${tFirst} ms (testo ${nEnt}) · script ${(m.ScriptDuration * 1000).toFixed(0)} ms · layout ${(m.LayoutDuration * 1000).toFixed(0)} ms · stile ${(m.RecalcStyleDuration * 1000).toFixed(0)} ms\n${top}`);
  }
  return p;
});
await run();
