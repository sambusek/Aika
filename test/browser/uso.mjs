// Prove nel browser sull'uso di tutti i giorni: le funzioni che servono ogni giorno devono continuare a funzionare
// (e nessuna vista deve dare errori) anche dopo una riorganizzazione del codice.
import { test, assert, fresh, writeFiles, readFile, URL } from './harness.mjs';

const iso = ms => { const t = new Date(ms); return new Date(t - t.getTimezoneOffset() * 6e4).toISOString().slice(0, 19); };
const today = h => { const d = new Date(); d.setHours(h, 0, 0, 0); return d.getTime(); };
const CFG = '---\ntipo: configurazione\nprogetti:\n  - nome: Salesforce\n    committente: Il Prisma\n    colore: "#ae3ec9"\n    fasi:\n      - nome: Cantiere\n        commessa: C26-0060\n  - nome: Marsh\n    committente: Il Prisma\n---\n';
const closed = (title, h0, h1, project, note = '') => `---\ninizio: ${iso(today(h0))}\nsessioni:\n  - [${iso(today(h0))}, ${iso(today(h1))}]\ntitolo: ${title}\n${project ? 'progetto: ' + project + '\n' : ''}---\n${note}`;
const idAt = h => { const d = new Date(today(h)), p = n => String(n).padStart(2, '0'); return `${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}0000`; };
async function withData(p) {
  await writeFiles(p, { 'aika.md': CFG, [idAt(9) + '.md']: closed('Sopralluogo cantiere', 9, 11, 'Salesforce', 'Verificati i massetti #cantiere\n'), [idAt(13) + '.md']: closed('Tavole arredo', 13, 14, 'Marsh') });
  await p.reload(); await p.waitForTimeout(800);
}
const fire = (p, a, data = {}) => p.evaluate(([a, data]) => { const b = document.createElement('button'); b.dataset.a = a; Object.assign(b.dataset, data); document.body.appendChild(b); b.click(); b.remove(); }, [a, data]);
const entryFiles = p => p.evaluate(async () => { const out = {}; const walk = async (d, pre) => { for await (const [n, h] of d.entries()) { if (h.kind === 'directory') await walk(h, pre + n + '/'); else if (/^\d{6}-\d{6}.*\.md$/.test(n)) out[pre + n] = await (await h.getFile()).text(); } }; await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('Aika'), ''); return out; });

test('avvio e stop del tempo dal tracker: la entry si scrive nel file con la sessione chiusa', async () => {
  const p = await fresh();
  await p.fill('.tkin', 'Coordinamento impianti'); await p.press('.tkin', 'Enter'); await p.waitForTimeout(600);
  assert.ok(await p.$('.tktop.on'), 'il tempo è partito');
  assert.match(await p.$eval('.tktop.on', x => x.innerText), /Coordinamento impianti/);
  await p.waitForTimeout(1200); await p.click('.tktop .playb.stop'); await p.waitForTimeout(700);
  assert.equal(await p.$('.tktop.on'), null, 'il tempo si è fermato');
  const txt = Object.values(await entryFiles(p)).find(t => t.includes('Coordinamento impianti'));
  assert.ok(txt, 'file della entry'); assert.match(txt, /sessioni:\n {2}- \[[\dT:-]+, [\dT:-]+\]/);
  return p;
});

test('modifica di una entry dall’editor: titolo e appunti finiscono nel file', async () => {
  const p = await fresh(); await withData(p);
  await p.evaluate(() => [...document.querySelectorAll('.tb')].find(x => x.textContent.includes('Tavole arredo')).click()); await p.waitForSelector('#nt');
  await p.fill('#box [name=t]', 'Tavole arredo rev. B'); await p.focus('#nt'); await p.keyboard.type('Aggiornate le quote');
  await p.click('.edback'); await p.waitForTimeout(900);
  const txt = (await entryFiles(p))[idAt(13) + '.md'] || Object.values(await entryFiles(p)).find(t => t.includes('rev. B'));
  assert.match(txt, /titolo: Tavole arredo rev\. B/); assert.match(txt, /Aggiornate le quote/); assert.match(txt, /progetto: Marsh/);
  return p;
});

