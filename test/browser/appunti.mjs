// Prove nel browser sulla sicurezza degli appunti: Aika vera (la build in dist/) in Chrome senza finestra.
// Uso: npm run build && npm run test:browser   (Chrome: variabile AIKA_CHROME, oppure i percorsi soliti)
// Ogni prova parte da un vault vuoto nel browser (OPFS) e simula una situazione in cui in passato si perdeva testo.
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const CHROME = [process.env.AIKA_CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(p => p && existsSync(p));
if (!CHROME) { console.log('Prove nel browser SALTATE: Chrome non trovato (indica il percorso in AIKA_CHROME).'); process.exit(0); }
if (!existsSync('dist/index.html')) { console.error('Manca la build: esegui prima npm run build.'); process.exit(1); }

const server = await preview({ preview: { port: 0, strictPort: false, open: false }, logLevel: 'silent' });
const URL = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });

const iso = ms => { const t = new Date(ms); return new Date(t - t.getTimezoneOffset() * 6e4).toISOString().slice(0, 19); };
async function fresh(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, timezoneId: 'Europe/Rome', locale: 'it-IT', ...opts });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.dialogs = []; p.on('dialog', d => { p.dialogs.push(d.type()); (p.onDialog || (x => x.accept()))(d); });
  await p.goto(URL + '/'); await p.click('[data-a=welcomeBrowser]'); await p.waitForTimeout(400);
  p.errs = errs; return p;
}
const writeFiles = (p, files) => p.evaluate(async files => {
  const r = await (await navigator.storage.getDirectory()).getDirectoryHandle('Aika');
  // come farebbe la sincronizzazione: i file scritti si segnalano (touch.js), così la rilettura rapida li vede
  const bc = new BroadcastChannel('aika-touch');
  for (const [n, t] of Object.entries(files)) { const h = await r.getFileHandle(n, { create: true }); const w = await h.createWritable(); await w.write(t); await w.close(); bc.postMessage({ r: 'Aika', p: n }); }
  bc.close();
}, files);
const readFile = (p, n) => p.evaluate(async n => { const r = await (await navigator.storage.getDirectory()).getDirectoryHandle('Aika'); return (await (await r.getFileHandle(n)).getFile()).text(); }, n);
const runningEntry = (id, title, start) => `---\ninizio: ${iso(start)}\nsessioni:\n  - [${iso(start)}]\ntitolo: ${title}\n---\n`;
async function openEntry(p, title) {
  await p.goto(URL + '/#tracker'); await p.waitForTimeout(700);
  await p.evaluate(t => [...document.querySelectorAll('.tb')].find(x => x.textContent.includes(t)).click(), title); await p.waitForSelector('#nt');
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('gli appunti si salvano da soli: una ricarica della pagina non li perde', async () => {
  const p = await fresh();
  await writeFiles(p, { '261218-093409.md': runningEntry('261218-093409', 'Riunione', Date.now() - 3600e3) });
  await p.reload(); await p.waitForTimeout(700); await openEntry(p, 'Riunione');
  await p.type('#nt', 'Primo punto discusso'); await p.waitForTimeout(1800);
  assert.match(await p.$eval('#edsaved', x => x.textContent), /Salvato/);
  assert.match(await readFile(p, '261218-093409.md'), /Primo punto discusso/);
  p.onDialog = d => d.accept(); await p.reload(); await p.waitForTimeout(800); await openEntry(p, 'Riunione');
  assert.equal(await p.$eval('#nt', t => t.value), 'Primo punto discusso');
  return p;
});

test('ricarica subito dopo una battuta: avviso con la versione più recente da ripristinare', async () => {
  const p = await fresh();
  await writeFiles(p, { '261218-093409.md': runningEntry('261218-093409', 'Riunione', Date.now() - 3600e3) + 'Testo salvato\n' });
  await p.reload(); await p.waitForTimeout(700); await openEntry(p, 'Riunione');
  // la copia locale c'è già (0,4 s), il file non ancora: simulo la chiusura brusca togliendo i salvataggi in uscita
  await p.evaluate(() => { const t = document.querySelector('#nt'); t.value += ' e poi altro'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.waitForTimeout(600);
  await p.evaluate(() => { window.addEventListener('beforeunload', e => e.stopImmediatePropagation(), true); window.addEventListener('pagehide', e => e.stopImmediatePropagation(), true); document.addEventListener('visibilitychange', e => e.stopImmediatePropagation(), true); });
  await p.reload(); await p.waitForTimeout(900); await openEntry(p, 'Riunione');
  assert.equal(await p.$eval('#nt', t => t.value), 'Testo salvato');
  await p.click('.nbdraft [data-a=nbrest]');
  assert.equal(await p.$eval('#nt', t => t.value), 'Testo salvato e poi altro');
  return p;
});

test('entry fermata da un altro dispositivo con l’editor aperto: si salva, lo stop resta', async () => {
  const p = await fresh();
  const st = Date.now() - 3600e3;
  await writeFiles(p, { '261218-093409.md': runningEntry('261218-093409', 'Riunione', st) });
  await p.reload(); await p.waitForTimeout(700); await openEntry(p, 'Riunione');
  await p.type('#nt', 'Appunti dal pc');
  await writeFiles(p, {
    '261218-093409.md': `---\ninizio: ${iso(st)}\nsessioni:\n  - [${iso(st)}, ${iso(st + 1800e3)}]\ntitolo: Riunione\n---\n`,
    '261218-101600.md': runningEntry('261218-101600', 'Altra cosa', st + 1900e3),
  });
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await p.waitForTimeout(2500);
  await p.click('.edback'); await p.waitForTimeout(800);
  assert.equal(await p.$('#ov.on .err:not(:empty)'), null, 'nessun errore al salvataggio');
  const f = await readFile(p, '261218-093409.md');
  assert.match(f, /Appunti dal pc/);
  assert.match(f, new RegExp(`\\[${iso(st)}, ${iso(st + 1800e3)}\\]`), 'lo stop arrivato da fuori resta');
  return p;
});

test('entry nuova mai salvata: all’apertura si propone di recuperare gli appunti', async () => {
  const p = await fresh();
  await p.goto(URL + '/#tracker'); await p.waitForTimeout(500);
  await p.click('[data-a=newnote]'); await p.waitForSelector('#nt');
  await p.click('#nt'); await p.keyboard.type('Appunti di una entry nuova'); await p.waitForTimeout(700);
  p.onDialog = d => d.accept(); await p.reload(); await p.waitForTimeout(3500);
  assert.match(await p.$eval('#ov.on #box h2', x => x.textContent), /Appunti non salvati/);
  await p.click('[data-a=nbrec]'); await p.waitForSelector('#nt');
  assert.equal(await p.$eval('#nt', t => t.value), 'Appunti di una entry nuova');
  await p.click('.edback'); await p.waitForTimeout(600);
  await p.reload(); await p.waitForTimeout(3500);
  assert.equal(await p.$('#ov.on #box h2'), null, 'dopo il salvataggio non si ripropone');
  return p;
});

test('«Annulla le modifiche» chiede conferma; se confermi torna il testo di apertura', async () => {
  const p = await fresh();
  await writeFiles(p, { '261218-093409.md': runningEntry('261218-093409', 'Riunione', Date.now() - 3600e3) + 'Originale\n' });
  await p.reload(); await p.waitForTimeout(700); await openEntry(p, 'Riunione');
  await p.fill('#nt', 'Cambiato'); await p.waitForTimeout(1800);
  p.onDialog = d => d.dismiss(); await p.evaluate(() => document.querySelector('[data-a=edcancel]').click()); await p.waitForTimeout(200);
  assert.ok(await p.$('#nt'), 'rifiutando la conferma l’editor resta aperto');
  assert.equal(await p.$eval('#nt', t => t.value), 'Cambiato');
  p.onDialog = d => d.accept(); await p.evaluate(() => document.querySelector('[data-a=edcancel]').click()); await p.waitForTimeout(600);
  assert.match(await readFile(p, '261218-093409.md'), /Originale/);
  await openEntry(p, 'Riunione');
  await p.click('[data-a=nbopen]');
  assert.match(await p.$eval('#nbbox', x => x.textContent), /Cambiato/, 'il testo annullato resta tra le versioni del dispositivo');
  return p;
});

test('una entry appena avviata non sparisce per una rilettura dei file', async () => {
  const p = await fresh();
  await p.goto(URL + '/#tracker'); await p.waitForTimeout(500);
  await p.click('.tkin'); await p.keyboard.type('Avviata adesso'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  assert.ok(await p.$('[data-a=stop]'), 'con Invio il tempo parte e la barra lo mostra subito');
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(1500);
  const files = await p.evaluate(async () => { const r = await (await navigator.storage.getDirectory()).getDirectoryHandle('Aika'); const out = [];
    for await (const [n, h] of r.entries()) if (n.endsWith('.md') && n !== 'aika.md') out.push(await (await h.getFile()).text()); return out; });
  assert.ok(files.some(t => t.includes('Avviata adesso')), 'il file della entry c’è');
  assert.ok(await p.$('[data-a=stop]'), 'il tempo risulta ancora in corso');
  return p;
});

test('Report Prisma: righe con soli progetti (anche con la virgola nel nome) e scaricamento del file Excel', async () => {
  const p = await fresh({ acceptDownloads: true });
  const d = new Date(), y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = '01', s0 = `${y}-${m}-${dd}T09:00:00`, s1 = `${y}-${m}-${dd}T11:00:00`;
  await writeFiles(p, {
    'aika.md': '---\nprogetti:\n  - nome: Salesforce\n  - nome: "CBU (I22-0001 PV2: riunioni, corsi interni)"\nreport_prisma:\n  righe:\n    - progetti: [Salesforce]\n    - progetti: ["CBU (I22-0001 PV2: riunioni", corsi interni)]\n---\n',
    [`${String(y).slice(2)}${m}${dd}-090000.md`]: `---\ninizio: ${s0}\nsessioni:\n  - [${s0}, ${s1}]\ntitolo: Lavoro\nprogetto: Salesforce\n---\n`,
  });
  await p.reload(); await p.waitForTimeout(800);
  await p.goto(URL + '/#report'); await p.waitForTimeout(600);
  await p.click('[data-a=prisma]'); await p.waitForSelector('[name=p_1]', { state: 'attached' });
  assert.equal(await p.$eval('[name=p_1]', x => x.value), 'CBU (I22-0001 PV2: riunioni, corsi interni)', 'il nome spezzato si ricuce');
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click('#box button:not([type])')]);
  assert.match(dl.suggestedFilename(), /^Report Prisma \d{4}-\d\d\.xlsx$/);
  return p;
});

test('Foglio ore UT: righe proposte e copiate per Excel', async () => {
  const p = await fresh({ permissions: ['clipboard-read', 'clipboard-write'] });
  const d = new Date(), y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), s0 = `${y}-${m}-01T09:00:00`, s1 = `${y}-${m}-01T12:00:00`;
  await writeFiles(p, {
    'aika.md': '---\nprogetti:\n  - nome: Salesforce\n    committente: Il Prisma\n  - nome: Casa\n    committente: Io\n---\n',
    [`${String(y).slice(2)}${m}01-090000.md`]: `---\ninizio: ${s0}\nsessioni:\n  - [${s0}, ${s1}]\ntitolo: Riunione con ARUP\nprogetto: Salesforce\n---\n`,
    [`${String(y).slice(2)}${m}01-130000.md`]: `---\ninizio: ${y}-${m}-01T13:00:00\nsessioni:\n  - [${y}-${m}-01T13:00:00, ${y}-${m}-01T14:00:00]\ntitolo: Personale\nprogetto: Casa\n---\n`,
  });
  await p.reload(); await p.waitForTimeout(800); await p.goto(URL + '/#report'); await p.waitForTimeout(600);
  await p.click('[data-a=utopen]'); await p.waitForSelector('.uttab');
  await p.click('[data-a=utcopy]'); await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), `MS\t${+m}\t1\tSalesforce\t3\t\tRiunione\tRiunione con ARUP`);
  return p;
});

