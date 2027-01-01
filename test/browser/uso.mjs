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
  assert.equal(await p.$('#ov.on'), null, 'la palette si chiude dopo il comando');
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

test('tracker: col mouse un blocco si trascina e cambia orario nel file; «Annulla» lo rimette', async () => {
  const p = await fresh(); await withData(p);
  await p.evaluate(() => localStorage.setItem('aika-tracker', JSON.stringify({ mode: 'day', tab: 'cal' }))); await p.reload(); await p.waitForTimeout(800);
  const b = await p.evaluate(() => { const t = [...document.querySelectorAll('.tb')].find(x => x.textContent.includes('Tavole arredo')); t.scrollIntoView({ block: 'center' }); const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 12 }; });
  const pxh = await p.evaluate(() => { const t = [...document.querySelectorAll('.tb')].find(x => x.textContent.includes('Tavole arredo')); return parseFloat(t.style.height); }); // un'ora
  await p.mouse.move(b.x, b.y); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(b.x, b.y + pxh * i / 8); await p.mouse.up(); await p.waitForTimeout(700);
  assert.match((await entryFiles(p))[idAt(13) + '.md'], new RegExp(`sessioni:\\n  - \\[${iso(today(14)).slice(0, 13)}`), 'spostato di un’ora');
  await p.click('#undot [data-a=undo]'); await p.waitForTimeout(600);
  assert.match((await entryFiles(p))[idAt(13) + '.md'], new RegExp(`sessioni:\\n  - \\[${iso(today(13)).slice(0, 13)}`), 'rimesso a posto');
  return p;
});

test('entry con uno schizzo: l’immagine si vede nell’editor', async () => {
  const p = await fresh();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><path d="M10 50 L90 10" stroke="#000" fill="none"/></svg>';
  await writeFiles(p, { 'aika.md': CFG, [idAt(13) + '.md']: closed('Rilievo bagno', 13, 14, 'Marsh', 'Schema scarichi\n\n![[' + idAt(13) + ' schizzo 1.svg]]\n'), [idAt(13) + ' schizzo 1.svg']: svg });
  await p.reload(); await p.waitForTimeout(800);
  await p.evaluate(() => [...document.querySelectorAll('.tb')].find(x => x.textContent.includes('Rilievo bagno')).click()); await p.waitForSelector('#nt'); await p.waitForTimeout(600);
  const img = await p.$('#box img.sk, #sklist img.sk'); assert.ok(img, 'miniatura dello schizzo');
  assert.ok(await img.evaluate(x => x.complete && x.naturalWidth > 0), 'immagine caricata');
  return p;
});

test('periodo condiviso: spostarsi di un giorno nel tracker vale anche per le altre viste', async () => {
  const p = await fresh(); await withData(p);
  await p.evaluate(() => localStorage.setItem('aika-tracker', JSON.stringify({ mode: 'day', tab: 'cal' }))); await p.reload(); await p.waitForTimeout(800);
  await p.click('[data-a=tknext]'); await p.waitForTimeout(300);
  const want = new Date(); want.setDate(want.getDate() + 1); const wk = want.getFullYear() + '-' + String(want.getMonth() + 1).padStart(2, '0') + '-' + String(want.getDate()).padStart(2, '0');
  assert.equal(await p.evaluate(() => sessionStorage.getItem('aika-day')), wk);
  await p.goto(URL + '/#diario'); await p.waitForTimeout(300); await p.goto(URL + '/#tracker'); await p.waitForTimeout(400);
  assert.equal(await p.evaluate(() => sessionStorage.getItem('aika-day')), wk, 'il giorno resta cambiando vista');
  assert.doesNotMatch(await p.$eval('#view', x => x.innerText), /Tavole arredo/, 'il giorno dopo non ha le entry di oggi');
  return p;
});

test('contesto «lavoro»: nasconde le entry private, «completo» le rimostra', async () => {
  const p = await fresh();
  await writeFiles(p, { 'aika.md': CFG.replace('---\n', '---\n').replace('  - nome: Marsh\n', '  - nome: Casa\n    ambito: privato\n  - nome: Marsh\n'), [idAt(9) + '.md']: closed('Sopralluogo cantiere', 9, 11, 'Salesforce'), [idAt(13) + '.md']: closed('Idraulico casa nuova', 13, 14, 'Casa') });
  await p.reload(); await p.waitForTimeout(800);
  await p.goto(URL + '/#diario'); await p.waitForTimeout(400);
  assert.match(await p.$eval('#view', x => x.innerText), /Idraulico casa nuova/);
  await fire(p, 'ctxset', { k: 'lavoro' }); await p.waitForTimeout(400);
  const t = await p.$eval('#view', x => x.innerText);
  assert.doesNotMatch(t, /Idraulico casa nuova/); assert.match(t, /Sopralluogo cantiere/);
  await fire(p, 'ctxset', { k: 'completo' }); await p.waitForTimeout(400);
  assert.match(await p.$eval('#view', x => x.innerText), /Idraulico casa nuova/);
  return p;
});

