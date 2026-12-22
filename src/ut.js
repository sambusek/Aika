// Aika — «Report foglio ore UT»: proposta di righe per il foglio ore dell'ufficio tecnico (un foglio per persona:
// Persona, Mese, Giorno, Progetto, Ore, Fase, Attività, Specifiche). Legge il file Excel esistente (facoltativo) per
// non riproporre le righe già scritte, prendere gli elenchi di commesse/fasi/attività e imparare le scelte passate.
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';

export const UT_FASI = ['Gara', 'Progettazione', 'Titoli edilizi', 'Cantiere', 'Snaglist', 'Formazione', 'Riunioni interne', 'Gestione interna', 'Preconstruction services'];
export const UT_ATTIVITA = ['Analisi documenti', 'Sopralluoghi e rilievi', 'Tracciamenti', 'Disegno', 'Computazione', 'Riunione', 'Corrispondenza', 'Organizzazione e coordinamento', 'Esercitazioni e ricerche individuali', 'Compilazione CILA - SCIA'];
export const UT_HEAD = ['Persona', 'Mese', 'Giorno', 'Progetto', 'Ore', 'Fase', 'Attività', 'Specifiche'];

const low = s => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
export const utKey = (m, g, p, s) => [m, g, low(p), low(s)].join('|');

// attività suggerita dal titolo della entry (l'ordine conta: una «call di coordinamento» è una riunione)
const GUESS = [
  [/riunion|\bcall\b|meeting|incontr|weekly|presentazion|kick.?off|allineament/i, 'Riunione'],
  [/sopralluog|rilievo|rilievi|visita|\btour\b/i, 'Sopralluoghi e rilievi'],
  [/\bcila\b|\bscia\b|pratica edilizia|titolo edilizio/i, 'Compilazione CILA - SCIA'],
  [/tracciament/i, 'Tracciamenti'],
  [/comput|stima|preventiv|quantit/i, 'Computazione'],
  [/disegn|tavol|\bdwg\b|revit|\bcad\b|elaborat|layout|pianta|piante|dettagl|sezion/i, 'Disegno'],
  [/\bmail\b|e-mail|corrispond|invio|\bpec\b|lettera|risposta/i, 'Corrispondenza'],
  [/formazion|corso|esercitaz|ricerca|studio/i, 'Esercitazioni e ricerche individuali'],
  [/analisi|verific|revision|lettura|istruttoria|document|\brfi\b|controllo|esame/i, 'Analisi documenti'],
  [/organizz|coordin|gestion|pianific|strument|planning/i, 'Organizzazione e coordinamento'],
];
export const guessAttivita = title => { for (const [re, a] of GUESS) if (re.test(String(title || ''))) return a; return ''; };

export function roundUT(h, how) { return how === 'mezz' ? Math.round(h * 2) / 2 : how === 'no' ? Math.round(h * 100) / 100 : Math.round(h); }

// sessions: [{ start, end, project (nome Aika), title, fase (fase del progetto, facoltativa: vince sulle altre scelte) }]; from/to: ms (to escluso)
// cfg: { round, map: { nomeProgettoAika: { ut, fase, attivita } } }; mem: ricordi per titolo { titolo: { p, f, a } }
// known: Set di utKey già presenti nel foglio
export function utRows({ sessions, from, to, cfg = {}, mem = {}, known = new Set(), commesse = [] }) {
  const groups = new Map();
  for (const s of sessions) {
    if (!s.end || s.start < from || s.start >= to) continue;
    const d = new Date(s.start), k = [d.getFullYear(), d.getMonth(), d.getDate(), low(s.project), low(s.title), low(s.fase)].join('|');
    let g = groups.get(k);
    if (!g) groups.set(k, g = { d: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), first: s.start, aika: s.project || '', title: String(s.title || '').trim(), fase: s.fase || '', ms: 0 });
    g.ms += s.end - s.start; g.first = Math.min(g.first, s.start);
  }
  const map = cfg.map || {}, cl = new Map(commesse.map(c => [low(c), c]));
  return [...groups.values()].sort((a, b) => a.first - b.first).map(g => {
    const m = map[g.aika] || map[low(g.aika)] || {}, r = mem[low(g.title)] || {}, d = new Date(g.d);
    const progetto = r.p || m.ut || cl.get(low(g.aika)) || (commesse.length ? '' : g.aika);
    const ore = roundUT(g.ms / 3600000, cfg.round || 'ora');
    const row = { mese: d.getMonth() + 1, giorno: d.getDate(), progetto, ore, fase: g.fase || r.f || m.fase || '', attivita: r.a || guessAttivita(g.title) || m.attivita || '', spec: g.title, aika: g.aika, h: g.ms / 3600000, d: g.d };
    row.gia = known.has(utKey(row.mese, row.giorno, row.progetto, row.spec));
    return row;
  });
}