test('Esplora e Ctrl+O: si trova una entry, si apre accanto all’albero e si modifica', async () => {
  const p = await fresh();
  await writeFiles(p, { '261218-093409.md': `---\ninizio: 2026-12-18T09:34:09\nsessioni:\n  - [2026-12-18T09:34:09, 2026-12-18T10:15:00]\ntitolo: Riunione interna PCSA\n---\nTesto della riunione\n` });
  await p.evaluate(() => localStorage.setItem('aika-dexp', '1'));
  await p.reload(); await p.waitForTimeout(800); await p.goto(URL + '/#diario'); await p.waitForTimeout(600);
  await p.keyboard.press('Control+o'); await p.waitForSelector('#palq'); await p.keyboard.type('pcsa'); await p.waitForTimeout(150); await p.keyboard.press('Enter');
  await p.waitForSelector('#expane .rdbody'); assert.match(await p.$eval('#expane h1', x => x.textContent), /Riunione interna PCSA/);
  await p.keyboard.press('e'); await p.waitForSelector('#nt'); await p.waitForTimeout(200); await p.focus('#nt'); await p.keyboard.press('Control+End'); await p.keyboard.type(' e altro'); await p.waitForTimeout(1500);
  await p.click('.edback'); await p.waitForTimeout(500);
  const txt = await p.$eval('#expane', x => x.innerText).catch(e => 'NO PANE ' + e.message); assert.match(txt, /Testo della riunione e altro/, txt.replace(/\n/g, ' | ').slice(0, 300));
  return p;
});