test('report: ore del periodo, raggruppamento e scaricamento CSV', async () => {
  const p = await fresh(); await withData(p);
  await p.goto(URL + '/#report'); await p.waitForTimeout(500);
  const t = await p.$eval('#view', x => x.innerText);
  assert.match(t, /Salesforce/); assert.match(t, /Marsh/); assert.match(t, /3h00|3:00/);
  await p.selectOption('#rby', 'committente').catch(() => {}); await p.waitForTimeout(300);
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click('[data-a=dcsv]')]);
  const csv = await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8');
  assert.match(csv, /Sopralluogo cantiere/); assert.match(csv, /Tavole arredo/);
  return p;
});

test('equilibrio: ore della settimana, nuova fascia protetta salvata in aika.md, budget', async () => {
  const p = await fresh(); await withData(p);
  await p.goto(URL + '/#equilibrio'); await p.waitForTimeout(500);
  assert.match(await p.$eval('#view', x => x.innerText), /Fasce protette/);
  await p.click('[data-a=slotadd]'); await p.fill('#box [name=n]', 'Pranzo'); await p.fill('#box [name=f]', '13:00'); await p.fill('#box [name=t]', '14:00');
  await p.click('#box button:not([type])'); await p.waitForTimeout(500);
  assert.match(await p.$eval('#view', x => x.innerText), /Pranzo/);
  assert.match(await readFile(p, 'aika.md'), /Pranzo/);
  await p.click('[data-a=budget]'); await p.waitForTimeout(300);
  assert.match(await p.$eval('#box', x => x.innerText), /Assegna le ore della settimana/);
  return p;
});

test('diario: lettura con passaggio alla entry successiva, «Solo con testo», vista salvata', async () => {
  const p = await fresh(); await withData(p);
  await p.goto(URL + '/#diario'); await p.waitForTimeout(500);
  await p.click('[data-a=dmode][data-v=r]').catch(() => {}); await p.waitForTimeout(300);
  await p.click('[data-a=dread]'); await p.waitForTimeout(400);
  const t1 = await p.$eval('#ov.on', x => x.innerText);
  await p.click('#ov.on [data-a=rdnav]:not([disabled])'); await p.waitForTimeout(400);
  const t2 = await p.$eval('#ov.on', x => x.innerText);
  assert.notEqual(t1, t2, 'passa a un’altra entry');
  assert.ok(/Sopralluogo cantiere/.test(t1 + t2) && /Tavole arredo/.test(t1 + t2));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.click('[data-a=dfull]'); await p.waitForTimeout(400);
  const t = await p.$eval('#dres', x => x.innerText);
  assert.match(t, /Sopralluogo cantiere/); assert.doesNotMatch(t, /Tavole arredo/, 'solo le entry con appunti: ' + t.replace(/\n/g, ' | ').slice(0, 300));
  await p.click('[data-a=dfull]'); await p.waitForTimeout(300);
  await p.click('[data-a=dfday]'); await p.waitForTimeout(400);
  await p.click('[data-a=dfsave]'); await p.fill('#box [name=n]', 'Oggi'); await p.click('#box button:not([type])'); await p.waitForTimeout(600);
  assert.match(await readFile(p, 'aika.md'), /viste:[\s\S]*Oggi/);
  assert.match(await p.evaluate(() => location.hash), /diario-oggi/);
  return p;
});

test('planner e Track & Plan: la pianificazione compare come barra, lo zoom cambia, Track & Plan la mostra', async () => {
  const p = await fresh(); await withData(p);
  const id = idAt(16);
  await writeFiles(p, { [id + '.md']: `---\ninizio: ${iso(today(16))}\ntitolo: Computo varianti\nprogetto: Marsh\npianificata: 3h\n---\n` });
  await p.reload(); await p.waitForTimeout(800);
  await p.goto(URL + '/#planner'); await p.waitForTimeout(500);
  assert.ok(await p.$('.pbar'), 'barra della pianificazione'); assert.match(await p.$eval('#view', x => x.innerText), /Computo varianti/);
  await p.click('[data-a=pzoom][data-z=month], [data-a=pzoom]:nth-of-type(2)'); await p.waitForTimeout(400);
  assert.ok(await p.$('.pbar'), 'barra anche con lo zoom cambiato');
  await p.goto(URL + '/#trackplan'); await p.waitForTimeout(500);
  assert.match(await p.$eval('#view', x => x.innerText), /Marsh/);
  return p;
});