// ---------- lettura di un file .xlsx (solo valori; quanto basta per il foglio ore) ----------
const unx = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const colN = ref => { let n = 0; for (const ch of ref.match(/^[A-Z]+/)[0]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
export function readXlsx(u8) {
  const z = unzipSync(u8), t = p => z[p] ? strFromU8(z[p]) : '';
  const ss = [...t('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => unx([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')));
  const rels = Object.fromEntries([...t('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map(m => [(m[0].match(/Id="([^"]+)"/) || [])[1], (m[0].match(/Target="([^"]+)"/) || [])[1]]));
  const sheets = {};
  for (const m of t('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)) {
    const name = unx((m[0].match(/name="([^"]+)"/) || [])[1] || ''), rid = (m[0].match(/r:id="([^"]+)"/) || [])[1];
    let target = rels[rid] || ''; target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    const xml = t(target), rows = [];
    for (const r of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const ri = +((r[0].match(/\br="(\d+)"/) || [])[1] || rows.length + 1) - 1, out = [];
      for (const c of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const at = c[1], ref = (at.match(/\br="([A-Z]+)\d+"/) || [])[1], ty = (at.match(/\bt="([^"]+)"/) || [])[1], body = c[2] || '';
        const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        let val = null;
        if (ty === 's') val = ss[+v] ?? ''; else if (ty === 'inlineStr') val = unx([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''));
        else if (ty === 'str' || ty === 'e') val = v != null ? unx(v) : null; else if (ty === 'b') val = v === '1'; else if (v != null) val = +v;
        if (ref) out[colN(ref)] = val;
      }
      rows[ri] = out;
    }
    sheets[name] = rows;
  }
  return sheets;
}

// dal file del foglio ore: righe già presenti della persona, elenchi e ricordi per titolo
export function utFromWorkbook(u8, persona) {
  const sh = readXlsx(u8), names = Object.keys(sh);
  const name = names.find(n => low(n) === low(persona)) || null;
  const out = { sheet: name, sheets: names, known: new Set(), last: null, mem: {}, commesse: [], fasi: [], attivita: [], rows: 0 };
  const comm = sh.COMM || sh[names.find(n => /comm/i.test(n))] || [];
  const hi = comm.findIndex(r => r && low(r[0]) === 'progetto');
  if (hi >= 0) for (const r of comm.slice(hi + 1)) { if (!r) continue; if (r[0]) out.commesse.push(String(r[0]).trim()); if (r[2]) out.fasi.push(String(r[2]).trim()); if (r[4]) out.attivita.push(String(r[4]).trim()); }
  if (!name) return out;
  const rows = sh[name], h = rows.findIndex(r => r && low(r[0]) === 'persona' && low(r[1]) === 'mese');
  const year = new Date().getFullYear();
  for (const r of rows.slice(h + 1)) {
    if (!r || !r[1] || !r[2]) continue;
    const m = +r[1], g = +r[2], p = r[3] ?? '', s = r[7] ?? '';
    out.known.add(utKey(m, g, p, s)); out.rows++;
    const t = new Date(year, m - 1, g).getTime(); if (!out.last || t > out.last) out.last = t;
    if (s) out.mem[low(s)] = { p: String(p), f: String(r[5] ?? ''), a: String(r[6] ?? '') };
  }
  return out;
}

// righe da copiare nel foglio (testo separato da tabulazioni: si incolla in Excel una cella per colonna)
export const utTsv = (rows, persona) => rows.map(r => [persona, r.mese, r.giorno, r.progetto, String(r.ore).replace('.', ','), r.fase, r.attivita, r.spec].map(v => String(v ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\r\n');

// file .xlsx con le stesse colonne del foglio
export function utXlsx(rows, persona) {
  const x = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const cell = (c, r, v) => typeof v === 'number' ? `<c r="${c}${r}"><v>${v}</v></c>` : `<c r="${c}${r}" t="inlineStr"${r === 1 ? ' s="1"' : ''}><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  const all = [UT_HEAD, ...rows.map(r => [persona, r.mese, r.giorno, r.progetto, r.ore, r.fase, r.attivita, r.spec])];
  const data = all.map((row, i) => `<row r="${i + 1}">${row.map((v, j) => cell('ABCDEFGH'[j], i + 1, v)).join('')}</row>`).join('');
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${x(persona || 'Righe')}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="3" width="9" customWidth="1"/><col min="4" max="4" width="20" customWidth="1"/><col min="5" max="5" width="7" customWidth="1"/><col min="6" max="6" width="26" customWidth="1"/><col min="7" max="7" width="32" customWidth="1"/><col min="8" max="8" width="44" customWidth="1"/></cols><sheetData>${data}</sheetData></worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6 });
}