test('la bozza di una entry esistente non ancora scaricata non viene proposta come entry nuova (niente sovrascritture)', async () => {
  const p = await fresh();
  await writeFiles(p, { '261221-101500.md': `---\ninizio: 2026-12-21T10:15:00\nsessioni:\n  - [2026-12-21T10:15:00, 2026-12-21T11:00:00]\ntitolo: Riunione con Kerakoll\nprogetto: Marsh\n---\n` });
  await p.reload(); await p.waitForTimeout(700); await p.goto(URL + '/#diario'); await p.waitForTimeout(500);
  await p.evaluate(() => { const b = document.createElement('button'); b.dataset.a = 'edit'; b.dataset.id = '261221-101500'; document.body.appendChild(b); b.click(); });
  await p.waitForSelector('#nt'); await p.waitForTimeout(200); await p.focus('#nt'); await p.keyboard.type('Appunti microresinatura'); await p.waitForTimeout(700);
  // il file sparisce dalla copia locale (come su un dispositivo dove non è ancora arrivato) e l'app riparte
  await p.evaluate(async () => { const r = await (await navigator.storage.getDirectory()).getDirectoryHandle('Aika'); try { await r.removeEntry('261221-101500.md'); } catch (e) {} for await (const [n, h] of r.entries()) if (n === '.aika-cache.json') await r.removeEntry(n);
    window.addEventListener('beforeunload', e => e.stopImmediatePropagation(), true); window.addEventListener('pagehide', e => e.stopImmediatePropagation(), true); document.addEventListener('visibilitychange', e => e.stopImmediatePropagation(), true); });
  p.onDialog = d => d.accept(); await p.reload(); await p.waitForTimeout(3500);
  assert.equal(await p.$('#ov.on #box h2'), null, 'nessuna proposta di recupero per una entry che esiste altrove');
  return p;
});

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
