// Aika — «Report Prisma»: foglio Excel del mese nello stile del WebTS (Stato Avanzamento Progetti).
// Righe raggruppate per commessa, una riga per attività, una colonna per giorno, totali per riga e per giorno.
// Il file .xlsx è scritto a mano (SpreadsheetML minimo) e compresso con fflate: nessuna libreria in più.
import { zipSync, strToU8 } from 'fflate';

const GG = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const pad = n => String(n).padStart(2, '0');
const x = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const col = n => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

export const monthLabel = (y, m) => `${MESI[m]} ${y}`;
export const roundH = (h, how) => how === 'ora' ? Math.round(h) : how === 'mezz' ? Math.round(h * 2) / 2 : Math.round(h * 100) / 100;

// righe del report: [{ commessa, attivita, hours: [ore del giorno 1, 2, …] }]; fill: { commessa, attivita, ore } o null
// Il completamento porta ogni giorno feriale (e ogni giorno con ore) al numero di ore indicato.
export function prismaTable({ year, month, rows, fill, round = 'ora' }) {
  const nd = new Date(year, month + 1, 0).getDate();
  const days = [...Array(nd)].map((_, i) => { const d = new Date(year, month, i + 1); return { n: i + 1, wd: d.getDay(), label: `${pad(i + 1)} ${GG[d.getDay()]}` }; });
  const out = rows.map(r => ({ commessa: String(r.commessa || '').trim() || 'Senza commessa', attivita: String(r.attivita || '').trim(), vals: days.map((_, i) => roundH(+(r.hours || [])[i] || 0, round)) }));
  let fr = null;
  if (fill && +fill.ore > 0) {
    fr = { commessa: String(fill.commessa || '').trim() || 'Completamento', attivita: String(fill.attivita || '').trim() || 'A completamento', vals: days.map((d, i) => {
      const t = out.reduce((s, r) => s + r.vals[i], 0), work = d.wd >= 1 && d.wd <= 5;
      return work || t > 0 ? Math.max(0, roundH(+fill.ore - t, round)) : 0;
    }) };
  }
  // gruppi per commessa, nell'ordine in cui compaiono
  const groups = [];
  for (const r of out) { let g = groups.find(g => g.commessa === r.commessa); if (!g) groups.push(g = { commessa: r.commessa, rows: [] }); g.rows.push(r); }
  if (fr) groups.push({ commessa: fr.commessa, rows: [fr], fill: true });
  return { days, groups };
}

// stili (cellXfs): 0 normale, 1 titolo, 2 intestazione, 3 intestazione weekend, 4 commessa, 5 attività,
// 6 ore, 7 ore weekend, 8 totale riga, 9 etichetta totali, 10 totali giorno, 11 totale generale, 12 sottotitolo
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;h &quot;0.##;;"/></numFmts>
<fonts count="4"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font><font><b/><sz val="13"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts>
<fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFC9D5EA"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFA9BBDB"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF2C4A8A"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFDADADA"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEDEDED"/></patternFill></fill></fills>
<borders count="2"><border/><border><left style="thin"><color rgb="FFB0B0B0"/></left><right style="thin"><color rgb="FFB0B0B0"/></right><top style="thin"><color rgb="FFB0B0B0"/></top><bottom style="thin"><color rgb="FFB0B0B0"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="13">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>
<xf numFmtId="164" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>
<xf numFmtId="164" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="164" fontId="1" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

export function prismaXlsx({ year, month, person = '', rows, fill, round = 'ora' }) {
  const { days, groups } = prismaTable({ year, month, rows, fill, round });
  const N = days.length, last = col(N + 1), wk = d => d.wd === 0 || d.wd === 6;
  const xml = [], merges = [];
  let r = 0;
  const cellS = (c, v, s) => `<c r="${col(c)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  const cellN = (c, v, s) => `<c r="${col(c)}${r}" s="${s}"${v ? `><v>${v}</v></c>` : '/>'}`;
  const cellF = (c, f, s, v) => `<c r="${col(c)}${r}" s="${s}"><f>${f}</f>${v ? `<v>${v}</v>` : ''}</c>`;
  const sum = a => Math.round(a.reduce((p, q) => p + q, 0) * 100) / 100;
  const row = (cells, ht) => xml.push(`<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${cells.join('')}</row>`);
  r = 1; row([cellS(0, 'Stato Avanzamento Progetti', 1)], 20);
  r = 2; row([cellS(0, `${monthLabel(year, month)}${person ? ' · Persona: ' + person : ''}`, 12)]);
  r = 4; const head = r;
  row([cellS(0, monthLabel(year, month), 2), ...days.map((d, i) => cellS(i + 1, d.label, wk(d) ? 3 : 2)), cellS(N + 1, 'Totale', 2)], 18);
  const dataRows = [];
  for (const g of groups) {
    r++; row([cellS(0, g.commessa, 4), ...days.map((_, i) => cellS(i + 1, '', 4)), cellS(N + 1, '', 4)], 16);
    merges.push(`A${r}:${last}${r}`);
    for (const it of g.rows) {
      r++; dataRows.push(r);
      row([cellS(0, it.attivita, 5), ...it.vals.map((v, i) => cellN(i + 1, v, wk(days[i]) ? 7 : 6)), cellF(N + 1, `SUM(B${r}:${col(N)}${r})`, 8, sum(it.vals))], it.attivita.includes('\n') ? 30 : 24);
    }
  }
  r++;
  const all = groups.flatMap(g => g.rows), dayTot = days.map((_, i) => sum(all.map(it => it.vals[i])));
  const sumCol = c => dataRows.length ? `SUM(${dataRows.map(k => `${col(c)}${k}`).join(',')})` : '0';
  row([cellS(0, 'Totali per giornata', 9), ...days.map((_, i) => cellF(i + 1, sumCol(i + 1), 10, dayTot[i])), cellF(N + 1, sumCol(N + 1), 11, sum(dayTot))], 18);
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="${head}" topLeftCell="B${head + 1}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="13"/>
<cols><col min="1" max="1" width="46" customWidth="1"/><col min="2" max="${N + 1}" width="7.5" customWidth="1"/><col min="${N + 2}" max="${N + 2}" width="9" customWidth="1"/></cols>
<sheetData>${xml.join('')}</sheetData>
${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}
<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
  const name = monthLabel(year, month).slice(0, 31);
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr/><bookViews><workbookView/></bookViews><sheets><sheet name="${x(name)}" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': STYLES,
    'xl/worksheets/sheet1.xml': sheet,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6 });
}