test('editor: nuova pianificazione dal planner e fase scelta a mano scritta nel file', async () => {
  const p = await fresh(); await withData(p);
  await p.goto(URL + '/#planner'); await p.waitForTimeout(400);
  const d = await p.evaluate(() => { const x = new Date(); x.setDate(x.getDate() + 1); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); });
  await fire(p, 'padd', { d }); await p.waitForSelector('#box [name=t]');
  await p.fill('#box [name=t]', 'Rilievo piano terra'); await p.fill('#box [name=h]', '4');
  await p.click('#box button:not([type])'); await p.waitForTimeout(600);
  let pl; for (let k = 0; k < 10 && !pl; k++) { pl = Object.values(await entryFiles(p)).find(t => t.includes('Rilievo piano terra')); if (!pl) await p.waitForTimeout(300); } // la scrittura può tardare un po'
  assert.ok(pl, 'file della pianificazione'); assert.match(pl, /pianificata: 4h/);
  await p.goto(URL + '/#tracker'); await p.waitForTimeout(400);
  await p.evaluate(() => [...document.querySelectorAll('.tb')].find(x => x.textContent.includes('Sopralluogo cantiere')).click()); await p.waitForSelector('#nt');
  assert.ok(await p.$('#edfase select[name=fz]'), 'selettore della fase');
  await p.selectOption('[name=fz]', 'Cantiere'); await p.click('.edback'); await p.waitForTimeout(700);
  assert.match((await entryFiles(p))[idAt(9) + '.md'], /fase: Cantiere/);
  return p;
});

test('tracker col dito: un tocco veloce non sposta, la pressione lunga sì; «Annulla» rimette', async () => {
  const p = await fresh(); await withData(p);
  await p.evaluate(() => localStorage.setItem('aika-tracker', JSON.stringify({ mode: 'day', tab: 'cal' }))); await p.reload(); await p.waitForTimeout(800);
  const top = () => p.evaluate(() => [...document.querySelectorAll('.tb')].find(x => x.textContent.includes('Tavole arredo')).style.top);
  const gesture = (sel, dy, hold) => p.evaluate(async ([sel, dy, hold]) => {
    const el = [...document.querySelectorAll('.tb')].find(x => x.textContent.includes('Tavole arredo')); const t = sel ? el.querySelector(sel) : el; t.scrollIntoView({ block: 'center' });
    const r = t.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const ev = (type, yy) => t.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', clientX: x, clientY: yy, isPrimary: true, pointerId: 7 }));
    ev('pointerdown', y); await new Promise(r => setTimeout(r, hold)); for (let i = 1; i <= 6; i++) { ev('pointermove', y + dy * i / 6); await new Promise(r => setTimeout(r, 16)); } ev('pointerup', y + dy); await new Promise(r => setTimeout(r, 500));
  }, [sel, dy, hold]);
  const t0 = await top();
  await gesture(null, 60, 50); assert.equal(await top(), t0, 'tocco e trascino subito: non si sposta');
  await gesture('.rs', 60, 10); assert.equal(await top(), t0, 'maniglia toccata subito: non si allunga');
  await gesture(null, 5, 700); assert.equal(await top(), t0, 'pressione lunga e tremolio: non si sposta');
  await gesture(null, 60, 700); assert.notEqual(await top(), t0, 'pressione lunga e spostamento: si sposta');
  await p.click('#undot [data-a=undo]'); await p.waitForTimeout(500); assert.equal(await top(), t0, 'Annulla');
  return p;
});