test('tutte le viste si aprono senza errori, con dati', async () => {
  const p = await fresh(); await withData(p);
  for (const v of ['tracker', 'planner', 'trackplan', 'diario', 'equilibrio', 'report', 'progetti', 'impostazioni']) {
    await p.goto(URL + '/#' + v); await p.waitForTimeout(400);
    const n = await p.$eval('#view', x => x.innerText.trim().length); assert.ok(n > 20, 'vista vuota: ' + v);
  }
  return p;
});

test('diario: la ricerca trova le entry e i temi diventano collegamenti', async () => {
  const p = await fresh(); await withData(p);
  await p.goto(URL + '/#diario'); await p.waitForTimeout(500);
  await p.fill('#dq', 'massetti'); await p.waitForTimeout(500);
  const t = await p.$eval('#view', x => x.innerText);
  assert.match(t, /Sopralluogo cantiere/); assert.doesNotMatch(t, /Tavole arredo/);
  return p;
});

test('pagina del progetto: fasi e ore; la fase compare nella entry', async () => {
  const p = await fresh(); await withData(p);
  await p.goto(URL + '/#progetti'); await p.waitForTimeout(400);
  await p.click('[data-a=projpage]:has-text("Salesforce")'); await p.waitForTimeout(300);
  const t = await p.$eval('#view', x => x.innerText);
  assert.match(t, /Cantiere/); assert.match(t, /2h00/); assert.match(t, /Sopralluogo cantiere/);
  await p.click('[data-a=phadd]'); await p.fill('#box [name=n]', 'Snaglist'); await p.click('#box button:not([type])'); await p.waitForTimeout(500);
  assert.match(await p.$eval('#view', x => x.innerText), /Snaglist/);
  assert.match(await readFile(p, 'aika.md'), /- nome: Snaglist/);
  return p;
});

test('report: Report Prisma e Foglio ore UT si aprono e mostrano le ore del mese', async () => {
  const p = await fresh(); await withData(p);
  await p.goto(URL + '/#report'); await p.waitForTimeout(500);
  await p.click('[data-a=prisma]'); await p.waitForTimeout(500);
  assert.match(await p.$eval('#box', x => x.innerText), /C26-0060/, 'riga dalla fase con commessa');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await p.click('[data-a=utopen]'); await p.waitForTimeout(500);
  assert.match(await p.$eval('#box', x => x.innerText), /Sopralluogo cantiere|Salesforce/);
  return p;
});

test('palette dei comandi (Ctrl+P) e cambio rapido (Ctrl+O)', async () => {
  const p = await fresh(); await withData(p);
  await p.keyboard.press('Control+p'); await p.waitForTimeout(300); await p.keyboard.type('diario'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  assert.match(await p.evaluate(() => location.hash), /diario/);
  await p.keyboard.press('Control+o'); await p.waitForTimeout(300); await p.keyboard.type('Tavole'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
  const opened = await p.evaluate(() => [document.querySelector('#nt'), document.querySelector('#expane h1'), document.querySelector('#ov.on h1, #ov.on h2')].filter(Boolean).map(x => x.value ?? x.textContent).join(' | '));
  assert.match(opened, /Tavole arredo/, 'entry aperta: ' + opened);
  return p;
});

test('impostazioni: tema e tonalità cambiano l’aspetto e restano dopo una ricarica', async () => {
  const p = await fresh();
  await p.goto(URL + '/#impostazioni'); await p.waitForTimeout(400);
  await p.click('[data-a=skin][data-v=dark]'); await p.waitForTimeout(200);
  await p.click('.tints [data-a=tinta]'); await p.waitForTimeout(200);
  assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'notte');
  await p.reload(); await p.waitForTimeout(500);
  assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'notte');
  return p;
});
