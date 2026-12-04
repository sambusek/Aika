// Aika — importazione delle time entries esportate da Toggl Track (CSV "Detailed").
// Ogni riga di Toggl diventa una entry con una sessione; il committente di Toggl
// diventa il committente del progetto.

// CSV con virgolette (RFC 4180), separatore automatico tra , e ;
export function parseCsv(text) {
  text = String(text || '').replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x !== ''));
}

const H = {
  client: ['client', 'cliente', 'committente'],
  project: ['project', 'progetto'],
  desc: ['description', 'descrizione'],
  sd: ['start date', 'data di inizio', 'data inizio'],
  st: ['start time', 'ora di inizio', 'ora inizio'],
  ed: ['end date', 'data di fine', 'data fine'],
  et: ['end time', 'ora di fine', 'ora fine'],
  tags: ['tags', 'tag', 'etichette'],
  billable: ['billable', 'fatturabile'],
};
// righe di Toggl: [{client, project, desc, tags, start, end}]
export function readToggl(text) {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error('File vuoto');
  const head = rows[0].map(h => h.trim().toLowerCase());
  const col = k => head.findIndex(h => H[k].includes(h));
  const idx = Object.fromEntries(Object.keys(H).map(k => [k, col(k)]));
  if (idx.sd < 0 || idx.st < 0) throw new Error('Non sembra un export di Toggl: mancano data e ora di inizio');
  const get = (r, k) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');
  const time = (d, t) => { if (!d) return null; const x = new Date(`${d}T${(t || '00:00:00').padStart(8, '0')}`).getTime(); return isNaN(x) ? null : x; };
  return rows.slice(1).map(r => {
    const start = time(get(r, 'sd'), get(r, 'st'));
    const end = time(get(r, 'ed') || get(r, 'sd'), get(r, 'et'));
    return { client: get(r, 'client'), project: get(r, 'project'), desc: get(r, 'desc'), tags: get(r, 'tags').split(/\s*,\s*/).filter(Boolean), start, end };
  }).filter(x => x.start != null);
}

// riepilogo per la finestra di importazione
export function summarize(rows) {
  const clients = new Map(); let h = 0, a = Infinity, b = -Infinity;
  for (const r of rows) {
    const d = r.end > r.start ? (r.end - r.start) / 36e5 : 0; h += d; a = Math.min(a, r.start); b = Math.max(b, r.start);
    const c = clients.get(r.client) || { client: r.client, rows: 0, hours: 0, projects: new Set() };
    c.rows++; c.hours += d; if (r.project) c.projects.add(r.project); clients.set(r.client, c);
  }
  return { rows: rows.length, hours: h, from: a, to: b, clients: [...clients.values()].sort((x, y) => y.hours - x.hours) };
}