test('tracker: «Riprendi» dall’elenco riavvia un lavoro e l’orario di inizio del tempo in corso si corregge', async () => {
  // un lavoro finito un'ora e mezza fa (non nel futuro: l'inizio corretto deve venire dopo le sessioni già chiuse)
  const p = await fresh(), a0 = Math.floor((Date.now() - 150 * 60000) / 6e4) * 6e4, a1 = a0 + 60 * 60000, pp = n => String(n).padStart(2, '0'), d0 = new Date(a0);
  const rid = `${String(d0.getFullYear()).slice(2)}${pp(d0.getMonth() + 1)}${pp(d0.getDate())}-${pp(d0.getHours())}${pp(d0.getMinutes())}00`;
  await writeFiles(p, { 'aika.md': CFG, [rid + '.md']: `---\ninizio: ${iso(a0)}\nsessioni:\n  - [${iso(a0)}, ${iso(a1)}]\ntitolo: Tavole arredo\nprogetto: Marsh\n---\n` });
  await p.evaluate(() => localStorage.setItem('aika-tracker', JSON.stringify({ mode: 'day', tab: 'list' }))); await p.reload(); await p.waitForTimeout(800);
  await p.click(`[data-a=resume][data-id="${rid}"]`); await p.waitForTimeout(700);
  assert.ok(await p.$('.tktop.on'), 'tempo ripreso'); assert.match(await p.$eval('.tktop', x => x.innerText), /Tavole arredo/);
  await p.click('#elapsed'); await p.waitForSelector('#rstart');
  const t5 = new Date(Date.now() - 7 * 60000), hhmm = String(t5.getHours()).padStart(2, '0') + ':' + String(t5.getMinutes()).padStart(2, '0');
  await p.fill('#rstart', hhmm); await p.click('[data-a=rok]'); await p.waitForTimeout(700);
  const all = Object.values(await entryFiles(p)).join('\n');
  assert.ok(all.includes('T' + hhmm + ':00]') || all.includes('T' + hhmm + ':00\n') || new RegExp('- \\[[^,\\]]*T' + hhmm + ':00\\]').test(all), 'inizio corretto a ' + hhmm + ' nel file');
  await p.click('.tktop .playb.stop'); await p.waitForTimeout(500);
  assert.equal(await p.$('.tktop.on'), null);
  return p;
});

test('Esplora: raggruppa per progetto, apre i rami, ← → tra le entry e lettura con «Diario»', async () => {
  const p = await fresh();
  // tre entry di oggi (il diario mostra il periodo corrente), a ore diverse
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const e = (h, t, pr) => { const a = iso(+t0 + h * 36e5), b = iso(+t0 + (h + 1) * 36e5), n = a.slice(2, 10).replace(/-/g, '') + '-' + a.slice(11).replace(/:/g, '');
    return [n + '.md', `---\ninizio: ${a}\nsessioni:\n  - [${a}, ${b}]\ntitolo: ${t}\nprogetto: ${pr}\n---\nAppunti ${t}\n`]; };
  await writeFiles(p, Object.fromEntries([e(1, 'Prima voce', 'Marsh'), e(2, 'Seconda voce', 'Marsh'), e(3, 'Terza voce', 'Salesforce')]));
  await p.evaluate(() => localStorage.setItem('aika-dexp', '1'));
  await p.reload(); await p.waitForTimeout(800); await p.goto(URL + '/#diario'); await p.waitForTimeout(600);
  await p.waitForSelector('#extree');
  await p.click('[data-a=exg][data-v=progetto]'); await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => localStorage.getItem('aika-exg')), 'progetto');
  // i rami chiusi si aprono uno alla volta: committente, poi i progetti
  for (let k = 0; k < 6; k++) { const t = await p.$('#extree [data-a=extog][aria-expanded=false]'); if (!t) break; await t.click(); await p.waitForTimeout(200); }
  const tree = await p.$eval('#extree', x => x.innerText);
  assert.match(tree, /Marsh/); assert.match(tree, /Salesforce/); assert.match(tree, /Seconda voce/);
  const leaf = await p.$('#extree [data-a=exopen]'); assert.ok(leaf, 'una entry nell\'albero');
  await leaf.click(); await p.waitForSelector('#expane .rdbody');
  const h0 = await p.$eval('#expane h1', x => x.textContent);
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300);
  let h1 = await p.$eval('#expane h1', x => x.textContent);
  if (h1 === h0) { await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(300); h1 = await p.$eval('#expane h1', x => x.textContent); }
  assert.notEqual(h1, h0, 'le frecce passano a un\'altra entry');
  await p.click('[data-a=exg][data-v=data]'); await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => localStorage.getItem('aika-exg')), 'data');
  return p;
});

test('report: «PDF» chiude la finestra delle opzioni e passa alla pagina da stampare', async () => {
  const p = await fresh(); await withData(p);
  await p.goto(URL + '/#report'); await p.waitForTimeout(600);
  await p.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await fire(p, 'rpdf'); await p.waitForSelector('#ov.on input[name=t]');
  await p.click('#ov.on .row button:not([type])'); await p.waitForTimeout(500);
  assert.equal(await p.$('#ov.on'), null, 'finestra delle opzioni chiusa');
  assert.equal(await p.evaluate(() => window.__printed), 1, 'stampa avviata');
  assert.ok(await p.evaluate(() => document.body.classList.contains('printing')), 'pagina da stampare');
  return p;
});

