// Aika — Foglio ore UT: proposta di righe per il foglio Excel dell'ufficio tecnico, copia per Excel e .xlsx.
// Ciò che vive ancora in main.js arriva da initFoglioUt(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, low, fday, fromKey, dkey, pad } from '../util.js';
import { $, day, setv, proj, list, status, sett, uts } from './state.js';

let _D = {};
export function initFoglioUt(deps) {
  _D = deps;
}

/* ---------- report foglio ore UT: proposta di righe per il foglio Excel dell'ufficio tecnico ---------- */
const UT_MEM = 'aika-ut-ricordi';
const utMem = () => {
  try {
    return JSON.parse(localStorage.getItem(UT_MEM)) || {};
  } catch (e) {
    return {};
  }
};
const utCfg = () => {
  const u = sett().ut || {};
  return {
    person: u.person || '',
    client: u.client != null ? u.client : 'Il Prisma',
    round: u.round || 'ora',
    map: { ...(u.map || {}) },
    commesse: u.commesse || [],
    fasi: u.fasi || [],
    attivita: u.attivita || []
  };
};
function utSessions(client) {
  const { isPh, phaseOf } = _D;
  const cl = low(client || ''),
    out = [];
  for (const e of list('entry')) {
    if (isPh(e)) continue;
    const p = proj(e.project);
    if (cl && low(p.client || '') !== cl) continue;
    for (const [s0, f0] of e.sessions || [])
      if (f0) {
        const f = phaseOf(e, s0);
        out.push({ start: s0, end: f0, project: e.project ? p.name : '', title: e.title || '', fase: f ? f.name : '' });
      }
  }
  return out;
}
const utRk = r => r.d + '|' + low(r.aika) + '|' + low(r.spec);
function utCompute() {
  const { utRows } = _D;
  const c = uts.cfg,
    from = fromKey(uts.from),
    to = fromKey(uts.to) + 864e5;
  const rows = utRows({
    sessions: utSessions(c.client),
    from,
    to,
    cfg: c,
    mem: { ...utMem() },
    known: uts.wb ? uts.wb.known : new Set(),
    commesse: c.commesse
  });
  for (const r of rows) {
    const ed = uts.ed[utRk(r)];
    if (ed) Object.assign(r, ed);
    r.on = ed && 'on' in ed ? ed.on : !r.gia && r.ore > 0;
  }
  uts.rows = rows;
}
export function utRead() {
  const f = $('#box');
  if (!f || !uts) return;
  const fd = new FormData(f),
    g = k => String(fd.get(k) ?? '').trim();
  uts.from = g('ufrom') || uts.from;
  uts.to = g('uto') || uts.to;
  uts.cfg.person = g('uper');
  uts.cfg.client = g('ucli');
  uts.cfg.round = g('uround') || 'ora';
  (uts.rows || []).forEach((r, i) => {
    if (fd.get('ur' + i + 'p') == null) return;
    const ed = {
      on: !!fd.get('ur' + i + 'on'),
      progetto: g('ur' + i + 'p'),
      ore: +g('ur' + i + 'h').replace(',', '.') || 0,
      fase: g('ur' + i + 'f'),
      attivita: g('ur' + i + 'a'),
      spec: g('ur' + i + 's')
    };
    uts.ed[utRk(r)] = ed;
    Object.assign(r, ed);
  });
}
const UT_LAST = 'aika-ut-ultimo';
export function utOpen() {
  const { UT_ATTIVITA, UT_FASI, fhours, modal } = _D;
  if (!uts) {
    const t = Date.now(),
      d = new Date(fromKey(day));
    let last = null;
    try {
      last = localStorage.getItem(UT_LAST);
    } catch (e) {}
    setv('uts', {
      from: last && last < dkey(t) ? dkey(fromKey(last) + 864e5) : dkey(new Date(d.getFullYear(), d.getMonth(), 1).getTime()),
      to: dkey(t),
      cfg: utCfg(),
      wb: null,
      ed: {}
    });
    if (!uts.cfg.person) uts.cfg.person = 'MS';
  }
  utCompute();
  const c = uts.cfg,
    rows = uts.rows;
  const sel = (name, v, opts) => {
    const o = [...new Set([...(v ? [v] : []), ...opts])];
    return `<select name="${name}"><option value=""${v ? '' : ' selected'}>—</option>${o.map(x => `<option${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
  };
  const comm = c.commesse.length ? c.commesse : [...new Set(rows.map(r => r.progetto).filter(Boolean))],
    fasi = c.fasi.length ? c.fasi : UT_FASI,
    att = c.attivita.length ? c.attivita : UT_ATTIVITA;
  const on = rows.filter(r => r.on),
    tot = on.reduce((p, r) => p + (+r.ore || 0), 0);
  const wb = uts.wb;
  modal(
    `<h2>Foglio ore UT</h2>
   <p class="small mute" style="margin:0">${(() => {
     let l = null;
     try {
       l = localStorage.getItem(UT_LAST);
     } catch (e) {}
     return l ? `Ultime righe copiate da qui: fino al ${esc(fday(fromKey(l), { day: 'numeric', month: 'long' }))}. ` : '';
   })()}Una proposta di righe per il foglio ore dell’ufficio tecnico, una per giorno, progetto e titolo della entry. Controlla progetto, fase e attività, poi «Copia le righe» e incollale in fondo al tuo foglio in Excel (una cella per colonna). Aika ricorda le tue scelte per le prossime volte.</p>
   <div class="prtop"><label>Dal<input type="date" name="ufrom" id="ufrom" value="${esc(uts.from)}"></label><label>Al<input type="date" name="uto" id="uto" value="${esc(uts.to)}"></label><label>Persona (nome del foglio)<input name="uper" id="uper" value="${esc(c.person)}"></label><label>Committente<input name="ucli" id="ucli" value="${esc(c.client)}" placeholder="tutti"></label><label>Ore<select name="uround" id="uround"><option value="ora"${c.round === 'ora' ? ' selected' : ''}>All’ora</option><option value="mezz"${c.round === 'mezz' ? ' selected' : ''}>Alla mezz’ora</option><option value="no"${c.round === 'no' ? ' selected' : ''}>Esatte</option></select></label></div>
   <div class="utfile small"><label class="ghost sm utpick">${wb ? 'Rileggi il foglio ore' : 'Carica il foglio ore (.xlsx)'}<input type="file" id="utfile" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label>
     <span class="mute">${wb ? (wb.sheet ? `Foglio «${esc(wb.sheet)}»: ${wb.rows} righe, l’ultima del ${esc(fday(wb.last, { day: 'numeric', month: 'long' }))}. Le righe già presenti sono segnate e non spuntate.` : `Nel file non c’è un foglio «${esc(c.person)}» (ci sono: ${esc(wb.sheets.join(', '))}).`) : 'Facoltativo: serve a non riproporre righe già scritte, a prendere gli elenchi di commesse, fasi e attività e a imparare le tue scelte passate. Il file resta sul dispositivo.'}</span></div>
   ${
     rows.length
       ? `<div class="utwrap"><table class="uttab"><thead><tr><th></th><th>Giorno</th><th>Progetto</th><th>Ore</th><th>Fase</th><th>Attività</th><th>Specifiche</th></tr></thead><tbody>
   ${rows
     .map(
       (
         r,
         i
       ) => `<tr class="${r.gia ? 'gia' : ''}${r.on ? '' : ' off'}"><td><input type="checkbox" name="ur${i}on"${r.on ? ' checked' : ''} aria-label="Includi"></td><td class="utd" title="${esc(r.aika || 'senza progetto')} · ${esc(fhours(r.h))}">${pad(r.giorno)}/${pad(r.mese)}${r.gia ? '<br><span class="small mute">già nel foglio</span>' : ''}</td>
     <td>${sel('ur' + i + 'p', r.progetto, comm)}<div class="small mute utaika">${esc(r.aika || '—')}</div></td><td><input name="ur${i}h" class="uth" inputmode="decimal" value="${esc(String(r.ore))}"></td><td>${sel('ur' + i + 'f', r.fase, fasi)}</td><td>${sel('ur' + i + 'a', r.attivita, att)}</td><td><input name="ur${i}s" value="${esc(r.spec)}"></td></tr>`
     )
     .join('')}
   </tbody></table></div>`
       : '<p class="small mute">Nessuna entry in questo periodo' + (c.client ? ` per il committente «${esc(c.client)}»` : '') + '.</p>'
   }
   <p class="small" style="margin:0"><b>${on.length} righe</b> spuntate, ${String(tot).replace('.', ',')} ore.</p>
   <div class="row"><button type="button" data-a="utcopy">Copia le righe</button><button type="button" class="ghost" data-a="utxlsx">Scarica Excel</button><button type="button" class="ghost" data-a="close">Chiudi</button></div>`,
    null
  );
  $('#ov').classList.add('xwide');
}
function utChosen() {
  const { put } = _D;
  utRead();
  const rows = uts.rows.filter(r => r.on);
  if (!rows.length) {
    status('Spunta almeno una riga.');
    return null;
  }
  // ricorda: per titolo (sul dispositivo) e, per ogni progetto di Aika, l'ultima scelta di progetto e fase UT (in aika.md)
  const mem = utMem();
  for (const r of rows) if (r.spec) mem[low(r.spec)] = { p: r.progetto, f: r.fase, a: r.attivita };
  try {
    localStorage.setItem(UT_MEM, JSON.stringify(mem));
  } catch (e) {}
  const c = uts.cfg,
    map = { ...c.map };
  for (const r of rows)
    if (r.aika && r.progetto)
      map[r.aika] = { ut: r.progetto, fase: r.fase || (map[r.aika] || {}).fase || '', attivita: (map[r.aika] || {}).attivita || '' };
  const next = { person: c.person, client: c.client, round: c.round, map, commesse: c.commesse, fasi: c.fasi, attivita: c.attivita };
  if (JSON.stringify(next) !== JSON.stringify(sett().ut || {})) put({ ...sett(), ut: next });
  c.map = map;
  const mx = dkey(Math.max(...rows.map(r => r.d)));
  try {
    if (!(localStorage.getItem(UT_LAST) >= mx)) localStorage.setItem(UT_LAST, mx);
  } catch (e) {}
  return rows;
}
export async function utCopy() {
  const { utTsv } = _D;
  const rows = utChosen();
  if (!rows) return;
  const txt = utTsv(rows, uts.cfg.person);
  try {
    await navigator.clipboard.writeText(txt);
    status(`${rows.length} righe copiate: incollale in fondo al foglio «${uts.cfg.person}».`);
  } catch (e) {
    const t = document.createElement('textarea');
    t.value = txt;
    document.body.appendChild(t);
    t.select();
    try {
      document.execCommand('copy');
      status(`${rows.length} righe copiate.`);
    } catch (e2) {
      status('Non riesco a copiare: usa «Scarica Excel».');
    }
    t.remove();
  }
}
export function utDownload() {
  const { utXlsx } = _D;
  const rows = utChosen();
  if (!rows) return;
  const blob = new Blob([utXlsx(rows, uts.cfg.person)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    l = document.createElement('a');
  l.href = URL.createObjectURL(blob);
  l.download = `Foglio ore UT ${uts.cfg.person} ${uts.from} ${uts.to}.xlsx`;
  document.body.appendChild(l);
  l.click();
  setTimeout(() => {
    URL.revokeObjectURL(l.href);
    l.remove();
  }, 2000);
  status('File scaricato.');
}
export async function utLoad(file) {
  const { utFromWorkbook } = _D;
  utRead();
  try {
    const w = utFromWorkbook(new Uint8Array(await file.arrayBuffer()), uts.cfg.person);
    uts.wb = w;
    const mem = utMem();
    for (const [k, v] of Object.entries(w.mem)) if (!mem[k]) mem[k] = v;
    try {
      localStorage.setItem(UT_MEM, JSON.stringify(mem));
    } catch (e) {}
    const c = uts.cfg;
    if (w.commesse.length) {
      c.commesse = w.commesse;
      c.fasi = w.fasi;
      c.attivita = w.attivita;
    }
    if (w.last) {
      uts.from = dkey(w.last + 864e5);
      uts.to = dkey(Date.now());
    }
    uts.ed = {};
  } catch (e) {
    status('Non riesco a leggere il file: ' + (e.message || e));
  }
  utOpen();
}
