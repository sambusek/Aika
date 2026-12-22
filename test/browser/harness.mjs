// Banco di prova nel browser: Aika vera (la build in dist/) in Chrome senza finestra, un vault vuoto (OPFS) per ogni prova.
// Le prove stanno in appunti.mjs (sicurezza del testo) e uso.mjs (uso di tutti i giorni); si lanciano con run.mjs.
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const CHROME = [process.env.AIKA_CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(p => p && existsSync(p));
let server, browser;
export let URL = '';

export const iso = ms => { const t = new Date(ms); return new Date(t - t.getTimezoneOffset() * 6e4).toISOString().slice(0, 19); };
export async function fresh(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, timezoneId: 'Europe/Rome', locale: 'it-IT', ...opts });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.dialogs = []; p.on('dialog', d => { p.dialogs.push(d.type()); (p.onDialog || (x => x.accept()))(d); });
  await p.goto(URL + '/'); await p.click('[data-a=welcomeBrowser]'); await p.waitForTimeout(400);
  p.errs = errs; return p;
}
export const writeFiles = (p, files) => p.evaluate(async files => {
  const r = await (await navigator.storage.getDirectory()).getDirectoryHandle('Aika');
  // come farebbe la sincronizzazione: i file scritti si segnalano (touch.js), così la rilettura rapida li vede
  const bc = new BroadcastChannel('aika-touch');
  for (const [n, t] of Object.entries(files)) { const h = await r.getFileHandle(n, { create: true }); const w = await h.createWritable(); await w.write(t); await w.close(); bc.postMessage({ r: 'Aika', p: n }); }
  bc.close();
}, files);
export const readFile = (p, n) => p.evaluate(async n => { const r = await (await navigator.storage.getDirectory()).getDirectoryHandle('Aika'); return (await (await r.getFileHandle(n)).getFile()).text(); }, n);
export const runningEntry = (id, title, start) => `---\ninizio: ${iso(start)}\nsessioni:\n  - [${iso(start)}]\ntitolo: ${title}\n---\n`;
export async function openEntry(p, title) {
  await p.goto(URL + '/#tracker'); await p.waitForTimeout(700);
  await p.evaluate(t => [...document.querySelectorAll('.tb')].find(x => x.textContent.includes(t)).click(), title); await p.waitForSelector('#nt');
}


const tests = [];
export const test = (name, fn) => tests.push({ name, fn });
export { assert };

export async function run() {
  if (!CHROME) { console.log('Prove nel browser SALTATE: Chrome non trovato (indica il percorso in AIKA_CHROME).'); process.exit(0); }
  if (!existsSync('dist/index.html')) { console.error('Manca la build: esegui prima npm run build.'); process.exit(1); }
  server = await preview({ preview: { port: 0, strictPort: false, open: false }, logLevel: 'silent' });
  URL = server.resolvedUrls.local[0].replace(/\/$/, '');
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  let ok = 0, ko = 0;
  for (const t of tests) {
    let p;
    try { p = await t.fn(); if (p && p.errs.length) throw new Error('errori nella pagina: ' + p.errs.join(' | ')); console.log('ok   ' + t.name); ok++; }
    catch (e) { console.log('NO   ' + t.name + '\n     ' + (e.message || e).split('\n')[0]); ko++; }
    finally { if (p) await p.context().close(); }
  }
  await browser.close(); await server.close();
  console.log(`\nprove nel browser: ${ok} ok, ${ko} fallite`);
  process.exit(ko ? 1 : 0);
}