test('preferenze del dispositivo: «Collegamenti» nel diario e vibrazione in Impostazioni si salvano', async () => {
  const p = await fresh(); await withData(p);
  await p.goto(URL + '/#diario'); await p.waitForTimeout(600);
  const pl0 = await p.evaluate(() => localStorage.getItem('aika-plumb'));
  await p.click('[data-a=plumb]'); await p.waitForTimeout(300);
  assert.notEqual(await p.evaluate(() => localStorage.getItem('aika-plumb')), pl0, 'collegamenti cambiati');
  assert.equal(await p.$eval('[data-a=plumb]', b => b.getAttribute('aria-pressed')), pl0 === '1' ? 'false' : 'true');
  await p.goto(URL + '/#impostazioni'); await p.waitForTimeout(600);
  const h = await p.$('#haptic');
  if (h) { await h.evaluate(x => x.scrollIntoView()); await h.evaluate(x => x.click()); await p.waitForTimeout(200);
    assert.equal(await p.evaluate(() => localStorage.getItem('aika-haptic')), '0', 'vibrazione spenta'); }
  return p;
});

test('avvio rapido: una entry cambiata nella copia locale senza passare da Aika si corregge col controllo in background', async () => {
  const p = await fresh(); await withData(p);
  await p.reload(); await p.waitForTimeout(1500); // cache e registro ora ci sono
  const id = idAt(13), f = Object.entries(await entryFiles(p)).find(([n]) => n.includes(id));
  await writeFiles(p, { [f[0]]: f[1].replace(/titolo: .*/, 'titolo: Cambiato di nascosto') }); // scrittura che non passa dal registro
  const j = await p.evaluate(() => JSON.parse(localStorage.getItem('aika-j:Aika') || 'null'));
  assert.ok(j && j.c && j.c !== 'pending', 'registro delle scritture attivo: ' + JSON.stringify(j));
  await p.reload(); await p.waitForTimeout(800);
  await p.goto(URL + '/#diario');
  await p.waitForFunction(() => /Cambiato di nascosto/.test(document.querySelector('#view').innerText), null, { timeout: 12000 });
  return p;
});

test('settimana sul telefono: linee orarie, intestazione e colonna delle ore arrivano fino a domenica', async () => {
  const p = await fresh({ viewport: { width: 360, height: 772 }, hasTouch: true, isMobile: true }); await withData(p);
  await p.goto(URL + '/#tracker'); await p.waitForTimeout(500);
  await p.click('[data-a=tkmodeset]:has-text("Settimana")'); await p.waitForTimeout(400);
  const m = await p.evaluate(() => {
    const sc = document.querySelector('#tkscroll'); sc.scrollLeft = sc.scrollWidth;
    const r = s => document.querySelector(s).getBoundingClientRect(), last = [...document.querySelectorAll('.tkcol')].pop().getBoundingClientRect();
    return { scorre: sc.scrollWidth > sc.clientWidth, fine: last.right, corpo: r('.tkbody').right, testa: r('.tkhead').right, sin: r('#tkscroll').left, ore: r('.tkrail').left, angolo: r('.tkcorner').left };
  });
  assert.ok(m.scorre, 'la settimana scorre di lato');
  for (const k of ['corpo', 'testa']) assert.ok(Math.abs(m[k] - m.fine) < 2, k + ' largo quanto le colonne: ' + JSON.stringify(m));
  for (const k of ['ore', 'angolo']) assert.ok(Math.abs(m[k] - m.sin) < 3, k + ' fermo a sinistra: ' + JSON.stringify(m));
  if (process.env.AIKA_FOTO) await p.screenshot({ path: process.env.AIKA_FOTO });
  return p;
});

test('orario di inizio: «Applica» funziona anche se la vista si è ridisegnata mentre si scriveva', async () => {
  const p = await fresh();
  await p.goto(URL + '/#tracker'); await p.waitForTimeout(800);
  await (await p.$('.tktop .playb')).click(); await p.waitForTimeout(1200);
  await p.click('#elapsed'); await p.waitForSelector('#rstart');
  const t = new Date(Date.now() - 5 * 60000), hhmm = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
  await p.fill('#rstart', hhmm);
  await p.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange'))); await p.waitForTimeout(200); // ridisegno rimandato (come quello di ogni minuto)
  const bb = await (await p.$('[data-a=rok]')).boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down(); await p.waitForTimeout(120); await p.mouse.up(); await p.waitForTimeout(600);
  assert.equal(await p.$('#rstart'), null, 'la finestrella si chiude');
  const all = Object.values(await entryFiles(p)).join('\n');
  assert.ok(new RegExp('T' + hhmm + ':00').test(all), 'inizio spostato a ' + hhmm + ' nel file');
  return p;
});
