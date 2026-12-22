// Aika — tempo, lavori e appunti come file di testo.
import '@fontsource-variable/inter/index.css';
import '@fontsource-variable/inter/wght-italic.css';
import './style.css';
import { Vault, normMd, parseMd } from './vault.js';
import { openSketch, assetUrl, forgetAsset } from './sketch.js';
import { zipSync, unzipSync } from 'fflate';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { DropboxAuth, DropboxSync, dropboxApi } from './dropbox.js';
import { mergeMd } from './merge.js';
import { writeMd, fhours, parseEntry } from './format.js';
import { prismaXlsx, roundH } from './prisma.js';
import { utRows, utFromWorkbook, utTsv, utXlsx, UT_FASI, UT_ATTIVITA } from './ut.js';
import { readToggl, summarize } from './toggl.js';
import { phaseFor, sortPhases } from './phases.js';
import {
  PLWD,
  noacc,
  plDate,
  H,
  PAL,
  addDays,
  at,
  clock,
  dayIdx,
  dkey,
  esc,
  fday,
  fdur,
  fromKey,
  hm,
  idTime,
  isoWeek,
  low,
  monday,
  pad,
  uid
} from './util.js';
import { DROPBOX_APP_KEY, DROPBOX_FOLDER, DROPBOX_TEAM_KEY } from './config.js';

const $ = s => document.querySelector(s);
// entrata morbida della vista quando si cambia sezione (non a ogni ridisegno)
let vAnimT = 0;
function vAnim() {
  const b = document.body;
  b.classList.remove('vchg');
  void b.offsetWidth;
  b.classList.add('vchg');
  clearTimeout(vAnimT);
  vAnimT = setTimeout(() => b.classList.remove('vchg'), 320);
}
// vibrazione breve al tocco (solo telefoni che la supportano; si spegne in Impostazioni → Aspetto)
let hapticOn = (() => {
  try {
    return localStorage.getItem('aika-haptic') !== '0';
  } catch (e) {
    return true;
  }
})();
const buzz = p => {
  if (!hapticOn) return;
  try {
    if (matchMedia('(pointer:coarse)').matches && navigator.vibrate) navigator.vibrate(p);
  } catch (e) {}
};

const docs = {};
let vault = null,
  mode = '',
  ready = false,
  view = 'tracker',
  day = (() => {
    try {
      const v = sessionStorage.getItem('aika-day');
      if (/^\d{4}-\d\d-\d\d$/.test(v || '')) return v;
    } catch (e) {}
    return dkey(Date.now());
  })(),
  wk = monday(Date.now()),
  theme = '',
  q = '',
  rp = { per: 'week', off: 0, proj: '', from: '', to: '' };
// elenchi per tipo, ricalcolati solo quando cambiano i dati (VER): prima ogni chiamata scorreva tutte le migliaia di oggetti
const LC = new Map();
let LCV = -1;
const list = k => {
  if (LCV !== VER) {
    LC.clear();
    LCV = VER;
  }
  let r = LC.get(k);
  if (!r) {
    r = Object.values(docs).filter(o => o && o.kind === k);
    LC.set(k, r);
  }
  return r.slice();
};
const status = t => {
  $('#status').textContent = t;
};
const sett = () => {
  const s = docs.settings;
  return s && s.kind === 'settings'
    ? s
    : {
        id: 'settings',
        kind: 'settings',
        cap: 35,
        awake: 17,
        goals: {},
        rules: [],
        contexts: { completo: { hide: [] }, lavoro: { hide: ['privato'] } }
      };
};

/* ---------- riepilogo per Claude: un CSV con tutte le voci, rigenerato dopo le modifiche ---------- */
const SUMMARY = 'aika-riepilogo.csv';
function summaryCsv() {
  const st = sett(),
    hide = new Set(((st.summary || {}).hide || []).map(low)),
    c = v => {
      v = String(v ?? '');
      return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
  const rows = [
    ['entry', 'data', 'inizio', 'fine', 'ore', 'previste', 'fino', 'progetto', 'committente', 'ambito', 'tag', 'titolo', 'tipo', 'appunti']
  ];
  const es = list('entry')
    .filter(e => !isPh(e) && !hide.has(low(ambitoOf(e))))
    .sort((a, b) => a.at - b.at);
  for (const e of es) {
    const p = proj(e.project),
      base = [p.name === NOP.name ? '' : p.name, p.client || '', ambitoOf(e), (e.tags || []).join(' ')],
      tail = [
        e.title || '',
        isClose(e) ? 'chiusura' : (e.sessions || []).length ? 'tempo' : e.planned ? 'pianificata' : 'appunto',
        (e.note || '').replace(/\r/g, '')
      ];
    if ((e.sessions || []).length)
      e.sessions.forEach(([a, b], i) =>
        rows.push([
          e.id,
          dkey(a),
          hm(a),
          b ? hm(b) : '',
          b ? ((b - a) / H).toFixed(2) : '',
          i === 0 && e.planned ? e.planned : '',
          i === 0 ? e.until || '' : '',
          ...base,
          ...tail.slice(0, 2),
          i === 0 ? tail[2] : ''
        ])
      );
    else rows.push([e.id, dkey(e.at), hm(e.at), '', '', e.planned || '', e.until || '', ...base, ...tail]);
  }
  return '\ufeff' + rows.map(r => r.map(c).join(',')).join('\n') + '\n';
}
let sumT = 0,
  sumLast = '';
function scheduleSummary(now) {
  clearTimeout(sumT);
  if (!vault || !(sett().summary || {}).on) return;
  sumT = setTimeout(
    async () => {
      try {
        const txt = summaryCsv();
        if (txt === sumLast) return;
        let old = '';
        try {
          const f = await vault.readAsset(SUMMARY);
          if (f) old = await f.text();
        } catch (e) {}
        if (old !== txt) {
          await vault.writeAsset(SUMMARY, new Blob([txt], { type: 'text/csv' }));
          if (sync) scheduleSync();
        }
        sumLast = txt;
      } catch (e) {
        console.warn('riepilogo', e);
      }
    },
    now ? 200 : 15000
  );
}

/* ---------- aspetto: chiaro, scuro, pastello (per dispositivo) ---------- */
document.body &&
  document.body.classList.toggle(
    'ribbon',
    (() => {
      try {
        return (localStorage.getItem('aika-nav') || 'ribbon') === 'ribbon';
      } catch (e) {
        return true;
      }
    })()
  );
const SKINS = [
  ['auto', 'Automatico'],
  ['light', 'Chiaro'],
  ['dark', 'Scuro']
];
let skin = (() => {
  try {
    return localStorage.getItem('aika-skin') || 'auto';
  } catch (e) {
    return 'auto';
  }
})();
const TINTE = [
  ['#c3a6ee', 'lilla'],
  ['#a8d8c8', 'menta'],
  ['#f6c3a4', 'pesca'],
  ['#a9c8f0', 'cielo'],
  ['#bfd4a6', 'salvia'],
  ['#f1b3c8', 'rosa'],
  ['#f3dd96', 'sabbia'],
  ['#b8b8c8', 'grigio perla']
];
// tonalità: un colore che tinge il tema chiaro (pastello) o scuro (notte); «none» = nessuna
let tinta = (() => {
  try {
    return localStorage.getItem('aika-tinta') || 'none';
  } catch (e) {
    return 'none';
  }
})();
const tinted = () => tinta && tinta !== 'none';
function applySkin() {
  const r = document.documentElement,
    dark = skin === 'dark' || (skin === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  if (tinted()) {
    r.style.setProperty('--tint', tinta);
    r.dataset.theme = dark ? 'notte' : 'pastello';
  } else if (skin === 'auto') delete r.dataset.theme;
  else r.dataset.theme = skin;
  barColor();
}
function setTinta(c, save) {
  tinta = c || 'none';
  if (save) {
    try {
      localStorage.setItem('aika-tinta', tinta);
    } catch (e) {}
  }
  applySkin();
}
try {
  localStorage.removeItem('aika-stile');
  delete document.documentElement.dataset.stile;
} catch (e) {}
try {
  localStorage.removeItem('aika-vetro');
  delete document.documentElement.dataset.glass;
} catch (e) {}
function setSkin(v) {
  skin = ['auto', 'light', 'dark'].includes(v) ? v : 'auto';
  try {
    localStorage.setItem('aika-skin', skin);
  } catch (e) {}
  applySkin();
}
try {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (skin === 'auto') applySkin();
  });
} catch (e) {}
// colore della barra del browser / della finestra dell'app installata: lo stesso fondo della pagina, anche alla prima apertura
function barColor() {
  const m = document.querySelector('meta[name=theme-color]');
  if (!m || !document.body) return;
  const c = getComputedStyle(document.body).backgroundColor;
  if (!c || /rgba\(0, 0, 0, 0\)|transparent/.test(c)) return;
  // il fondo può essere un color-mix (color(srgb …)), che la barra del browser non capisce: lo converto in #rrggbb
  try {
    const k = document.createElement('canvas');
    k.width = k.height = 1;
    const x = k.getContext('2d');
    x.fillStyle = c;
    x.fillRect(0, 0, 1, 1);
    const d = x.getImageData(0, 0, 1, 1).data;
    m.content = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    m.content = c;
  }
}
if (document.readyState === 'loading') addEventListener('DOMContentLoaded', barColor);
else barColor();
addEventListener('load', barColor);
try {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTimeout(barColor, 0));
} catch (e) {}

/* ---------- ambiti, regole e contesti ---------- */
let ctx = (() => {
  try {
    return localStorage.getItem('aika-contesto') || 'completo';
  } catch (e) {
    return 'completo';
  }
})();
const ctxs = () => {
  const c = sett().contexts || {};
  return Object.keys(c).length ? c : { completo: { hide: [] } };
};
const hidden = () => new Set(((ctxs()[ctx] || {}).hide || []).map(low));
// ambito di una entry: scritto a mano > prima regola che vale > ambito del progetto > lavoro
/* ---------- campi personalizzati ---------- */
const defs = () => {
  const d = sett().defs || {};
  return { project: d.project || [], entry: d.entry || [] };
};
const fstr = v => (v === true ? 'sì' : v === false ? 'no' : Array.isArray(v) ? v.join(', ') : String(v ?? ''));
// valore di un campo per una entry: 'fase' (della entry) o 'progetto.committente', 'progetto.città' (del suo progetto)
function fval(e, k) {
  if (k === 'fase' && (e.fields || {}).fase == null) {
    const f = phaseOf(e);
    return f ? f.name : undefined;
  }
  if (k.startsWith('progetto.')) {
    const p = docs[e.project];
    if (!p || p.kind !== 'project') return undefined;
    const n = k.slice(9);
    return n === 'committente' ? p.client || undefined : (p.fields || {})[n];
  }
  return (e.fields || {})[k];
}
// fasi del progetto: una entry cade nella fase del suo giorno (o in quella scelta a mano, campo `fase`)
const phasesOf = p => (p && p.kind === 'project' && p.phases) || [];
const eDay = (e, t) => dkey(t ?? ((e.sessions || [])[0] || [])[0] ?? e.at);
const phaseOf = (e, t) => {
  const p = docs[e.project],
    ps = phasesOf(p);
  return ps.length ? phaseFor(ps, eDay(e, t), (e.fields || {}).fase) : null;
};
const phChip = e => {
  const f = e.project && phaseOf(e);
  return f ? `<span class="phc" title="Fase del progetto">${esc(f.name)}</span>` : '';
};
const fmatch = (v, want) => {
  if (v == null || v === '') return false;
  return (Array.isArray(v) ? v : [v]).some(x => low(fstr(x)) === low(want));
};
const fieldKeys = () => [
  ...defs().entry.map(d => ({ k: d.name, l: d.name })),
  { k: 'progetto.committente', l: 'committente (progetto)' },
  ...defs().project.map(d => ({ k: 'progetto.' + d.name, l: d.name + ' (progetto)' }))
];
const fieldValues = k => {
  const s = new Map();
  list('entry').forEach(e => {
    const v = fval(e, k);
    if (v != null && v !== '') (Array.isArray(v) ? v : [v]).forEach(x => s.set(low(fstr(x)), fstr(x)));
  });
  return [...s.values()].sort();
};
function fieldInput(name, d, v) {
  const n = esc(name);
  if (d.type === 'scelta')
    return `<select name="${n}"><option value="">—</option>${d.options.map(o => `<option${low(o) === low(fstr(v)) ? ' selected' : ''}>${esc(o)}</option>`).join('')}${v != null && v !== '' && !d.options.some(o => low(o) === low(fstr(v))) ? `<option selected>${esc(fstr(v))}</option>` : ''}</select>`;
  if (d.type === 'sì/no')
    return `<select name="${n}"><option value="">—</option><option value="true"${v === true ? ' selected' : ''}>sì</option><option value="false"${v === false ? ' selected' : ''}>no</option></select>`;
  return `<input name="${n}" type="${d.type === 'numero' ? 'number' : d.type === 'data' ? 'date' : 'text'}"${d.type === 'numero' ? ' step="any"' : ''} value="${esc(v ?? '')}">`;
}
const readField = (d, raw) => {
  if (raw == null || raw === '') return undefined;
  if (d.type === 'numero') {
    const x = parseFloat(String(raw).replace(',', '.'));
    return isNaN(x) ? undefined : x;
  }
  if (d.type === 'sì/no') return raw === 'true';
  return String(raw);
};
const fieldsForm = (ds, vals, pre) =>
  ds.length
    ? `<div class="grid2">${ds.map((d, i) => `<label>${esc(d.name)}${fieldInput(pre + i, d, (vals || {})[d.name])}</label>`).join('')}</div>`
    : '';
function readFields(ds, f, pre, cur) {
  const out = { ...(cur || {}) };
  ds.forEach((d, i) => {
    const v = readField(d, f[pre + i]);
    if (v === undefined) delete out[d.name];
    else out[d.name] = v;
  });
  return out;
}

function ambitoInfo(e) {
  if (e.ambito) return { a: e.ambito, why: 'scritto nella entry' };
  const p = docs[e.project];
  for (const r of sett().rules || []) {
    if (r.project && p && low(p.name) === low(r.project)) return { a: r.ambito, why: 'regola: progetto ' + r.project };
    if (r.tag && (e.tags || []).some(t => low(t) === low(r.tag))) return { a: r.ambito, why: 'regola: tag #' + r.tag };
    if (r.field && fmatch(fval(e, r.field), r.value)) return { a: r.ambito, why: 'regola: ' + r.field + ' = ' + r.value };
  }
  if (p && p.kind === 'project' && p.ambito && p.ambito !== 'lavoro') return { a: p.ambito, why: 'ambito del progetto' };
  return { a: 'lavoro', why: 'predefinito' };
}
const ambitoOf = e => ambitoInfo(e).a;
// namespace: un contesto «monta» solo certi vault, committenti e progetti; liste vuote = tutto
const nsOf = () => {
  const c = ctxs()[ctx] || {},
    L = x => (x || []).map(low);
  return { v: L(c.vaults), c: L(c.clients), p: L(c.projects) };
};
const vaultName = v => (v ? (teams.find(t => t.id === v) || {}).name || v : 'personale');
const nsProj = (p, vid) => {
  const n = nsOf();
  if (n.v.length && !n.v.includes(low(vaultName(vid)))) return false;
  if (n.c.length && !(p && p.client && n.c.includes(low(p.client)))) return false;
  if (n.p.length && !(p && p.name && n.p.includes(low(p.name)))) return false;
  return true;
};
const visible = e => !hidden().has(low(ambitoOf(e))) && mineOrAll(e) && nsProj(e.project ? proj(e.project) : null, e.vault);
const projVisible = p =>
  nsProj(p, p.vault) &&
  !hidden().has(low(p.ambito || 'lavoro')) &&
  !(sett().rules || []).some(r => r.project && low(r.project) === low(p.name) && hidden().has(low(r.ambito)));
const knownAmbiti = () => {
  const s = new Set(['lavoro', 'privato']);
  list('project').forEach(p => p.ambito && s.add(p.ambito));
  (sett().rules || []).forEach(r => s.add(r.ambito));
  Object.values(ctxs()).forEach(c => (c.hide || []).forEach(a => s.add(a)));
  list('entry').forEach(e => e.ambito && s.add(e.ambito));
  return [...s];
};
const sphereOfAmbito = a => (low(a) === 'lavoro' ? 'lavoro' : 'personale');

/* ---------- entry e loro letture: appunti, sessioni di tempo, pianificazioni ---------- */
const projects = () =>
  list('project')
    .filter(projVisible)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
const NOP = { id: '', name: 'Senza progetto', color: '#8a8a84' };
const proj = id => (docs[id] && docs[id].kind === 'project' ? docs[id] : NOP);
// una per entry, con start = momento della entry
let VER = 0;
const memo = f => {
  let v = -1,
    c = '',
    val;
  return () => {
    if (v !== VER || c !== ctx) {
      val = f();
      v = VER;
      c = ctx;
    }
    return val;
  };
};
const notes = memo(() =>
  list('entry')
    .filter(e => visible(e) && !isPh(e))
    .map(e => ({ ...e, start: e.at }))
    .sort((a, b) => a.start - b.start)
);
// una per sessione di tempo
// segnaposto (tipo: segnaposto): blocchi non lavorativi senza progetto che servono solo a vedere i buchi nel calendario;
// non contano in totali, report, diario e riepiloghi: li mostra solo il tracker
const isPh = e => e.tipo === 'segnaposto';
const phs = memo(() => {
  const out = [];
  for (const e of list('entry'))
    if (isPh(e) && visible(e))
      (e.sessions || []).forEach(
        ([s, f], i) => f && out.push({ id: e.id, i, e, project: '', title: e.title, note: e.note, tags: e.tags, start: s, end: f, ph: 1 })
      );
  return out;
});
const segs = memo(() => {
  const out = [];
  for (const e of list('entry'))
    if (visible(e) && !isPh(e)) {
      const a = ambitoOf(e);
      (e.sessions || []).forEach(([s, f], i) =>
        out.push({ id: e.id, i, e, project: e.project, title: e.title, note: e.note, tags: e.tags, start: s, end: f, amb: a })
      );
    }
  return out.sort((x, y) => x.start - y.start);
});
// entries() = sessioni di tempo (nome storico usato dalle viste)
const entries = segs;
// una pianificazione su più giorni (fino:) si divide in parti uguali tra i giorni feriali dell'intervallo
const planDays = e => {
  const a = fromKey(dkey(e.at)),
    b = e.until ? fromKey(e.until) : a,
    ds = [];
  for (let t = a; t <= b && ds.length < 400; t = addDays(t, 1)) ds.push(t);
  const wd = ds.filter(t => {
    const g = new Date(t).getDay();
    return g > 0 && g < 6;
  });
  return wd.length ? wd : ds;
};
const plans = memo(() =>
  list('entry')
    .filter(e => e.planned > 0 && visible(e))
    .flatMap(e => {
      const ds = planDays(e),
        h = e.planned / ds.length;
      return ds.map((t, i) => ({
        id: e.id,
        e,
        date: dkey(t),
        project: e.project,
        hours: h,
        title: e.title,
        at: dkey(t) === dkey(e.at) ? e.at : at(t, hm(e.at))
      }));
    })
);
const dur = x => (x.end || Date.now()) - x.start;
const edur = e => (e.sessions || []).reduce((s, [a, b]) => s + ((b || Date.now()) - a), 0);
// tempo in corso: ricalcolato solo quando cambiano i dati (lo chiede anche il ticchettio di ogni secondo)
const running = memo(
  () =>
    segs().find(x => !x.end) ||
    (() => {
      for (const e of list('entry')) {
        if (isPh(e)) continue;
        const s = (e.sessions || []).find(x => !x[1]);
        if (s) return { id: e.id, e, project: e.project, title: e.title, start: s[0], end: null, amb: ambitoOf(e) };
      }
      return null;
    })()
);
const sph = x => sphereOfAmbito(x.amb || ambitoOf(x.e || x));
const projSphere = id => sphereOfAmbito(docs[id] ? ambitoOf({ project: id, tags: [] }) : 'lavoro');
const spanTxt = (e, k) => {
  const ss = (e.sessions || []).filter(([a, b]) => !k || dkey(a) === k || (b && dkey(b) === k));
  return ss.length ? ss.map(([a, b]) => hm(a) + '–' + (b ? hm(b) : '…')).join(', ') : hm(e.at || e.start);
};
const isClose = e => e.tipo === 'chiusura';
const closeOf = k => list('entry').find(e => isClose(e) && dkey(e.at) === k);

/* ---------- archivio: i file del vault ---------- */
/* ---------- vault di team (Dropbox con accesso completo) ----------
   Il vault personale resta `vault` (con `docs`). Ogni vault di team ha una sua copia locale, un suo Vault e un suo
   DropboxSync; i suoi progetti ed entry vengono copiati in `docs` con `vault: <id del team>` così le viste li vedono
   insieme a quelli personali. put()/del() li rimandano al vault giusto, rispettando i ruoli:
   amministratore (tutto), membro (solo le proprie entry), lettore (niente). */
const teams = [];
let me = null;
const teamOf = id => (id ? teams.find(t => t.id === id) || null : null);
const dbxFull = () => {
  try {
    return localStorage.getItem('aika-dbx-full') === '1';
  } catch (e) {
    return false;
  }
};
const teamKey = () => {
  try {
    return localStorage.getItem('aika-dropbox-team-key') || DROPBOX_TEAM_KEY;
  } catch (e) {
    return DROPBOX_TEAM_KEY;
  }
};
const dbxBase = () => {
  try {
    return localStorage.getItem('aika-dbx-base') || '';
  } catch (e) {
    return '';
  }
};
const savedTeams = () => {
  try {
    return JSON.parse(localStorage.getItem('aika-teams') || '[]');
  } catch (e) {
    return [];
  }
};
const storeTeams = () => {
  try {
    localStorage.setItem('aika-teams', JSON.stringify(teams.map(t => ({ id: t.id, path: t.path, name: t.name }))));
  } catch (e) {}
};
const teamIdOf = path => {
  let h = 0;
  for (const c of low(path)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return 't' + h.toString(36);
};
const ROLE_L = { amministratore: 'amministratore', membro: 'membro', lettore: 'lettore', ospite: 'non ancora membro' };
const mySigla = o => {
  const t = teamOf(o && o.vault);
  return t && t.me ? t.me.sigla : '';
};
// chi può modificare cosa
function canEdit(o) {
  if (!o || !o.vault) return true;
  const t = teamOf(o.vault);
  if (!t) return false;
  if (t.role === 'amministratore') return true;
  if (t.role !== 'membro' || o.kind !== 'entry') return false;
  return !o.author || o.author === (t.me && t.me.sigla);
}
const canAdmin = t => !!t && t.role === 'amministratore';
// in quale vault va un oggetto: progetti e impostazioni dal loro vault, entry dal vault del progetto
function homeOf(o) {
  if (o.kind === 'entry') {
    const p = o.project && docs[o.project];
    return p && p.kind === 'project' ? p.vault || null : null;
  }
  return o.vault || null;
}
// copia gli oggetti di un team in docs (marcati con vault)
function mergeTeam(t) {
  VER++;
  for (const [k, o] of Object.entries(docs)) if (o && o.vault === t.id) delete docs[k];
  for (const o of Object.values(t.docs)) if (o && (o.kind === 'project' || o.kind === 'entry')) docs[o.id] = { ...o, vault: t.id };
  t.settings = t.docs.settings || {};
  t.name = t.settings.team || t.name || t.path.split('/').pop();
  const ms = t.settings.members || [];
  t.me = me ? ms.find(m => m.email && m.email === me.email) || null : null;
  t.role = t.me ? t.me.role : 'ospite';
  t.v.suffix = (t.me && t.me.sigla) || '';
  VER++;
}
// sposta gli schizzi citati negli appunti quando una entry cambia vault
async function moveAssets(note, from, to) {
  if (!from || !to || from === to) return;
  for (const m of String(note || '').matchAll(/!\[\[([^\]]+)\]\]/g)) {
    const n = m[1];
    try {
      if (to.assetPath && to.assetPath(n)) continue;
      const f = await from.readAsset(n);
      if (f) await to.writeAsset(n, f);
    } catch (e) {}
  }
}
const vaultOf = home => (home ? (teamOf(home) || {}).v || null : vault);
function deny(o) {
  const t = teamOf(o && o.vault);
  status(
    t
      ? `Nel team «${t.name}» sei ${ROLE_L[t.role]}: ${t.role === 'membro' ? 'puoi modificare solo le tue entry' : t.role === 'ospite' ? 'chiedi a un amministratore di aggiungerti ai membri' : 'puoi solo leggere'}.`
      : 'Non hai i permessi per questa modifica.'
  );
  VER++;
  render();
  return null;
}
/* ---------- rete di sicurezza per gli appunti: versioni recenti e bozze tenute su questo dispositivo ---------- */
// per ogni entry le ultime 8 versioni degli appunti (salvate o scritte nell'editor), in localStorage; mai sincronizzate
const NB_KEY = 'aika-appunti-recenti',
  NB_P = 'aika-ap:';
// una chiave per entry: scrivere una bozza mentre si scrive non deve rileggere e riscrivere le copie di tutte le entry
const nbGet = id => {
  try {
    return JSON.parse(localStorage.getItem(NB_P + id)) || [];
  } catch (e) {
    return [];
  }
};
const nbSet = (id, l) => {
  try {
    if (l && l.length) localStorage.setItem(NB_P + id, JSON.stringify(l));
    else localStorage.removeItem(NB_P + id);
  } catch (e) {}
};
function nbAll() {
  const all = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(NB_P)) {
        const l = nbGet(k.slice(NB_P.length));
        if (l.length) all[k.slice(NB_P.length)] = l;
      }
    }
  } catch (e) {}
  return all;
}
(function nbMigrate() {
  try {
    const old = JSON.parse(localStorage.getItem(NB_KEY));
    if (old) {
      for (const [id, l] of Object.entries(old)) if (!localStorage.getItem(NB_P + id)) nbSet(id, l);
      localStorage.removeItem(NB_KEY);
    }
    const all = nbAll(),
      ids = Object.keys(all);
    if (ids.length > 300)
      ids
        .sort((a, b) => all[a][all[a].length - 1].t - all[b][all[b].length - 1].t)
        .slice(0, ids.length - 300)
        .forEach(k => nbSet(k, null));
  } catch (e) {}
})();
function nbKeep(id, note, draft, nw) {
  note = String(note || '');
  if (!id || !note.trim()) return;
  const l = nbGet(id);
  if (l.length && l[l.length - 1].n === note) return;
  if (draft && l.length && l[l.length - 1].d && Date.now() - l[l.length - 1].t < 10 * 60000) l.pop(); // una bozza in corso si aggiorna, non si accumula
  l.push({ t: Date.now(), n: note, ...(draft ? { d: 1 } : {}), ...(nw ? { nw: 1 } : {}) });
  nbSet(id, l.slice(-8));
}
const nbList = id => nbGet(id).slice().reverse();
let nbTimer = 0,
  edState = null,
  edTimer = 0;
// indicatore nell'editor: «Salvo…» mentre scrivi, poi «Salvato alle …», «… e su Dropbox» quando è caricato
const edSaved = {}; // id → ora dell'ultima scrittura nel file
function syncFor(id) {
  const o = docs[id];
  const t = o && teamOf(homeOf(o));
  return t ? t.sync : sync;
}
function vaultFor(id) {
  const o = docs[id];
  const t = o && teamOf(homeOf(o));
  return t ? t.v : vault;
}
function edSavedTxt(id) {
  const o = docs[id];
  if (!o) return '';
  const v = vaultFor(id),
    sy = syncFor(id),
    p = v && v.pathOf ? v.pathOf(id) : '';
  const pend = v && v.dirty && v.dirty.has('e:' + id),
    up = sy && p && sy.marked && sy.marked.has(p.toLowerCase());
  if (pend) return '<span class="edsv busy">Salvo…</span>';
  const t = edSaved[id];
  const when = t ? ' alle ' + hm(t) : '';
  if (up)
    return `<span class="edsv">✓ Salvato${when} · <span class="mute">${navigator.onLine === false ? 'Dropbox quando torna la rete' : 'caricamento su Dropbox…'}</span></span>`;
  return `<span class="edsv ok">✓ Salvato${when}${sy ? ' e su Dropbox' : ''}</span>`;
}
function edSavedPaint() {
  const el = $('#edsaved');
  if (!el || !edState) return;
  if (edState.isNew) {
    el.innerHTML = '<span class="edsv">Bozza tenuta su questo dispositivo · si salva con «Indietro»</span>';
    return;
  }
  const t = $('#nt'),
    cur = docs[edState.id];
  if (t && cur && t.value !== (cur.note || '')) {
    el.innerHTML = '<span class="edsv busy">Salvo…</span>';
    return;
  }
  el.innerHTML = edSavedTxt(edState.id);
}
// gli appunti dell'editor si salvano da soli mentre scrivi (dopo una breve pausa, e subito se l'app va in background):
// sul telefono il browser può chiudere la pagina in background, e quello che non era salvato andrebbe perso
function edAuto() {
  clearTimeout(edTimer);
  if (!edState || edState.isNew) return;
  const t = $('#nt'),
    cur = docs[edState.id];
  if (!t || !cur || t.dataset.id !== edState.id || !canEdit(cur)) return;
  if (t.value !== (cur.note || '')) {
    edState.auto = true;
    putQuiet = true;
    try {
      put({ ...cur, note: t.value });
    } finally {
      putQuiet = false;
    }
  }
}
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id !== 'nt') return;
  const id = t.dataset.id;
  if (!id) return;
  edSavedPaint();
  clearTimeout(nbTimer);
  nbTimer = setTimeout(() => nbKeep(id, t.value, true, (edState && edState.id === id && edState.isNew) || /^chiusura-/.test(id)), 400);
  if (edState && edState.id === id && !edState.isNew) {
    clearTimeout(edTimer);
    edTimer = setTimeout(edAuto, 1000);
  }
});
addEventListener('pagehide', () => {
  edAuto();
  const t = $('#nt');
  if (t && t.dataset.id) nbKeep(t.dataset.id, t.value, true);
});
// versioni della entry su Dropbox (le tiene Dropbox, di solito 30 giorni): si recuperano da qualsiasi dispositivo
async function dbHist(id) {
  const box = $('#nbbox');
  if (!box) return;
  if (box.dataset.k === 'db' && box.innerHTML) {
    box.innerHTML = '';
    box.dataset.k = '';
    return;
  }
  const sy = syncFor(id),
    v = vaultFor(id);
  if (!sy || !v) return;
  box.dataset.k = 'db';
  box.innerHTML = '<div class="small mute">Chiedo a Dropbox le versioni di questa entry…</div>';
  let l;
  try {
    l = await sy.history(v.pathOf(id));
  } catch (e) {
    box.innerHTML = `<div class="small">Non riesco a leggere le versioni su Dropbox: ${esc(e.message || String(e))}</div>`;
    return;
  }
  if (!l.length) {
    box.innerHTML = '<div class="small mute">Dropbox non ha versioni di questa entry (forse non è ancora stata caricata).</div>';
    return;
  }
  box.innerHTML = `<div class="small mute">Versioni salvate su Dropbox, dalla più recente. «Vedi» mostra gli appunti di quella versione; «Ripristina» li rimette nell’editor.</div>${l
    .slice(0, 30)
    .map(
      (r, i) =>
        `<div class="nbv" data-rev="${esc(r.rev)}"><div class="small"><b>${r.t ? esc(fday(r.t, { weekday: 'short', day: 'numeric', month: 'short' })) + ' ' + hm(r.t) : 'Versione ' + (i + 1)}</b>${i === 0 ? ' · la più recente' : ''} <button type="button" class="sm ghost" data-a="dbrev" data-id="${esc(id)}" data-rev="${esc(r.rev)}">Vedi</button></div></div>`
    )
    .join('')}`;
}
async function dbRev(id, rev, row) {
  const sy = syncFor(id);
  if (!sy || !row) return;
  const old = row.querySelector('.dbv');
  if (old) {
    old.remove();
    return;
  }
  let txt;
  try {
    txt = await sy.historyText(rev);
  } catch (e) {
    status('Non riesco a scaricare quella versione: ' + (e.message || e));
    return;
  }
  const md = parseMd(txt),
    note = String(md.body || '')
      .replace(/^\n+/, '')
      .replace(/\s+$/, ''),
    now = (($('#nt') || {}).value || '').replace(/\s+$/, '');
  // anche titolo, progetto e orari di quella versione: si possono rimettere senza toccare gli appunti di adesso
  let en = null;
  try {
    en = parseEntry(id, md.fm || {}, md.body || '', n => vaultFor(id).projectId(n)).entry;
  } catch (e) {}
  const cur = docs[id],
    props = en
      ? [
          en.title || 'Senza titolo',
          en.project ? proj(en.project).name : 'Senza progetto',
          (en.sessions || []).length ? spanTxt(en) + ' · ' + fdur(edur(en)) : 'senza orario'
        ].join(' · ')
      : '';
  const same =
    en &&
    cur &&
    JSON.stringify([en.title || '', en.project || '', en.sessions || [], en.tags || []]) ===
      JSON.stringify([cur.title || '', cur.project || '', cur.sessions || [], cur.tags || []]);
  row.insertAdjacentHTML(
    'beforeend',
    `<div class="dbv">${props ? `<div class="small"><b>${esc(props)}</b></div>` : ''}<pre>${note ? esc(note) : '<span class="mute">(nessun appunto in questa versione)</span>'}</pre><div class="row" style="gap:6px">${note && note !== now ? `<button type="button" class="sm" data-a="dbrest">Ripristina gli appunti</button>` : note ? '<span class="small mute">Appunti uguali a quelli di adesso.</span>' : ''}${en && !same ? `<button type="button" class="sm" data-a="dbprops" data-id="${esc(id)}">Ripristina titolo, progetto e orari</button>` : ''}</div></div>`
  );
  row.dataset.note = note;
  row._en = en;
}
function nbOpen(id) {
  const cur = $('#nt'),
    now = cur ? cur.value : '',
    l = nbList(id).filter(v => v.n !== now);
  const box = $('#nbbox');
  if (!box) return;
  if (box.innerHTML && box.dataset.k !== 'db') {
    box.innerHTML = '';
    return;
  }
  box.dataset.k = 'nb';
  box.innerHTML = l.length
    ? `<div class="small mute">Versioni degli appunti tenute su questo dispositivo (le più recenti prima). «Ripristina» rimette il testo nell’editor: poi salvi come sempre.</div>${l.map((v, i) => `<div class="nbv"><div class="small"><b>${esc(fday(v.t, { day: 'numeric', month: 'short' }))} ${hm(v.t)}</b>${v.d ? ' · bozza' : ''}</div><pre>${esc(v.n.length > 600 ? v.n.slice(0, 600) + '…' : v.n)}</pre><button type="button" class="sm" data-a="nbrest" data-id="${esc(id)}" data-i="${i}">Ripristina</button></div>`).join('')}`
    : '<div class="small mute">Nessuna versione diversa da quella attuale su questo dispositivo.</div>';
}
// appunti rimasti solo sul dispositivo: bozze di entry nuove mai salvate (pagina chiusa o ricaricata mentre scrivevi)
const NB_SEEN = 'aika-appunti-visti';
function nbOrphans() {
  const all = nbAll(),
    seen = (() => {
      try {
        return JSON.parse(localStorage.getItem(NB_SEEN)) || {};
      } catch (e) {
        return {};
      }
    })(),
    lim = Date.now() - 14 * 864e5;
  return Object.entries(all)
    .filter(([id, l]) => {
      const v = l[l.length - 1];
      return v && v.d && v.nw && v.t > lim && v.n.trim() && !docs[id] && seen[id] !== v.t;
    })
    .map(([id, l]) => ({ id, v: l[l.length - 1] }));
}
function nbForget(id) {
  nbSet(id, null);
}
function nbDismiss(id) {
  try {
    const s = JSON.parse(localStorage.getItem(NB_SEEN)) || {},
      l = nbGet(id);
    if (l && l.length) s[id] = l[l.length - 1].t;
    localStorage.setItem(NB_SEEN, JSON.stringify(s));
  } catch (e) {}
}
function nbRecover(id) {
  const v = nbGet(id).slice(-1)[0];
  if (!v) return;
  if (/^chiusura-/.test(id)) {
    closeDay(id.slice(9), v.n);
    return;
  }
  if (docs[id]) {
    editEntry(docs[id]);
    return;
  }
  const t = idTime(id),
    nid = newId(Date.now());
  nbSet(nid, nbGet(id));
  nbDismiss(id);
  editEntry(null, false, { id: nid, at: t, note: v.n });
}
function nbCheck() {
  if (!ready || $('#ov').classList.contains('on')) return;
  // aspetta che Dropbox sia allineato: una entry non ancora scaricata non è una bozza persa
  if (aligning || (sync && (sync.status === 'sync' || !lastSyncOk))) {
    clearTimeout(nbCheck.t);
    nbCheck.t = setTimeout(nbCheck, 4000);
    return;
  }
  const o = nbOrphans();
  if (!o.length) return;
  modal(
    `<h2>Appunti non salvati</h2><p class="small mute" style="margin:0">Su questo dispositivo ci sono appunti che stavi scrivendo in una entry nuova, ma la entry non è stata salvata (per esempio perché la pagina si è chiusa).</p>
   ${o.map(({ id, v }) => `<div class="nbv"><div class="small"><b>${esc(fday(v.t, { weekday: 'short', day: 'numeric', month: 'short' }))} ${hm(v.t)}</b></div><pre>${esc(v.n.length > 400 ? v.n.slice(0, 400) + '…' : v.n)}</pre><div class="row"><button type="button" class="sm" data-a="nbrec" data-id="${esc(id)}">Recupera</button><button type="button" class="sm ghost" data-a="nbdis" data-id="${esc(id)}">Non mi serve</button></div></div>`).join('')}
   <div class="row"><button type="button" class="ghost" data-a="close">Più tardi</button></div>`,
    null
  );
}
function nbSection() {
  const all = nbAll(),
    n = Object.keys(all).length;
  if (!n) return '';
  return `<h2>Appunti su questo dispositivo</h2><p class="small" style="max-width:68ch">Aika tiene qui una copia delle ultime versioni degli appunti di ${n} ${n === 1 ? 'entry' : 'entry'} (anche bozze mai salvate), per recuperarli se qualcosa va storto. Restano solo su questo dispositivo.</p><div class="row"><button type="button" class="ghost" data-a="nblist">Vedi gli appunti tenuti</button></div>`;
}
function nbListView() {
  const all = nbAll(),
    ids = Object.keys(all)
      .sort((a, b) => all[b][all[b].length - 1].t - all[a][all[a].length - 1].t)
      .slice(0, 60);
  modal(
    `<h2>Appunti tenuti su questo dispositivo</h2><p class="small mute" style="margin:0">Le entry con versioni degli appunti salvate qui, dalla più recente. «Apri» mostra l’entry: in fondo all’editor trovi «Versioni precedenti degli appunti».</p>
   ${ids
     .map(id => {
       const l = all[id],
         v = l[l.length - 1],
         e = docs[id];
       return `<div class="cfrow"><span class="small"><b>${esc(e ? e.title || 'Senza titolo' : 'Entry non salvata')}</b> · ${esc(fday(v.t, { day: 'numeric', month: 'short' }))} ${hm(v.t)} · ${l.length} ${l.length === 1 ? 'versione' : 'versioni'}</span><button type="button" class="sm" data-a="${e ? 'nbedit' : 'nbrec'}" data-id="${esc(id)}">${e ? 'Apri' : 'Recupera'}</button></div>`;
     })
     .join('')}
   <div class="row"><button type="button" class="ghost" data-a="close">Chiudi</button></div>`,
    null
  );
}
let putQuiet = false,
  needRender = false;
function put(o) {
  if (o && o.kind === 'entry') {
    const pv = docs[o.id];
    if (pv && pv.note && pv.note !== o.note) nbKeep(o.id, pv.note);
    nbKeep(o.id, o.note);
  }
  const prev = docs[o.id],
    home = homeOf(o),
    t = teamOf(home);
  if (prev && !canEdit(prev)) return deny(prev);
  if (home && !t) return deny(o);
  let c = { ...o };
  delete c.vault;
  if (t && c.kind === 'entry' && !prev) c.author = (t.me && t.me.sigla) || '';
  if (t && c.kind === 'entry' && prev && !c.author) c.author = prev.author || (t.me && t.me.sigla) || '';
  if (!t && c.kind === 'entry') delete c.author;
  if (t && !canEdit({ ...c, vault: t.id })) return deny({ ...c, vault: t.id });
  // una entry nasce in un vault di team o cambia vault: nuovo file (con la sigla nel nome) e via dal vault di prima
  if (c.kind === 'entry' && ((prev && (prev.vault || null) !== home) || (!prev && t && !/-[a-z]/i.test(c.id.slice(13))))) {
    if (prev) rawDel(prev);
    const tv = vaultOf(home);
    c.id = tv ? tv.newEntryId(c.at) : c.id;
    moveAssets(c.note, vaultOf((prev && prev.vault) || null), tv);
  }
  if (t) {
    t.docs[c.id] = c;
    t.v.save(c);
    docs[c.id] = { ...c, vault: t.id };
  } else {
    docs[c.id] = c;
    if (vault) vault.save(c);
  }
  VER++;
  if (putQuiet) needRender = true;
  else render();
  return docs[c.id];
}
function rawDel(o) {
  const t = teamOf(o.vault);
  delete docs[o.id];
  if (t) {
    delete t.docs[o.id];
    t.v.remove(o);
  } else if (vault) vault.remove(o);
}
function del(id) {
  const o = docs[id];
  if (!o) return;
  if (!canEdit(o)) return deny(o);
  buzz(45);
  rawDel(o);
  nbDismiss(id);
  VER++;
  render();
}
// impostazioni del team (nome, membri): solo gli amministratori
function putTeamSettings(t, s) {
  if (!canAdmin(t)) return deny({ vault: t.id, kind: 'settings' });
  t.docs.settings = { ...t.docs.settings, ...s, id: 'settings', kind: 'settings' };
  t.v.save(t.docs.settings);
  mergeTeam(t);
  render();
}

async function teamRoot(id) {
  const r = await navigator.storage.getDirectory();
  return r.getDirectoryHandle('Aika-team-' + id, { create: true });
}
async function openTeam(cfg, { first } = {}) {
  if (teams.some(t => t.id === cfg.id)) return teams.find(t => t.id === cfg.id);
  const root = await teamRoot(cfg.id),
    tdocs = {},
    v = new Vault(root, tdocs);
  const t = {
    id: cfg.id,
    path: cfg.path,
    name: cfg.name || cfg.path.split('/').pop(),
    root,
    v,
    docs: tdocs,
    role: 'ospite',
    me: null,
    settings: {}
  };
  v.quickScan = true;
  t.sync = new DropboxSync(root, dropboxApi(dbxAuth(), cfg.path));
  t.sync.quickScan = true;
  t.sync.tag = appKey() + '|' + low(cfg.path);
  t.sync.equiv = sync.equiv;
  t.sync.merge = sync.merge;
  t.sync.onStatus = () => badge();
  v.onChange = () => {
    mergeTeam(t);
    render();
  };
  v.onSaved = paths => {
    const now = Date.now();
    for (const p of paths || []) {
      const m = String(p).match(/([^/]+)\.md$/);
      if (m) edSaved[m[1]] = now;
    }
    t.sync.mark(paths);
    scheduleSync();
    setTimeout(edSavedPaint, 0);
  };
  v.onError = e => status(`Errore nel vault di team «${t.name}»: ` + ((e && e.message) || e));
  teams.push(t);
  storeTeams();
  let empty = true;
  for await (const [n] of root.entries())
    if (!n.startsWith('.')) {
      empty = false;
      break;
    }
  if (empty || first) {
    status(`Scarico il vault di team «${t.name}»…`);
    try {
      await t.sync.sync();
    } catch (e) {}
  }
  await v.load();
  mergeTeam(t);
  storeTeams();
  render();
  if (!empty)
    t.sync.sync().then(ch => {
      if (ch) v.rescan();
    });
  if (!document.hidden) t.sync.watch(() => runSync(false, true));
  status('');
  return t;
}
async function forgetTeam(t) {
  if (!window.confirm(`Togliere «${t.name}» da questo dispositivo? I file restano su Dropbox e per gli altri membri.`)) return;
  const i = teams.indexOf(t);
  if (i >= 0) teams.splice(i, 1);
  for (const [k, o] of Object.entries(docs)) if (o && o.vault === t.id) delete docs[k];
  storeTeams();
  try {
    const r = await navigator.storage.getDirectory();
    await r.removeEntry('Aika-team-' + t.id, { recursive: true });
  } catch (e) {}
  VER++;
  render();
}
const initials = n =>
  low(
    String(n || '')
      .split(/\s+/)
      .filter(Boolean)
      .map(w => w[0])
      .join('')
  )
    .normalize('NFD')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 3) || 'io';
function createTeamDialog() {
  modal(
    `<h2>Nuovo vault di team</h2><p class="small mute" style="margin:0">Aika crea su Dropbox la cartella «Aika team …»; poi la condividi dal sito o dall’app di Dropbox con i colleghi (permesso «può modificare» per i membri, «può vedere» per i lettori).</p>
   <label>Nome del team<input name="n" required placeholder="Ufficio tecnico"></label>
   <div class="grid2"><label>Il tuo nome<input name="me" value="${esc((me && me.name) || '')}" required></label><label>La tua sigla (nei nomi dei file)<input name="s" value="${esc(initials(me && me.name))}" required maxlength="6" pattern="[A-Za-z0-9]{1,6}"></label></div>
   <div class="row"><button>Crea</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      const n = f.n.trim(),
        s = low(f.s.trim());
      if (!n) return 'Serve un nome';
      (async () => {
        try {
          const api = dropboxApi(dbxAuth()),
            path = '/Aika team ' + n.replace(/[\\/:*?"<>|]/g, ' ').trim();
          if (await api.exists(path + '/aika.md')) throw new Error('Esiste già un vault in ' + path);
          await api.createFolder(path);
          const id = teamIdOf(path),
            root = await teamRoot(id),
            tv = new Vault(root, {});
          await tv.load();
          tv.docs.settings = {
            ...tv.docs.settings,
            team: n,
            members: [{ name: f.me.trim(), sigla: s, email: me.email, role: 'amministratore' }]
          };
          tv.save(tv.docs.settings);
          await tv.flush();
          const t = await openTeam({ id, path, name: n });
          await t.sync.sync();
          status(`Vault di team «${n}» creato in Dropbox${path}. Ora condividi la cartella con i colleghi da Dropbox.`);
          render();
        } catch (e) {
          status('Non riesco a creare il vault di team: ' + e.message);
        }
      })();
    }
  );
}
async function joinTeamDialog() {
  status('Cerco i vault su Dropbox…');
  let ps = [];
  try {
    ps = await dropboxApi(dbxAuth()).findVaults();
  } catch (e) {
    status('Ricerca non riuscita: ' + e.message);
    return;
  }
  status('');
  const mine = low(dbxBase()),
    open = new Set(teams.map(t => low(t.path)));
  const cand = ps.filter(p => low(p) !== mine && !open.has(low(p)));
  modal(
    `<h2>Apri un vault di team</h2><p class="small mute" style="margin:0">Cartelle del tuo Dropbox che contengono un aika.md, comprese quelle che ti hanno condiviso (se non la vedi, accetta prima la condivisione su Dropbox).</p>
   <div class="ctxlist">${cand.map(p => `<button type="button" class="ctxopt" data-a="teamjoin" data-p="${esc(p)}"><span class="cn"><b>${esc(p.split('/').pop())}</b><small>${esc(p)}</small></span></button>`).join('') || '<div class="empty">Nessun altro vault trovato.</div>'}</div>
   <label>Oppure scrivi il percorso<input name="p" placeholder="/Aika team Ufficio tecnico"></label>
   <div class="row"><button>Apri</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      const p = f.p.trim();
      if (!p) return 'Scegli una cartella';
      joinTeam(p.startsWith('/') ? p : '/' + p);
    }
  );
}
async function joinTeam(path) {
  close();
  try {
    const t = await openTeam({ id: teamIdOf(path), path }, { first: true });
    status(
      t.role === 'ospite'
        ? `Hai aperto «${t.name}» in sola lettura: chiedi a un amministratore di aggiungere ${me ? me.email : 'il tuo indirizzo'} ai membri.`
        : `Vault di team «${t.name}» aperto: sei ${ROLE_L[t.role]}.`
    );
  } catch (e) {
    status('Non riesco ad aprire il vault: ' + e.message);
  }
}
function membersDialog(t) {
  const ms = (t.settings.members || []).map(m => ({ ...m })),
    ro = !canAdmin(t);
  const row = (m, i) =>
    `<div class="mrow"><input name="n${i}" value="${esc(m.name)}" placeholder="Nome" aria-label="Nome"${ro ? ' disabled' : ''}><input name="s${i}" value="${esc(m.sigla)}" placeholder="Sigla" maxlength="6" aria-label="Sigla"${ro ? ' disabled' : ''}><input name="e${i}" type="email" value="${esc(m.email)}" placeholder="Email del suo Dropbox" aria-label="Email"${ro ? ' disabled' : ''}><select name="r${i}" aria-label="Ruolo"${ro ? ' disabled' : ''}>${['amministratore', 'membro', 'lettore'].map(r => `<option${m.role === r ? ' selected' : ''}>${r}</option>`).join('')}</select></div>`;
  modal(
    `<h2>Membri di «${esc(t.name)}»</h2><p class="small mute" style="margin:0">Amministratore: modifica tutte le entry, i progetti e i membri. Membro: registra e modifica solo le sue entry. Lettore: vede soltanto. Ognuno è riconosciuto dall’email del suo account Dropbox; la sigla finisce nei nomi dei suoi file. ${ro ? '<b>Solo gli amministratori possono cambiare i membri.</b>' : ''}</p>
   <div class="mlist">${ms.map(row).join('')}${ro ? '' : row({ name: '', sigla: '', email: '', role: 'membro' }, ms.length)}</div>
   <p class="small mute" style="margin:0">I ruoli valgono in Aika. Per impedire davvero le modifiche a un lettore, condividigli la cartella su Dropbox con «può vedere».</p>
   <div class="row">${ro ? '' : '<button>Salva</button>'}<button type="button" class="ghost" data-a="close">${ro ? 'Chiudi' : 'Annulla'}</button></div>`,
    ro
      ? null
      : f => {
          const out = [];
          for (let i = 0; i <= ms.length; i++) {
            const n = (f['n' + i] || '').trim(),
              e = low((f['e' + i] || '').trim()),
              s = low((f['s' + i] || '').trim()) || initials(n);
            if (!n && !e) continue;
            if (!e) return 'Ogni membro ha bisogno della sua email Dropbox';
            out.push({ name: n, sigla: s, email: e, role: f['r' + i] || 'membro' });
          }
          if (!out.some(m => m.role === 'amministratore')) return 'Serve almeno un amministratore';
          const sg = out.map(m => m.sigla);
          if (new Set(sg).size !== sg.length) return 'Le sigle devono essere diverse';
          putTeamSettings(t, { members: out });
        }
  );
}
/* ---------- FILE DI COMANDO: righe «- [ ] avvia Progetto: titolo» in comandi.md ---------- */
const CMDF = 'comandi.md';
const CMD_HELP = `---
tipo: comandi
---

# Comandi per Aika

Scrivi una riga che comincia con \`- [ ]\` e Aika la esegue alla prossima apertura o sincronizzazione, poi la spunta (\`- [x]\`) con l'ora.
Comandi: \`avvia Progetto: titolo\` · \`ferma\` · \`nota testo\` (appunto senza orario) · \`nota Progetto: testo\`.

- [ ] nota prova dei comandi
`;
let cmdBusy = false;
function findProj(n) {
  const l = low(n.trim());
  if (!l) return null;
  const ps = list('project').filter(p => !p.archived);
  return (
    ps.find(p => low(p.name) === l) ||
    ps.find(p => p.code && low(p.code) === l) ||
    (() => {
      const c = ps.filter(p => low(p.name).startsWith(l));
      return c.length === 1 ? c[0] : null;
    })() ||
    (() => {
      const c = ps.filter(p => low(p.name).includes(l));
      return c.length === 1 ? c[0] : null;
    })()
  );
}
async function runCommands() {
  if (!vault || cmdBusy) return;
  cmdBusy = true;
  try {
    const txt = await vault.readText(CMDF);
    if (txt == null || !/^\s*[-*] \[ \] \S/m.test(txt)) return;
    const stamp = () => new Date().toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const done = [];
    const out = txt.split(/\r?\n/).map(line => {
      const m = line.match(/^(\s*[-*]) \[ \] (.+?)\s*$/);
      if (!m) return line;
      const c = m[2],
        r = execCommand(c);
      done.push(c + ': ' + r);
      return `${m[1]} [x] ${c} — ${r} (${stamp()})`;
    });
    await vault.writeText(CMDF, out.join('\n'));
    VER++;
    render();
    status('Comandi eseguiti: ' + done.join(' · '));
  } catch (e) {
    console.warn('comandi', e);
  } finally {
    cmdBusy = false;
  }
}
function execCommand(c) {
  const m = c.match(/^(\S+)\s*(.*)$/),
    verb = low(m[1]).replace(/[^a-zà-ù]/g, ''),
    arg = m[2].trim();
  if (verb === 'avvia' || verb === 'start') {
    const i = arg.indexOf(':'),
      pn = i >= 0 ? arg.slice(0, i) : arg,
      title = i >= 0 ? arg.slice(i + 1).trim() : '';
    const p = pn.trim() ? findProj(pn) : null;
    if (pn.trim() && !p) return `progetto «${pn.trim()}» non trovato`;
    const r = running();
    if (r && (r.project || '') === (p ? p.id : '') && (r.title || '') === title) return 'era già in corso';
    startTimer({ project: p ? p.id : '', title }, true);
    return 'avviato' + (p ? ' su ' + p.name : '');
  }
  if (verb === 'ferma' || verb === 'stop') {
    if (!running()) return 'nessun tempo in corso';
    stopRunning();
    timerChanged();
    return 'fermato';
  }
  if (verb === 'nota' || verb === 'appunto') {
    const i = arg.indexOf(':'),
      p = i > 0 ? findProj(arg.slice(0, i)) : null,
      text = (p ? arg.slice(i + 1) : arg).trim();
    if (!text) return 'nota vuota';
    const now = Date.now();
    put({ id: newId(now), kind: 'entry', at: now, sessions: [], title: '', project: p ? p.id : '', tags: [], note: text });
    return 'appunto creato' + (p ? ' in ' + p.name : '');
  }
  return 'comando sconosciuto (usa avvia, ferma, nota)';
}
async function cmdCreate() {
  if (!vault) return;
  if ((await vault.readText(CMDF)) != null) {
    status('comandi.md esiste già nel vault.');
    return;
  }
  await vault.writeText(CMDF, CMD_HELP);
  status('Creato comandi.md: c’è già una riga di prova, che Aika esegue subito.');
  runCommands();
}
function cmdSection() {
  return `<h2>File di comando</h2><p class="small mute" style="max-width:68ch;margin-top:0">Puoi dare ordini ad Aika scrivendo nel file <code>${CMDF}</code> del vault, da Obsidian, da un altro editor o chiedendolo a Claude (tramite Dropbox). Ogni riga <code>- [ ] avvia Salesforce: riunione</code>, <code>- [ ] ferma</code> o <code>- [ ] nota testo</code> viene eseguita alla prima apertura o sincronizzazione e poi spuntata con l'ora. Attenzione: chiunque possa scrivere nella cartella del vault può usare questi comandi.</p>
  <div class="row"><button type="button" class="ghost" data-a="cmdcreate">Crea comandi.md</button><button type="button" class="ghost" data-a="cmdrun">Esegui adesso</button></div>`;
}

/* ---------- VAULT PER ANNO E MESE: entry e allegati in AAAA/AAAA-MM invece che tutti nella cartella principale ---------- */
let reorgBusy = false;
function folderSection() {
  if (!vault) return '';
  const n = vault.planMoves().length,
    on = vault.folders;
  return `<h2>Cartelle per anno e mese</h2><p class="small mute" style="max-width:68ch;margin-top:0">${on ? `Il vault è organizzato in cartelle per anno e mese (per esempio <code>2026/2026-12</code>): le entry nuove e i loro allegati vanno lì. ${n ? `Restano ${n} file nella cartella principale da spostare.` : ''}` : `Ora entry, foto e schizzi stanno tutti nella cartella principale (${list('entry').length} entry). Con le cartelle per anno e mese (per esempio <code>2026/2026-12</code>) Dropbox e Obsidian restano ordinati e veloci da sfogliare. Gli spostamenti si fanno direttamente su Dropbox, senza ricaricare i file; gli altri dispositivi si adeguano da soli.`}</p>
  ${!on || n ? `<div class="row"><button type="button" class="ghost" data-a="reorg">${on ? 'Sposta i file rimasti' : 'Organizza in cartelle per anno e mese'}</button></div>` : ''}`;
}
async function reorganize() {
  if (!vault || reorgBusy) return;
  const n0 = vault.planMoves().length;
  if (
    !confirm(
      `Sposto ${n0} file nelle cartelle per anno e mese (per esempio 2026/2026-12)? Le entry nuove andranno lì. Su altri dispositivi aggiorna prima Aika; Obsidian trova comunque foto e schizzi.`
    )
  )
    return;
  reorgBusy = true;
  try {
    if (sync) {
      status('Allineo con Dropbox prima di spostare…');
      await runSync(true);
      if (sync.running) await sync.running;
      if (unsynced()) {
        status('Ci sono ancora modifiche da caricare su Dropbox: riprova appena vedi «Tutto salvato».');
        return;
      }
    }
    put({ ...sett(), folders: true });
    await vault.flush();
    let moves = vault.planMoves();
    if (sync) {
      status('Sposto i file su Dropbox…');
      status(
        `Sposto su Dropbox: 0 di ${moves.length}. Dropbox sposta pochi file al secondo: con migliaia di file ci vuole mezz’ora o più; tieni aperta questa scheda.`
      );
      moves = await sync.moveRemote(moves, (i, n) => status(`Sposto su Dropbox: ${i} di ${n}. Tieni aperta questa scheda.`));
    }
    status('Sposto i file su questo dispositivo…');
    await vault.applyMoves(moves, (i, n) => status(`Sposto su questo dispositivo: ${i} di ${n}`));
    VER++;
    render();
    status(
      `Fatto: ${moves.length} file spostati nelle cartelle per anno e mese.` +
        (moves.length < n0 ? ` ${n0 - moves.length} non si sono spostati: puoi riprovare.` : '')
    );
  } catch (e) {
    status('Spostamento interrotto: ' + (e.message || e) + '. Puoi riprovare: i file già spostati restano al loro posto.');
  } finally {
    reorgBusy = false;
    if (sync) runSync(false, true);
  }
}

/* ---------- REGOLE DEL PLUMBER ---------- */
function plumbSection() {
  const rs = sett().plumb || [];
  return `<h2>Collegamenti nel testo</h2><p class="small mute" style="max-width:68ch;margin-top:0">Con «Collegamenti» acceso nel Diario, Aika riconosce già progetti, @persone, date, codici come A-301, link e percorsi Dropbox. Qui aggiungi regole tue: uno <b>schema</b> (espressione regolare) e cosa fare con il testo trovato. Esempi: <code>[A-Z]{2}-\\d{3}</code> per i codici delle tavole; <code>C(\\d{2}-\\d{3})</code> con link <code>https://…/commesse/$1</code>.</p>
  ${rs.map((r, i) => `<div class="drow"><div><b>${esc(r.name || 'Regola ' + (i + 1))}</b><div class="small mute"><code>${esc(r.re)}</code> → ${r.act === 'link' ? 'apre ' + esc(r.url) : 'cerca nel diario'}${r.bad ? ' · <b>schema non valido, regola spenta</b>' : ''}</div></div><span class="edsp"></span><button type="button" class="ghost sm" data-a="pldel" data-i="${i}">Togli</button></div>`).join('')}
  <form data-f="plrule" class="plform"><input name="n" placeholder="Nome (es. Tavole)" aria-label="Nome della regola"><input name="re" required placeholder="Schema, es. [A-Z]-\\d{3}" aria-label="Schema"><select name="act" aria-label="Azione"><option value="cerca">Cerca nel diario</option><option value="link">Apri un link</option></select><input name="url" placeholder="Link con $0 o $1 (solo per «Apri un link»)" aria-label="Link"><button type="submit">Aggiungi regola</button></form>`;
}
/* ---------- DUMP: com'era il vault in una certa settimana ---------- */
function dumpSection() {
  if (!sync) return '';
  const ds = sync.dumps();
  return `<h2>Archivio settimanale</h2><p class="small mute" style="max-width:68ch;margin-top:0">Ogni settimana Aika mette su Dropbox una fotografia del vault (cartella nascosta <code>.aika-dump</code>). Puoi vedere com'era il vault in quella settimana, ritrovare entry cancellate o versioni precedenti e ripristinarle.</p>
  ${ds.length ? `<div class="row"><select id="dumpsel" aria-label="Settimana" style="width:auto">${ds.map(d => `<option value="${esc(d.key)}">settimana del ${esc(fday(fromKey(d.date), { day: 'numeric', month: 'long', year: 'numeric' }))}</option>`).join('')}</select><button type="button" class="ghost" data-a="dumpopen">Apri</button></div>` : '<p class="small">La prima fotografia arriva appena questo dispositivo è allineato con Dropbox.</p>'}`;
}
let dumpCur = null;
async function dumpOpen(key) {
  status('Apro la fotografia…');
  let files;
  try {
    files = await sync.loadDump(key);
  } catch (e) {
    status('Non riesco ad aprire la fotografia: ' + (e.message || e));
    return;
  }
  const cur = new Map((await vault.allFiles()).map(f => [f.path.toLowerCase(), f.data])),
    dec = new TextDecoder(),
    rows = [];
  const ENT = /^(\d{6}-\d{6})(-[a-z0-9]{1,8}){0,2}\.md$/i;
  for (const [path, data] of Object.entries(files)) {
    if (!ENT.test(path.split('/').pop())) continue;
    const old = dec.decode(data),
      now = cur.get(path.toLowerCase());
    const kind = now == null ? 'del' : normMd(old) !== normMd(dec.decode(now)) ? 'mod' : '';
    if (!kind) continue;
    const { fm, body } = parseMdLite(old);
    rows.push({ path, kind, old, fm, body, at: Date.parse(fm.inizio) || 0 });
  }
  rows.sort((a, b) => b.at - a.at);
  dumpCur = { key, files, rows };
  status('');
  const d = sync.dumps().find(x => x.key === key),
    lbl = d ? fday(fromKey(d.date), { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const item = r =>
    `<div class="drow"><div><b>${esc(r.fm.titolo || 'Senza titolo')}</b><div class="small mute">${r.at ? esc(fday(r.at, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })) + ' · ' : ''}${esc(r.fm.progetto || 'senza progetto')}</div></div><span class="edsp"></span><button type="button" class="ghost sm" data-a="dumpview" data-p="${esc(r.path)}">Vedi</button><button type="button" class="sm" data-a="dumprestore" data-p="${esc(r.path)}">Ripristina</button></div>`;
  const del = rows.filter(r => r.kind === 'del'),
    mod = rows.filter(r => r.kind === 'mod'),
    cap = 150;
  modal(
    `<div class="rd"><div class="edtop"><button type="button" class="ghost edback" data-a="close">${svgi('<path d="M15 5l-7 7 7 7"/>')}<span>Indietro</span></button><span class="edkind">Fotografia della settimana del ${esc(lbl)}</span></div>
   <div class="rdbody"><p class="small mute">${Object.keys(files).length} file in questa fotografia. Ripristinare riscrive la entry com'era allora; la versione di oggi resta tra le versioni precedenti di Dropbox.</p>
   <h2>Cancellate da allora <span class="mute">(${del.length})</span></h2>${del.slice(0, cap).map(item).join('') || '<p class="small mute">Nessuna.</p>'}${del.length > cap ? `<p class="small mute">…e altre ${del.length - cap}.</p>` : ''}
   <h2>Cambiate da allora <span class="mute">(${mod.length})</span></h2>${mod.slice(0, cap).map(item).join('') || '<p class="small mute">Nessuna.</p>'}${mod.length > cap ? `<p class="small mute">…e altre ${mod.length - cap}.</p>` : ''}</div></div>`,
    null
  );
  $('#ov').classList.add('full', 'reading');
}
function parseMdLite(t) {
  const m = String(t).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const fm = {};
  if (m)
    m[1].split(/\r?\n/).forEach(l => {
      const x = l.match(/^([\wàèéìòù]+):\s*(.*)$/i);
      if (x) fm[x[1]] = x[2].replace(/^["']|["']$/g, '');
    });
  return { fm, body: m ? m[2] : String(t) };
}
function dumpView(path) {
  const r = dumpCur && dumpCur.rows.find(x => x.path === path);
  if (!r) return;
  const now = docs[path.replace(/\.md$/i, '')];
  modal(
    `<div class="rd"><div class="edtop"><button type="button" class="ghost edback" data-a="dumpback">${svgi('<path d="M15 5l-7 7 7 7"/>')}<span>Fotografia</span></button><span class="edsp"></span><button type="button" data-a="dumprestore" data-p="${esc(path)}">Ripristina questa versione</button></div>
   <article class="rdbody"><div class="small mute">Versione di allora${r.at ? ' · ' + esc(fday(r.at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) : ''}${r.kind === 'del' ? ' · oggi cancellata' : ''}</div><h1>${esc(r.fm.titolo || 'Senza titolo')}</h1>
    <div class="rdchips">${r.fm.progetto ? `<span class="chip">${esc(r.fm.progetto)}</span>` : ''}</div>
    ${r.body.trim() ? `<div class="note rdnote">${rnote(r.body.trim())}</div>` : '<p class="mute">Nessun appunto.</p>'}
    ${now && now.note !== undefined && r.kind === 'mod' ? `<h2 style="margin-top:28px">Oggi</h2><div class="note rdnote">${now.note ? rnote(now.note, now) : '<span class="mute">Nessun appunto.</span>'}</div>` : ''}
    <details style="margin-top:24px"><summary class="small mute">File originale</summary><pre class="small" style="white-space:pre-wrap">${esc(r.old)}</pre></details></article></div>`,
    null
  );
  $('#ov').classList.add('full', 'reading');
}
async function dumpRestore(path) {
  const r = dumpCur && dumpCur.rows.find(x => x.path === path);
  if (!r) return;
  if (!confirm(`Ripristino «${r.fm.titolo || path}» com'era nella fotografia?`)) return;
  await vault.importFiles([{ path, data: dumpCur.files[path] }]);
  VER++;
  dumpCur.rows = dumpCur.rows.filter(x => x.path !== path);
  status('Ripristinata: ' + (r.fm.titolo || path));
  if (sync) runSync(false, true);
  dumpOpen(dumpCur.key);
}
function teamSection() {
  if (mode !== 'dropbox') return `<p class="small mute">I vault di team funzionano con Dropbox: collega prima Dropbox.</p>`;
  if (!dbxFull())
    return `<p class="small mute" style="max-width:70ch;margin-top:0">Un vault di team è una cartella Dropbox condivisa con i colleghi. Serve l’accesso all’intero Dropbox (l’app attuale vede solo la sua cartella): crea l’app «Aika team» su dropbox.com/developers (accesso <b>Full Dropbox</b>) e incolla qui la sua App key. Il tuo vault personale resta dov’è.</p>
   <form class="row" data-f="teamkey"><input name="k" value="${esc(teamKey())}" placeholder="App key dell’app con accesso completo" autocomplete="off" style="max-width:320px"><button>Passa all’accesso completo</button></form>`;
  return `<p class="small mute" style="max-width:70ch;margin-top:0">Collegato come <b>${esc(me ? me.name || me.email : '…')}</b>${me ? ` (${esc(me.email)})` : ''}. Vault personale: <code>${esc(dbxBase() || 'cartella dell’app')}</code>.</p>
   ${teams
     .map(
       t => `<div class="entry" style="grid-template-columns:minmax(0,1fr) auto"><div><b>${esc(t.name)}</b> <span class="small mute">· ${esc(t.path)} · sei ${ROLE_L[t.role]}${t.me ? ` (sigla ${esc(t.me.sigla)})` : ''} · ${t.sync.status === 'ok' ? 'Dropbox ✓ ' + hm(t.sync.last) : t.sync.status === 'sync' ? 'sincronizzo…' : esc(t.sync.error || t.sync.status)}</span>${t.role === 'ospite' ? `<div class="small" style="color:#c2410c">Non sei tra i membri: chiedi a un amministratore di aggiungere ${esc(me ? me.email : '')}.</div>` : ''}</div>
    <div class="d"><button type="button" class="ghost sm" data-a="teammembers" data-id="${t.id}">Membri</button><button type="button" class="ghost sm" data-a="teamforget" data-id="${t.id}">Togli</button></div></div>`
     )
     .join('')}
   <div class="row" style="margin-top:10px"><button type="button" data-a="teamnew">Crea un vault di team</button><button type="button" class="ghost" data-a="teamopen">Apri un vault di team</button></div>`;
}
// passaggio all'accesso completo: stessa copia locale, nuova app; poi si cerca la cartella del vault personale
async function goFull(k) {
  if (!k) return;
  if (!window.confirm('Aika si ricollegherà a Dropbox con la nuova app. Il vault personale resta dov’è e non si riscarica. Continuare?'))
    return;
  if (vault) await vault.flush();
  try {
    localStorage.setItem('aika-dropbox-team-key', k);
    localStorage.setItem('aika-dropbox-key', k);
    localStorage.setItem('aika-dbx-full', '1');
    localStorage.removeItem('aika-dbx-base');
    localStorage.removeItem('aika-dropbox-token');
  } catch (e) {}
  auth = null;
  dbxAuth().begin(redirectUri());
}
async function findPersonalBase(api) {
  let b = dbxBase();
  if (b) return b;
  const ps = await api.findVaults(),
    c = ps.find(p => /\/aikatime$/i.test(p)) || null;
  b = c || '/Applicazioni/aikatime';
  try {
    localStorage.setItem('aika-dbx-base', b);
  } catch (e) {}
  return b;
}
const authorChip = e => {
  if (!e.vault || !e.author) return '';
  const t = teamOf(e.vault),
    m = t && (t.settings.members || []).find(x => x.sigla === e.author);
  return `<span class="achip" title="${esc((m ? m.name : e.author) + ' · ' + (t ? t.name : ''))}">${esc(e.author.toUpperCase())}</span>`;
};
// chi mostrare nelle viste: solo le mie voci (personali e mie nei team) oppure tutto il team
let who = (() => {
  try {
    return localStorage.getItem('aika-chi') || 'io';
  } catch (e) {
    return 'io';
  }
})();
const mineOrAll = e => !e.vault || who === 'team' || !e.author || e.author === mySigla(e);
function whoBadge() {
  const on = teams.length > 0;
  document.querySelectorAll('.whob').forEach(b => {
    b.hidden = !on || !ready;
    b.textContent = who === 'team' ? 'Team' : 'Io';
    b.title =
      who === 'team'
        ? 'Mostro le voci di tutto il team: tocca per vedere solo le tue'
        : 'Mostro solo le tue voci: tocca per vedere tutto il team';
    b.classList.toggle('on', who === 'team');
  });
}

const newId = t => (vault ? vault.newEntryId(t) : uid('e'));

/* ---------- temi: tag, [[link]] e #tag nel testo ---------- */
const ENTRY_LINK = /^\d{6}-\d{6}(-[a-z0-9]{1,8}){0,2}(\|.*)?$/i;
function themesOf(t, tags) {
  const m = new Map();
  (tags || []).forEach(x => {
    x = String(x).trim();
    if (x) m.set(x.toLowerCase(), x);
  });
  t = (t || '').replace(/!\[\[[^\]\n]*\]\]/g, ' ');
  t.replace(/\[\[([^\]\n]{1,80})\]\]/g, (_, x) => {
    x = x.trim();
    if (ENTRY_LINK.test(x)) return _;
    if (x && !m.has(x.toLowerCase())) m.set(x.toLowerCase(), x);
    return _;
  });
  t.replace(/(^|[\s(,;])#([\p{L}\p{N}_\-]{2,40})/gu, (_, a, x) => {
    if (!/^\d+$/.test(x) && !m.has(x.toLowerCase())) m.set(x.toLowerCase(), x);
    return _;
  });
  return m;
}
const thOf = e => themesOf((e.title || '') + '\n' + (e.note || ''), e.tags);
const themeIndex = memo(() => {
  const idx = new Map();
  for (const e of notes())
    for (const [k, l] of thOf(e)) {
      if (!idx.has(k)) idx.set(k, { k, l, es: [] });
      idx.get(k).es.push(e);
    }
  return idx;
});
// appunti in Markdown minimo: **grassetto**, *corsivo*, ~~barrato~~, elenchi con "- ", più [[temi]], #tag e schizzi
function mdInline(x, keep) {
  x = x.replace(/!?\[\[[^\]\n]+?\]\]/g, m => {
    keep.push(m);
    return '\u0000' + (keep.length - 1) + '\u0000';
  });
  x = x
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '<strong>$2</strong>')
    .replace(/(^|[^*\w])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\p{L}\p{N}])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/gu, '$1<em>$2</em>')
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '<del>$1</del>')
    .replace(/(^|[\s(,;>])#([\p{L}\p{N}_\-]{2,40})/gu, (m, a, t) =>
      /^\d+$/.test(t) ? m : `${a}<a class="lk" data-a="theme" data-k="${t.toLowerCase()}">#${t}</a>`
    );
  return x.replace(/\u0000(\d+)\u0000/g, (_, n) => {
    const m = keep[+n],
      e = m.startsWith('!'),
      v = m.slice(e ? 3 : 2, -2);
    if (e) {
      if (/\.svg$/i.test(v)) return `<img class="sk" data-a="sk-edit" data-file="${v}" alt="Schizzo">`;
      if (/\.(webp|png|jpe?g|gif)$/i.test(v)) return `<img class="sk att" data-a="att" data-file="${v}" alt="Foto ${v}" loading="lazy">`;
      if (/\.pdf$/i.test(v))
        return `<a class="attpdf" data-a="att" data-file="${v}">${svgi('<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5v4h4M9.5 13h5M9.5 16h5"/>')}<span>${v}</span></a>`;
      return m;
    }
    if (ENTRY_LINK.test(v)) {
      const [id, lbl] = v.split('|'),
        t = docs[id.trim()];
      return t && t.kind === 'entry'
        ? `<a class="lk elink" data-a="elink" data-id="${esc(t.id)}" title="${esc(fday(t.at, { day: 'numeric', month: 'short', year: 'numeric' }))}">↗ ${lbl ? lbl.trim() : esc(t.title || 'Senza titolo')}</a>`
        : `<span class="lk miss" title="Entry non trovata">↗ ${lbl ? lbl.trim() : id}</span>`;
    }
    return `<a class="lk" data-a="theme" data-k="${v.trim().toLowerCase()}">${v}</a>`;
  });
}
/* ---------- PLUMBER: nel testo degli appunti progetti, @persone, date, codici e percorsi diventano collegamenti.
   Il file non cambia: i collegamenti nascono solo nella vista. Si accende e spegne per dispositivo (aika-plumb). ---------- */
let dFull = (() => {
  try {
    return localStorage.getItem('aika-dfull') === '1';
  } catch (e) {
    return false;
  }
})();
let plumbOn = (() => {
  try {
    return localStorage.getItem('aika-plumb') === '1';
  } catch (e) {
    return false;
  }
})();
let plRe = null,
  plKey = '';
const plRules = () => (sett().plumb || []).filter(r => !r.bad);
function plRegex() {
  const ps = list('project')
      .filter(p => p.name && p.name.length >= 3)
      .sort((a, b) => b.name.length - a.name.length),
    k = VER + ':' + ps.length + ':' + JSON.stringify(plRules());
  if (plRe && plKey === k) return plRe;
  plKey = k;
  const pn = ps.map(p => esc(p.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // le regole scritte da te vengono prima di quelle già pronte (i gruppi con nome nelle tue regole diventano gruppi semplici)
  const parts = [
    ...plRules().map((r, i) => `(?<r${i}>${r.re.replace(/\(\?<([A-Za-z]\w*)>/g, '(')})`),
    pn.length ? `(?<p>${pn.join('|')})(?![\\p{L}\\p{N}])` : null,
    `@(?<u>[\\p{L}][\\p{L}\\p{N}_\\-]*(?:\\.[\\p{L}\\p{N}_\\-]+)*)`,
    `(?<d>\\b\\d{1,2}[\\/.]\\d{1,2}(?:[\\/.]\\d{2,4})?\\b|\\b(?:oggi|domani|dopodomani|luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica)(?![\\p{L}\\p{N}]))`,
    `(?<w>https?:\\/\\/[^\\s<>"]+[^\\s<>".,;:)])`,
    `(?<f>\\bDropbox\\/[^\\s<>"]+)`,
    `(?<c>\\b[A-Z]{1,4}-?\\d{2,5}(?:\\.\\d{1,3})?\\b)`
  ].filter(Boolean);
  return (plRe = new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.join('|')})`, 'giu'));
}
function plumb(html, e) {
  const re = plRegex(),
    ps = list('project');
  let inA = 0;
  // progetto per le date: quello della entry, altrimenti il primo progetto citato nel testo
  let p0 = (e && e.project) || '';
  if (!p0) {
    re.lastIndex = 0;
    const txt = html.replace(/<[^>]+>/g, ' ');
    let mm;
    while ((mm = re.exec(txt))) {
      if (mm.groups.p) {
        const q = ps.find(x => low(esc(x.name)) === low(mm[0]));
        if (q) {
          p0 = q.id;
          break;
        }
      }
    }
  }
  return html
    .split(/(<[^>]+>)/)
    .map(seg => {
      if (seg.startsWith('<')) {
        if (/^<a[\s>]/i.test(seg)) inA++;
        else if (/^<\/a>/i.test(seg)) inA = Math.max(0, inA - 1);
        return seg;
      }
      if (inA || !seg) return seg;
      re.lastIndex = 0;
      return seg.replace(re, (m, ...a) => {
        const g = a[a.length - 1],
          at = a[a.length - 3];
        const ri = Object.keys(g).find(k => /^r\d+$/.test(k) && g[k] !== undefined);
        if (ri) {
          const r = plRules()[+ri.slice(1)];
          if (!r) return m;
          if (r.act === 'link') {
            let mm = null;
            try {
              mm = new RegExp(r.re.replace(/\(\?<([A-Za-z]\w*)>/g, '('), 'u').exec(m.replace(/&amp;/g, '&'));
            } catch (e) {}
            const url = r.url.replace(/\$(\d)/g, (_, n) => encodeURIComponent((mm && mm[+n]) || (n === '0' ? m : '')));
            return /^https?:\/\//i.test(url)
              ? `<a class="lk pl" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(r.name || 'Apri')}">${m}</a>`
              : m;
          }
          return `<a class="lk pl" data-a="plq" data-q="${m}" title="${esc(r.name ? r.name + ': ' : '')}tutte le note che citano ${m}">${m}</a>`;
        }
        if (g.p) {
          const p = ps.find(x => low(esc(x.name)) === low(m));
          return p ? `<a class="lk pl" data-a="plp" data-id="${esc(p.id)}" title="Apri le entry di ${esc(p.name)}">${m}</a>` : m;
        }
        if (g.u) return `<a class="lk pl" data-a="plq" data-q="@${g.u}" title="Tutte le entry con @${g.u}">${m}</a>`;
        if (g.d) {
          const d = plDate(m.replace(/&#39;|'/g, ''), e && e.at);
          if (!d) return m;
          const sent =
            seg
              .slice(0, at)
              .split(/[.!?]\s/)
              .pop() + seg.slice(at).split(/[.!?](\s|$)/)[0];
          return `<a class="lk pl" data-a="pld" data-d="${dkey(d)}" data-p="${esc(p0)}" data-t="${sent.trim().slice(0, 90)}" title="Pianifica per ${esc(fday(d, { weekday: 'long', day: 'numeric', month: 'long' }))}">${m}</a>`;
        }
        if (g.w) return `<a class="lk pl" href="${m}" target="_blank" rel="noopener noreferrer">${m}</a>`;
        if (g.f)
          return `<a class="lk pl" href="https://www.dropbox.com/home/${m
            .slice(8)
            .split('/')
            .map(x => encodeURIComponent(x.replace(/&amp;/g, '&')))
            .join('/')}" target="_blank" rel="noopener noreferrer" title="Apri in Dropbox">${m}</a>`;
        if (g.c) return `<a class="lk pl" data-a="plq" data-q="${m}" title="Tutte le note che citano ${m}">${m}</a>`;
        return m;
      });
    })
    .join('');
}
function rnote(t, e) {
  const h = rnote0(t, e);
  return plumbOn ? plumb(h, e) : h;
}
function rnote0(t, e) {
  const keep = [];
  let out = '',
    ul = false,
    first = true,
    i = -1;
  const ro = !e || !e.id || !canEdit(e);
  for (const l of esc(t).split('\n')) {
    i++;
    const k = l.match(/^\s*[-*+] \[([ xX])\] (.*)$/),
      m = l.match(/^\s*[-*+] (.*)$/);
    if (k) {
      if (!ul) {
        out += '<ul class="md">';
        ul = true;
      }
      const on = k[1] !== ' ';
      out += `<li class="task${on ? ' done' : ''}"><input type="checkbox" class="tbox"${on ? ' checked' : ''}${ro ? ' disabled' : ` data-a="task" data-id="${esc(e.id)}" data-i="${i}"`} aria-label="${on ? 'Fatto' : 'Da fare'}"><span>${mdInline(k[2], keep)}</span></li>`;
      first = true;
      continue;
    }
    if (m) {
      if (!ul) {
        out += '<ul class="md">';
        ul = true;
      }
      out += '<li>' + mdInline(m[1], keep) + '</li>';
      first = true;
      continue;
    }
    if (ul) {
      out += '</ul>';
      ul = false;
      first = true;
    }
    out += (first ? '' : '<br>') + mdInline(l, keep);
    first = false;
  }
  return out + (ul ? '</ul>' : '');
}
const tagChips = e =>
  (e.tags || []).length ? ' ' + e.tags.map(t => `<a class="lk" data-a="theme" data-k="${esc(low(t))}">#${esc(t)}</a>`).join(' ') : '';
const ambChip = e => {
  const a = ambitoOf(e);
  return a === 'lavoro' ? '' : ` <span class="amb">${esc(a)}</span>`;
};
const pchip = p => `<span class="chip"><span class="sw" style="background:${esc(p.color)}"></span>${esc(p.name)}</span>`;

/* ---------- TRACKER: calendario settimanale o giornaliero, come in Toggl Track ---------- */
const isLoose = e => !(e.sessions || []).length && !e.planned && !isClose(e);
let tk = (() => {
  let o = {};
  try {
    o = JSON.parse(localStorage.getItem('aika-tracker')) || {};
  } catch (e) {}
  return { mode: o.mode || (window.innerWidth < 760 ? 'day' : 'week'), tab: o.tab || 'cal', color: o.color || 'progetto' };
})();
const saveTk = () => {
  try {
    localStorage.setItem('aika-tracker', JSON.stringify(tk));
  } catch (e) {}
};
const PXH = 60; // pixel per ora: un pixel al minuto
const ftot = ms => {
  const m = Math.max(0, Math.floor(ms / 60000));
  return Math.floor(m / 60) + 'h ' + pad(m % 60) + 'min';
};
const tkDays = () => {
  const w = tk.mode === 'week',
    a = w ? monday(fromKey(day)) : fromKey(day);
  return [...Array(w ? 7 : 1)].map((_, i) => addDays(a, i));
};
const tkKey = () => tk.mode + ':' + dkey(tkDays()[0]);
// quanto di una sessione cade nell'intervallo [t0,t1)
const inSpan = (x, t0, t1, now) => Math.max(0, Math.min(x.end || now, t1) - Math.max(x.start, t0));
const svgi = d =>
  `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I_PLUS = '<path d="M12 5v14M5 12h14"/>',
  I_NOTE = '<circle cx="12" cy="12" r="7.5"/><path d="M9 10.5h6M9 13.5h4"/>',
  I_FOLD = '<path d="M3.5 7.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  I_CAL = '<rect x="4" y="5.5" width="16" height="14" rx="1.5"/><path d="M4 9.5h16M8.5 3.5v4M15.5 3.5v4"/>';
// titoli recenti per riprendere un'attività scrivendone l'inizio
const recent = memo(() => {
  const m = new Map();
  for (const e of list('entry')
    .filter(e => !isPh(e) && e.title && (e.sessions || []).length && visible(e))
    .sort((a, b) => b.at - a.at)) {
    if (!m.has(e.title)) m.set(e.title, e.project);
    if (m.size >= 200) break;
  }
  return m;
});

let rpop = false,
  rDraft = null;
// orario di inizio del tempo in corso, modificabile mentre scorre (come in Toggl)
function rPop(r) {
  const v = rDraft || { h: hm(r.start), d: dkey(r.start) };
  return `<div class="tkpop" role="dialog" aria-label="Inizio del tempo in corso"><div class="grid2"><label>Inizio<input type="time" id="rstart" value="${esc(v.h)}"></label><label>Giorno<input type="date" id="rday" value="${esc(v.d)}" max="${dkey(Date.now())}"></label></div>
  <div class="row"><span class="small mute">Indietro di</span>${[5, 15, 30, 60].map(m => `<button type="button" class="ghost sm" data-a="rback" data-v="${m}">${m < 60 ? m + ' min' : '1 h'}</button>`).join('')}</div>
  <div class="row" style="justify-content:space-between"><span class="small mute">Fine: in corso.</span><button type="button" class="sm" data-a="rok">Applica</button></div></div>`;
}
// l'orario scritto resta una bozza finché non si conferma (Applica, Invio, clic fuori, uscita dal campo):
// niente salvataggi a metà mentre si digita e niente valori persi se la vista si ridisegna
function rDraftTime() {
  if (!rDraft || !rDraft.h || !rDraft.d) return null;
  const t = new Date(rDraft.d + 'T' + rDraft.h).getTime();
  return isNaN(t) ? null : t;
}
function rCommit() {
  const ns = rDraftTime(),
    r = running();
  rDraft = null;
  if (ns == null || !r) return;
  if (Math.floor(ns / 60000) === Math.floor(r.start / 60000)) return;
  setRunStart(ns);
}
function setRunStart(ns) {
  const r = running();
  if (!r) return;
  const e = docs[r.id];
  if (!e) return;
  const ss = e.sessions || [],
    i = ss.findIndex(s => !s[1]);
  if (i < 0) return;
  if (!(ns < Date.now())) return status('L’inizio deve essere prima di adesso.');
  const prev = ss[i - 1];
  if (prev && ns < prev[1]) return status(`L’inizio non può andare prima della fine della sessione precedente (${hm(prev[1])}).`);
  const old = ss[i][0];
  put({
    ...e,
    sessions: ss.map((x, j) => (j === i ? [ns, null] : x)),
    ...(i === 0 || Math.floor(e.at / 60000) === Math.floor(old / 60000) ? { at: ns } : {})
  });
  status('Inizio spostato alle ' + hm(ns) + (dkey(ns) !== dkey(Date.now()) ? ' di ' + fday(ns) : '') + '.');
}
/* scelta del progetto con ricerca (come in Toggl): più parole, nel nome, nel committente o nella commessa */
let tkDraft = { t: '', p: '' },
  ppCur = null;
const I_DOWN = '<path d="M7 10l5 5 5-5"/>';
function projPick(sel, name) {
  const p = proj(sel);
  return `<span class="pp"><input type="hidden" name="${name || 'p'}" value="${esc(sel || '')}"><button type="button" class="ppb" data-a="ppopen" aria-haspopup="listbox" aria-label="Progetto: ${esc(p.name)}"><span class="sw" style="background:${esc(p.color)}"></span><span class="ppn">${esc(p.name)}</span>${svgi(I_DOWN)}</button></span>`;
}
function ppSet(w, id) {
  if (!w) return;
  const p = proj(id);
  w.querySelector('input').value = id || '';
  w.querySelector('.ppn').textContent = p.name;
  w.querySelector('.sw').style.background = p.color;
  w.querySelector('.ppb').setAttribute('aria-label', 'Progetto: ' + p.name);
}
function ppOpen(w) {
  ppClose();
  const pan = document.createElement('div');
  pan.id = 'pppanel';
  pan.className = 'pppanel';
  pan.innerHTML = `<div class="ppsearch">${svgi('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>')}<input type="search" id="ppq" placeholder="Cerca progetto o committente" autocomplete="off" aria-label="Cerca progetto"></div><div id="pplist" role="listbox"></div>`;
  document.body.appendChild(pan);
  ppCur = { wrap: w, pan, i: 0, items: [] };
  ppPlace();
  ppFill('');
  const q = pan.querySelector('#ppq');
  q.addEventListener('input', () => ppFill(q.value));
  q.addEventListener('keydown', ev => {
    ev.stopPropagation();
    const n = ppCur.items.length;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      ppCur.i = (ppCur.i + (ev.key === 'ArrowDown' ? 1 : -1) + n) % Math.max(1, n);
      ppMark();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (n) ppChoose(ppCur.items[ppCur.i]);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      const b = ppCur.wrap.querySelector('.ppb');
      ppClose();
      b && b.focus();
    } else if (ev.key === 'Tab') ppClose();
  });
  setTimeout(() => q.focus(), 0);
}
function ppPlace() {
  if (!ppCur) return;
  const r = ppCur.wrap.getBoundingClientRect(),
    pan = ppCur.pan,
    vw = window.innerWidth,
    vh = window.innerHeight,
    w = Math.min(Math.max(r.width, 340), vw - 16);
  pan.style.width = w + 'px';
  pan.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + 'px';
  const below = vh - r.bottom;
  if (below < 320 && r.top > below) {
    pan.style.top = 'auto';
    pan.style.bottom = vh - r.top + 4 + 'px';
    pan.style.maxHeight = Math.min(480, r.top - 12) + 'px';
  } else {
    pan.style.bottom = 'auto';
    pan.style.top = r.bottom + 4 + 'px';
    pan.style.maxHeight = Math.min(480, below - 12) + 'px';
  }
}
function ppFill(q) {
  const words = low(q).split(/\s+/).filter(Boolean),
    cur = ppCur.wrap.querySelector('input').value,
    items = [];
  let html = '';
  const opt = (id, p) => {
    items.push(id);
    return `<div class="ppo${id === cur ? ' cur' : ''}" role="option" data-pp="${esc(id)}" style="--c:${esc(p.color)}"><i></i><span>${esc(p.name)}</span>${p.vault ? `<small class="tchip">team ${esc((teamOf(p.vault) || {}).name || '')}</small>` : ''}${p.code ? `<small>${esc(p.code)}</small>` : ''}${p.archived ? '<small>archiviato</small>' : ''}</div>`;
  };
  const ok = p => projVisible(p) || p.id === cur;
  if (!words.length) {
    html += opt('', NOP);
    // i più usati di recente, poi tutti per committente
    const rec = [];
    for (const e of list('entry')
      .filter(e => e.project && (e.sessions || []).length)
      .sort((a, b) => b.at - a.at)) {
      const p = docs[e.project];
      if (p && p.kind === 'project' && !p.archived && ok(p) && !rec.includes(p)) rec.push(p);
      if (rec.length >= 5) break;
    }
    if (rec.length) {
      html += '<div class="ppg">Usati di recente</div>';
      rec.forEach(p => (html += opt(p.id, p)));
    }
  }
  const ps = list('project')
    .filter(p => ok(p) && (!p.archived || p.id === cur || words.length))
    .filter(p => {
      const h = low([p.name, p.client, p.code].filter(Boolean).join(' '));
      return words.every(w => h.includes(w));
    })
    .sort(
      (a, b) => String(a.client || '\uffff').localeCompare(String(b.client || '\uffff')) || String(a.name).localeCompare(String(b.name))
    );
  let g = null;
  ps.forEach(p => {
    const c = p.client || '';
    if (c !== g) {
      g = c;
      html += `<div class="ppg">${esc(c || 'Senza committente')}</div>`;
    }
    html += opt(p.id, p);
  });
  const t = q.trim();
  if (t && !list('project').some(p => low(p.name) === low(t))) {
    items.push('+');
    html += `<div class="ppo ppnew" role="option" data-pp="+">+ Crea il progetto «${esc(t)}»</div>`;
  }
  if (!items.length) html += '<div class="ppg">Nessun progetto trovato</div>';
  $('#pplist').innerHTML = html;
  ppCur.items = items;
  ppCur.i = Math.max(0, words.length ? 0 : items.indexOf(cur));
  ppMark(true);
}
function ppMark(center) {
  const os = ppCur.pan.querySelectorAll('.ppo');
  os.forEach((o, i) => o.classList.toggle('on', i === ppCur.i));
  const o = os[ppCur.i];
  if (o) o.scrollIntoView({ block: center ? 'center' : 'nearest' });
}
function ppChoose(id) {
  if (!ppCur) return;
  const w = ppCur.wrap;
  if (id === '+') {
    const n = $('#ppq').value.trim();
    if (!n) return;
    id = uid('p');
    put({ id, kind: 'project', name: n, code: '', ambito: 'lavoro', color: PAL[list('project').length % PAL.length] });
    status('Progetto «' + n + '» creato.');
  }
  ppClose();
  if (w.closest('.tktop')) tkDraft.p = id;
  const live = document.body.contains(w) ? w : w.closest('.tktop') ? $('.tktop .pp') : null;
  ppSet(live, id);
  {
    const fz = live && live.closest('.edproj') && $('#edfase');
    if (fz) fz.innerHTML = faseSel(id, { at: +fz.dataset.t, fields: {} });
  }
  const b = live && live.querySelector('.ppb');
  b && b.focus();
}
function ppClose() {
  if (ppCur) {
    ppCur.pan.remove();
    ppCur = null;
  }
}
document.addEventListener('pointerdown', ev => {
  if (!ppCur) return;
  const o = ev.target.closest('.ppo');
  if (o) {
    ev.preventDefault();
    ppChoose(o.dataset.pp);
    return;
  }
  if (!ev.target.closest('#pppanel,.pp')) ppClose();
});
window.addEventListener('resize', () => ppPlace());
document.addEventListener(
  'scroll',
  ev => {
    if (ppCur && !ev.target.closest?.('#pppanel')) ppPlace();
  },
  true
);

// colore dei blocchi: per progetto (colore del progetto), committente, ambito o primo tag
const CBY = [
  ['progetto', 'Progetto'],
  ['committente', 'Committente'],
  ['ambito', 'Ambito'],
  ['tag', 'Tag']
];
const CPAL = [
  '#2f6fde',
  '#d9480f',
  '#2b8a3e',
  '#ae3ec9',
  '#0c8599',
  '#c92a2a',
  '#5c940d',
  '#1864ab',
  '#e67700',
  '#7048e8',
  '#c2255c',
  '#087f5b',
  '#9c36b5',
  '#364fc7',
  '#a61e4d',
  '#5f3dc4'
];
const NOC = '#8a8a84';
const autoColor = n => {
  let h = 0;
  for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return CPAL[h % CPAL.length];
};
const cgroup = x => gby(x, tk.color);
function editGroupColor(by, k) {
  const cs = sett().colors || { client: {}, ambito: {}, tag: {} },
    key = { committente: 'client', ambito: 'ambito', tag: 'tag' }[by],
    cur =
      (cs[key] || {})[k] ||
      cgroup(
        by === 'tag'
          ? { e: { tags: [k] }, project: '' }
          : by === 'ambito'
            ? { amb: k, project: '' }
            : { project: Object.values(docs).find(p => p.kind === 'project' && p.client === k)?.id || '' }
      ).color;
  modal(
    `<h2>Colore: ${esc(by === 'tag' ? '#' + k : k)}</h2><p class="small mute" style="margin:0">Vale su tutti i dispositivi (è scritto in aika.md).</p><div class="tints">${CPAL.map(c => `<button type="button" class="${c === cur ? 'on' : ''}" style="--sw:${c}" data-a="gcol" data-v="${c}" aria-label="${c}"></button>`).join('')}<label>Altro<input type="color" name="c" value="${esc(cur)}"></label></div>
   <div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button>${(cs[key] || {})[k] ? '<button type="button" class="link" data-a="gcol" data-v="">Torna al colore automatico</button>' : ''}</div>`,
    f => {
      const st = sett(),
        c = { client: {}, ambito: {}, tag: {}, ...(st.colors || {}) };
      c[key] = { ...c[key] };
      if (f.c) c[key][k] = f.c;
      else delete c[key][k];
      put({ ...st, colors: c });
    }
  );
  $('#box').dataset.gk = JSON.stringify([by, k]);
}
function tkTop() {
  if (aligning)
    return `<section class="tktop tkalign" aria-busy="true"><span class="spin"></span><span><b>Controllo il tempo in corso…</b><span class="small mute"> sugli altri dispositivi potrebbe essere cambiato</span></span></section>`;
  const r = running();
  if (!r) rpop = false;
  const side = `<div class="tkside"><button type="button" class="iconb" data-a="new" title="Aggiungi tempo a posteriori" aria-label="Aggiungi tempo a posteriori">${svgi(I_PLUS)}</button><button type="button" class="iconb" data-a="newnote" title="Appunto senza orario" aria-label="Appunto senza orario">${svgi(I_NOTE)}</button><button type="button" class="iconb" data-a="phnew" title="Segnaposto: tempo non lavorativo, senza progetto (non conta nelle ore)" aria-label="Segnaposto non lavorativo">${svgi('<rect x="4" y="5" width="16" height="14" rx="2" stroke-dasharray="3 2.5"/><path d="M8 15l8-6"/>')}</button></div>`;
  if (r) {
    const p = proj(r.project),
      sl = sph(r) === 'lavoro' && inSlot(Date.now());
    return `<section class="tktop on"><button type="button" class="tkwhat" data-a="edit" data-id="${esc(r.id)}"><b>${esc(r.title || 'Senza titolo')}</b><span class="pj" style="--c:${esc(p.color)}">${esc(p.name)}${p.client ? `<i> • ${esc(p.client)}</i>` : ''}</span></button>
     <span class="tkpopw"><button type="button" class="tktime" id="elapsed" data-a="rpop" title="Cambia l’orario di inizio" aria-expanded="${rpop}">0:00:00</button>${rpop ? rPop(r) : ''}</span><button type="button" class="playb stop" data-a="stop" aria-label="Ferma il tempo" title="Ferma"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/></svg></button>${side}
     ${sl ? `<p class="tkwarn">Stai lavorando nella fascia protetta “${esc(sl.s.name)}”.</p>` : ''}</section>`;
  }
  return `<form class="tktop" data-f="start"><input name="t" class="tkin" list="tkrec" value="${esc(tkDraft.t)}" placeholder="Su cosa stai lavorando?" aria-label="Attività" autocomplete="off">
   <span class="tkproj" title="Progetto">${svgi(I_FOLD)}${projPick(tkDraft.p)}</span>
   <span class="tktime mute">0:00:00</span><button class="playb" aria-label="Avvia il tempo" title="Avvia"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6.5v11l9-5.5z" fill="currentColor"/></svg></button>${side}
   <datalist id="tkrec">${[...recent().keys()].map(t => `<option value="${esc(t)}">`).join('')}</datalist></form>`;
}

function tkBar(ds, tot, base) {
  const a = ds[0],
    b = ds[ds.length - 1],
    td = dkey(Date.now()),
    cur = ds.some(t => dkey(t) === td),
    w = tk.mode === 'week',
    nar = window.innerWidth < 600;
  const lbl = w
    ? fday(a, { day: 'numeric', month: 'short' }) + ' – ' + fday(b, { day: 'numeric', month: 'short', year: nar ? undefined : 'numeric' })
    : fday(
        a,
        nar ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
      );
  const ck = w ? (cur ? td : '') : day,
    c = ck && closeOf(ck);
  const segb = (act, v, on, l, ic) =>
    `<button type="button" class="${on ? 'on' : ''}" data-a="${act}" data-v="${v}" aria-pressed="${on}" title="${l}">${ic ? svgi(ic) : ''}<span>${l}</span></button>`;
  return `<div class="tkbar"><div class="tknav ctl"><button type="button" class="ghost" data-a="tkprev" aria-label="${w ? 'Settimana' : 'Giorno'} precedente">‹</button><button type="button" class="tkdate" data-a="tkpick">${svgi(I_CAL)}<span>${esc(lbl)}</span></button><input type="date" id="dpick" class="vh" value="${day}" tabindex="-1" aria-label="Vai alla data"><button type="button" class="ghost" data-a="tknext" aria-label="${w ? 'Settimana' : 'Giorno'} successivo">›</button></div>${cur ? '' : '<button type="button" class="ghost ctlb" data-a="dtoday">Oggi</button>'}
   <div class="tktot"><span>${nar ? 'Totale' : w ? 'Totale settimana' : 'Totale giorno'}</span><b${base != null ? ` data-base="${base}" data-fmt="tot"` : ''}>${ftot(tot)}</b></div>
   <div class="tkctl">
    <div class="seg ctl" role="group" aria-label="Periodo">${segb('tkmodeset', 'day', !w, 'Giorno')}${segb('tkmodeset', 'week', w, 'Settimana')}</div>
    <div class="seg ctl" role="group" aria-label="Vista">${segb('tktab', 'cal', tk.tab === 'cal', 'Calendario', '<rect x="4" y="5.5" width="16" height="14" rx="1.5"/><path d="M4 9.5h16M9.5 9.5v10M14.5 9.5v10"/>')}${segb('tktab', 'list', tk.tab === 'list', 'Elenco', '<path d="M9 7h11M9 12h11M9 17h11M4.5 7h1M4.5 12h1M4.5 17h1"/>')}</div>
    <label class="tkcby ctl" title="Colora i blocchi per">${svgi('<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><circle cx="12" cy="16" r="3"/>')}<select id="tkcby" aria-label="Colora i blocchi per">${CBY.map(([v, l]) => `<option value="${v}"${tk.color === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    ${ck ? `<button type="button" class="ghost ctlb tkclose${c ? ' done' : ''}" data-a="closeday" data-d="${ck}" title="${c ? 'Giornata chiusa: rileggi o modifica' : 'Chiudi la giornata'}">${svgi(c ? '<path d="M5 12.5l4.5 4.5L19 7.5"/>' : '<path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5A6.5 6.5 0 0 1 12 3.5z"/>')}<span>${c ? 'Chiusa' : 'Chiudi la giornata'}</span></button>` : ''}
   </div></div>`;
}
// striscia dei progetti del periodo, larga quanto il tempo di ciascuno
function tkStrip(ss) {
  const by = new Map();
  ss.forEach(x => {
    const g = cgroup(x),
      o = by.get(g.k) || { g, ms: 0 };
    o.ms += x.ms;
    by.set(g.k, o);
  });
  const tot = [...by.values()].reduce((s, v) => s + v.ms, 0);
  if (!tot) return '';
  return `<div class="tkstrip">${[...by.values()]
    .sort((p, q) => q.ms - p.ms)
    .map(
      ({ g, ms }) =>
        `<button type="button" style="flex:${Math.max(ms / tot, 0.04)} 1 0;--c:${esc(g.color)}" ${g.by === 'progetto' ? (g.k ? `data-a="dfproj" data-id="${esc(g.k)}"` : '') : g.k ? `data-a="tkcol" data-by="${g.by}" data-k="${esc(g.k)}"` : ''} title="${esc(g.label)}${g.sub ? ' • ' + esc(g.sub) : ''}: ${fdur(ms)}${g.by !== 'progetto' && g.k ? ' — tocca per cambiare colore' : ''}"><span>${esc(g.label)}${g.sub ? `<i> • ${esc(g.sub)}</i>` : ''} <i>${fdur(ms)}</i></span></button>`
    )
    .join('')}</div>`;
}

function tkGrid(ds) {
  const now = Date.now(),
    td = dkey(now),
    r = running();
  const head = ds
    .map(t => {
      const k = dkey(t),
        t1 = addDays(t, 1),
        ms = segs().reduce((s, x) => s + inSpan(x, t, t1, now), 0),
        d = new Date(t),
        runs = r && r.start >= t && r.start < t1;
      return `<button type="button" class="tkdh${k === td ? ' td' : ''}" data-a="tkday" data-d="${k}" title="${esc(fday(t, { weekday: 'long', day: 'numeric', month: 'long' }))}"><span class="n">${d.getDate()}</span><span class="w"><b>${esc(d.toLocaleDateString('it-IT', { weekday: 'short' }))}${closeOf(k) ? ' ✓' : ''}</b><small${runs ? ` data-base="${ms - inSpan(r, t, t1, now)}"` : ''}>${clock(ms)}</small></span></button>`;
    })
    .join('');
  const cols = ds.map(t => {
    const k = dkey(t),
      t1 = addDays(t, 1),
      y = v => ((v - t) / H) * PXH;
    const ss = [...segs(), ...phs()]
      .filter(x => x.start < t1 && (x.end || now) > t)
      .map(x => ({ ...x, a: Math.max(x.start, t), b: Math.min(x.end || now, t1) }));
    const ps = plans()
      .filter(p => p.date === k && !(p.e.sessions || []).length)
      .map(p => ({ ...p, a: p.at, b: Math.min(t1, p.at + p.hours * H), plan: 1 }));
    const bl = [...ps, ...ss].sort((p, q) => p.a - q.a || q.b - p.b);
    bl.forEach(x => (x.bv = Math.max(x.b, x.a + 60000)));
    // corsie: solo i blocchi che si sovrappongono si dividono la colonna
    let cl = [],
      end = 0;
    const lay = () => {
      const ends = [];
      cl.forEach(x => {
        let i = ends.findIndex(e => e <= x.a);
        if (i < 0) {
          i = ends.length;
          ends.push(0);
        }
        ends[i] = x.bv;
        x.lane = i;
      });
      cl.forEach(x => (x.L = ends.length));
      cl = [];
    };
    bl.forEach(x => {
      if (cl.length && x.a >= end) lay();
      cl.push(x);
      end = Math.max(end, x.bv);
    });
    lay();
    // altezza minima 22px, ma mai oltre l'inizio del blocco seguente nella stessa corsia: blocchi consecutivi si impilano senza sovrapporsi
    bl.forEach(x => {
      const nx = bl.filter(o => o !== x && o.lane === x.lane && o.L === x.L && o.a >= x.b).reduce((m, o) => Math.min(m, o.a), Infinity);
      x.hmax = nx < Infinity ? Math.max(6, y(nx) - y(x.a) - 1) : Infinity;
    });
    const blocks = bl
      .map(x => {
        if (x.ph) {
          const top = y(x.a),
            h = Math.max(Math.min(22, x.hmax), y(x.b) - top);
          return `<div class="tb ph${h < 16 ? ' xxs' : h < 40 ? ' xs' : h < 80 ? ' sm' : ''}" data-a="edit" data-id="${esc(x.id)}" data-i="${x.i}" style="top:${top}px;height:${h}px;left:calc(${x.lane} * 100% / ${x.L});width:calc(100% / ${x.L} - 3px)" title="${esc((x.title || 'Segnaposto') + ' · ' + hm(x.start) + '–' + hm(x.end) + ' · non conta nelle ore')}"><b>${esc(x.title || 'Segnaposto')}</b><span class="du">${clock(x.end - x.start)}</span><i class="rs" title="Trascina per cambiare la fine"></i></div>`;
        }
        const p = proj(x.project),
          gc = cgroup(x).color,
          top = y(x.a),
          h = Math.max(Math.min(22, x.hmax), y(x.b) - top),
          run = !x.plan && x.end === null,
          full = x.plan ? 0 : (x.end || now) - x.start;
        return `<div class="tb${x.plan ? ' plan' : ''}${run ? ' run' : ''}${h < 16 ? ' xxs' : h < 40 ? ' xs' : h < 80 ? ' sm' : ''}" data-a="edit" data-id="${esc(x.id)}" data-i="${x.plan ? '' : x.i}" style="top:${top}px;height:${h}px;left:calc(${x.lane} * 100% / ${x.L});width:calc(100% / ${x.L} - 3px);--c:${esc(gc)}" title="${esc((x.title || p.name) + ' · ' + (x.plan ? 'previste ' + fdur(x.hours * H) : hm(x.start) + '–' + (x.end ? hm(x.end) : 'in corso')))}">
       <b>${!x.plan && x.e.vault && x.e.author && x.e.author !== mySigla(x.e) ? authorChip(x.e) : ''}${esc(x.title || (x.plan ? 'Pianificato' : p.name))}</b><span class="pj">${esc(p.name)}${p.client ? `<i> • ${esc(p.client)}</i>` : ''}</span>
       <span class="du"${run ? ' data-clock="1"' : ''}>${x.plan ? 'previste ' + fdur(x.hours * H) : clock(full)}</span>${!x.plan && x.e.note ? '<em class="nn" title="Ha appunti"></em>' : ''}${!x.plan && !run ? '<i class="rs" title="Trascina per cambiare la fine"></i>' : ''}</div>`;
      })
      .join('');
    const nts = notes()
      .filter(e => isLoose(e) && dkey(e.at) === k)
      .map(e => {
        const tt = e.title || (e.note || '').split('\n')[0].slice(0, 60) || 'Appunto';
        return `<button type="button" class="tn" data-a="edit" data-id="${esc(e.id)}" style="top:${y(e.at) - 9}px;--c:${esc(cgroup(e).color)}" title="Appunto delle ${hm(e.at)}: ${esc(tt)}"><i></i><span>${esc(tt)}</span></button>`;
      })
      .join('');
    return `<div class="tkcol${k === td ? ' td' : ''}" data-d="${k}" data-t0="${t}">${blocks}${nts}${k === td ? `<div class="tknow" style="top:${y(now)}px"></div>` : ''}</div>`;
  });
  const hours = [...Array(24)].map((_, h) => `<span style="top:${h * PXH}px">${h ? pad(h) + ':00' : ''}</span>`).join('');
  return `<div class="tkscroll" id="tkscroll"><div class="tkgrid" style="--n:${ds.length}"><div class="tkhead"><div class="tkcorner"></div>${head}</div>
   <div class="tkbody" style="height:${24 * PXH}px;--px:${PXH}px"><div class="tkrail">${hours}</div>${cols.join('')}</div></div></div>`;
}

function tkRow(e, k) {
  const p = proj(e.project),
    run = (e.sessions || []).some(s => !s[1]),
    d = (e.sessions || []).filter(([a]) => dkey(a) === k).reduce((s, [a, b]) => s + ((b || Date.now()) - a), 0);
  return `<div class="entry" data-a="edit" data-id="${esc(e.id)}" tabindex="0">
   <div class="t">${(e.sessions || []).length || e.planned ? spanTxt(e, k).split(', ').join('<br>') : `<span class="ndot" style="--c:${esc(proj(e.project).color)}" title="Appunto senza orario"></span>${hm(e.at)}`}</div>
   <div><div class="ti">${authorChip(e)}${esc(e.title || 'Senza titolo')}${e.planned ? ` <span class="small mute">· previste ${fdur(e.planned * H)}</span>` : ''}</div>${pchip(p)}${p.client ? `<span class="small mute"> • ${esc(p.client)}</span>` : ''}${ambChip(e)}${tagChips(e)}${e.note ? `<div class="note clip">${rnote(e.note, e)}</div>` : ''}</div>
   <div class="d"><span${run ? ' data-run="1"' : ''}>${(e.sessions || []).length ? clock(d) : ''}</span>${run ? '' : `<button type="button" class="ghost res" data-a="resume" data-id="${esc(e.id)}" aria-label="Riprendi il tempo" title="Riprendi">▶</button>`}</div></div>`;
}
function tkList(ds) {
  const now = Date.now(),
    first = e => {
      const s = e.sessions || [];
      return s.length ? s[0][0] : e.at;
    };
  const out = ds
    .slice()
    .reverse()
    .map(t => {
      const k = dkey(t),
        t1 = addDays(t, 1);
      const es = notes()
        .filter(e => !isClose(e) && ((e.sessions || []).some(([a]) => dkey(a) === k) || (!(e.sessions || []).length && dkey(e.at) === k)))
        .sort((a, b) => first(b) - first(a));
      if (!es.length) return '';
      const ms = segs().reduce((s, x) => s + inSpan(x, t, t1, now), 0),
        c = closeOf(k);
      return `<section class="tkday"><h3><span>${esc(fday(t, { weekday: 'long', day: 'numeric', month: 'long' }))}</span><span>${clock(ms)}</span></h3>${es.map(e => tkRow(e, k)).join('')}${c ? `<div class="entry" data-a="closeday" data-d="${k}" tabindex="0"><div class="t">${hm(c.at)}</div><div><div class="ti">Chiusura della giornata</div><div class="note clip">${rnote(c.note)}</div></div><div></div></div>` : ''}</section>`;
    })
    .join('');
  return out || '<div class="empty">Nessuna entry in questo periodo.</div>';
}

function vTracker() {
  const ds = tkDays(),
    now = Date.now(),
    a = ds[0],
    b = addDays(ds[ds.length - 1], 1),
    r = running();
  const ss = segs()
      .filter(x => x.start < b && (x.end || now) > a)
      .map(x => ({ ...x, ms: inSpan(x, a, b, now) })),
    tot = ss.reduce((s, x) => s + x.ms, 0);
  const base = r && r.start >= a && r.start < b ? tot - inSpan(r, a, b, now) : null;
  return `<div class="tkstick">${tkTop()}${tkBar(ds, tot, base)}${tk.tab === 'list' ? '' : tkStrip(ss)}</div>${tk.tab === 'list' ? tkStrip(ss) : ''}${tk.tab === 'list' ? tkList(ds) : tkGrid(ds)}`;
}

function closeDay(k, pre) {
  const c = closeOf(k);
  modal(
    `<h2>Chiudi la giornata</h2><p class="small mute" style="margin:0">${esc(fday(fromKey(k), { weekday: 'long', day: 'numeric', month: 'long' }))}</p>${mdBar()}<textarea name="c" id="nt" data-id="${esc(c ? c.id : 'chiusura-' + k)}" style="min-height:160px" placeholder="Cosa lascio in sospeso, cosa riprendo domani, cosa è andato bene. Anche qui puoi usare [[temi]] e #tag.">${esc(pre != null ? pre : c && c.note)}</textarea>
   <div class="row"><button>${c ? 'Aggiorna' : 'Chiudi la giornata'}</button><button type="button" class="ghost" data-a="close">Annulla</button>${c ? `<span class="small mute">Chiusa alle ${hm(c.at)}</span>` : ''}</div>`,
    f => {
      const txt = (f.c || '').trim(),
        now = Date.now();
      nbForget('chiusura-' + k);
      if (c) {
        if (txt) put({ ...c, note: txt });
        else del(c.id);
      } else if (txt) {
        const t = k === dkey(now) ? now : at(fromKey(k), '20:00');
        put({
          id: newId(t),
          kind: 'entry',
          at: t,
          sessions: [],
          title: 'Chiusura della giornata',
          project: '',
          tags: [],
          note: txt,
          tipo: 'chiusura'
        });
      }
    }
  );
}

// posizione iniziale del calendario: dalla prima attività del periodo, o da poco prima di adesso
// calendario del tracker alto quanto lo spazio sotto la barra fissa, così le intestazioni dei giorni restano visibili
function fitTk() {
  const st = document.querySelector('.tkstick'),
    sc = $('#tkscroll');
  if (!st || !sc) return;
  if (getComputedStyle(st).position !== 'sticky') {
    sc.style.maxHeight = '';
    return;
  }
  const top = sc.getBoundingClientRect().top + scrollY - st.getBoundingClientRect().top - scrollY;
  sc.style.maxHeight = Math.max(320, innerHeight - top - 16) + 'px';
}
addEventListener('resize', () => fitTk());
function tkScrollTo(sc) {
  const ds = tkDays(),
    now = Date.now(),
    a = ds[0],
    b = addDays(ds[ds.length - 1], 1);
  let h = 24;
  segs().forEach(x => {
    if (x.start < b && (x.end || now) > a) {
      const d0 = fromKey(dkey(Math.max(x.start, a)));
      h = Math.min(h, (Math.max(x.start, a) - d0) / H);
    }
  });
  if (h === 24) h = 8;
  const tdc = ds.findIndex(t => dkey(t) === dkey(now));
  if (tdc >= 0) {
    const hn = (now - fromKey(dkey(now))) / H;
    if (hn - h > (sc.clientHeight - 60) / PXH) h = hn - 4;
  }
  sc.scrollTop = Math.max(0, (Math.floor(h) - 0.4) * PXH);
  const c = sc.querySelector('.tkcol.td');
  if (c && sc.scrollWidth > sc.clientWidth) sc.scrollLeft = Math.max(0, c.offsetLeft - 56);
}

/* trascinare nel calendario: spostare un blocco (anche su un altro giorno), allungarlo o accorciarlo, disegnarne uno nuovo.
   Col mouse si trascina subito; col dito o col pennino si tiene premuto un attimo. */
let drag = null,
  dragEnd = 0;
const HOLD = 550,
  DEAD = 12; // col dito: pressione lunga per prendere un blocco, poi almeno 12 px di spostamento
// dopo uno spostamento o un allungamento: avviso in basso con «Annulla» per qualche secondo
let undoPrev = null,
  undoT = 0;
function undoToast(msg, prev) {
  undoPrev = prev;
  let el = $('#undot');
  if (!el) {
    el = document.createElement('div');
    el.id = 'undot';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.innerHTML = `<span>${esc(msg)}</span><button type="button" data-a="undo">Annulla</button>`;
  el.hidden = false;
  clearTimeout(undoT);
  undoT = setTimeout(() => {
    el.hidden = true;
    undoPrev = null;
  }, 7000);
}
const SNAP = 5 * 60000,
  snap = (t, s) => Math.round(t / (s || SNAP)) * (s || SNAP);
const colT = (col, y) => +col.dataset.t0 + ((y - col.getBoundingClientRect().top) / PXH) * H;
document.addEventListener('pointerdown', ev => {
  if (view !== 'tracker' || tk.tab !== 'cal' || ev.button > 0 || drag) return;
  const col = ev.target.closest('.tkcol');
  if (!col || ev.target.closest('.tn')) return;
  const blk = ev.target.closest('.tb');
  if (blk) {
    if (blk.classList.contains('plan') || blk.dataset.i === '') return;
    const e = docs[blk.dataset.id],
      i = +blk.dataset.i,
      s = e && (e.sessions || [])[i];
    if (!s) return;
    const kind = ev.target.closest('.rs') ? 'resize' : 'move';
    if (kind === 'resize' && !s[1]) return;
    drag = {
      kind,
      id: e.id,
      i,
      s0: s[0],
      s1: s[1],
      x0: ev.clientX,
      y0: ev.clientY,
      el: blk,
      col,
      top0: parseFloat(blk.style.top),
      h0: parseFloat(blk.style.height),
      touch: ev.pointerType !== 'mouse',
      live: false
    };
    if (!drag.touch) {
      if (kind === 'resize') {
        drag.live = true;
        blk.classList.add('drag');
        ev.preventDefault();
      }
    } else
      drag.timer = setTimeout(() => {
        if (drag && !drag.live) {
          drag.live = true;
          blk.classList.add('drag');
          buzz(25);
        }
      }, HOLD);
    return;
  }
  drag = {
    kind: 'new',
    col,
    x0: ev.clientX,
    y0: ev.clientY,
    a: snap(colT(col, ev.clientY), 15 * 60000),
    touch: ev.pointerType !== 'mouse',
    live: false
  };
});
document.addEventListener('pointermove', ev => {
  const d = drag;
  if (!d) return;
  const dx = ev.clientX - d.x0,
    dy = ev.clientY - d.y0;
  if (!d.live) {
    if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
    if (d.touch) {
      clearTimeout(d.timer);
      drag = null;
      return;
    }
    d.live = true;
    if (d.el) d.el.classList.add('drag');
  }
  ev.preventDefault();
  // col dito, dopo la pressione lunga, serve uno spostamento deciso prima di cambiare qualcosa (un tremolio non sposta)
  if (d.touch && !d.moved) {
    if (Math.abs(dx) < DEAD && Math.abs(dy) < DEAD) return;
    d.moved = true;
  }
  const dt = (dy / PXH) * H;
  if (d.kind === 'move') {
    const cols = [...document.querySelectorAll('.tkcol')],
      c0 = cols.indexOf(d.col);
    let ci = cols.findIndex(c => {
      const r = c.getBoundingClientRect();
      return ev.clientX >= r.left && ev.clientX < r.right;
    });
    if (ci < 0) ci = c0 + (d.dd || 0);
    d.dd = ci - c0;
    const sh = snap(dt);
    d.na = addDays(d.s0, d.dd) + sh;
    d.nb = d.s1 ? addDays(d.s1, d.dd) + sh : null;
    if (d.el.parentNode !== cols[ci]) cols[ci].appendChild(d.el);
    d.el.style.top = d.top0 + (sh / H) * PXH + 'px';
    d.el.querySelector('.du').textContent = hm(d.na) + ' – ' + (d.nb ? hm(d.nb) : '…');
  } else if (d.kind === 'resize') {
    d.nb = Math.max(d.s0 + SNAP, snap(d.s1 + dt));
    d.el.style.height = Math.max(22, d.h0 + ((d.nb - d.s1) / H) * PXH) + 'px';
    d.el.querySelector('.du').textContent = hm(d.s0) + ' – ' + hm(d.nb) + ' · ' + clock(d.nb - d.s0);
  } else {
    const t = snap(colT(d.col, ev.clientY), 15 * 60000);
    d.lo = Math.min(d.a, t);
    d.hi = Math.max(d.a, t);
    if (d.hi - d.lo < 15 * 60000) d.hi = d.lo + 15 * 60000;
    if (!d.g) {
      d.g = document.createElement('div');
      d.g.className = 'tb ghost';
      d.col.appendChild(d.g);
    }
    const t0 = +d.col.dataset.t0;
    Object.assign(d.g.style, {
      top: ((d.lo - t0) / H) * PXH + 'px',
      height: ((d.hi - d.lo) / H) * PXH + 'px',
      left: 0,
      width: 'calc(100% - 3px)'
    });
    d.g.innerHTML = `<span class="du">${hm(d.lo)} – ${hm(d.hi)}</span>`;
  }
});
// il blocco dello scorrimento durante un trascinamento si attiva solo quando il dito è su un calendario: un ascoltatore
// touchmove non passivo sempre attivo costringe Chrome a gestire ogni scorrimento sul thread principale (scatti sul telefono)
const tmBlock = ev => {
  if ((drag && drag.live) || (typeof pdrag !== 'undefined' && pdrag && pdrag.live)) ev.preventDefault();
};
let tmOn = false;
const tmGuard = on => {
  if (on === tmOn) return;
  tmOn = on;
  if (on) document.addEventListener('touchmove', tmBlock, { passive: false });
  else document.removeEventListener('touchmove', tmBlock, { passive: false });
};
document.addEventListener(
  'pointerdown',
  ev => {
    if (ev.pointerType === 'touch' && ev.target.closest && ev.target.closest('.tkcol .tb,.pbody .pbar')) tmGuard(true);
  },
  true
);
['pointerup', 'pointercancel'].forEach(t =>
  document.addEventListener(
    t,
    () => {
      if (tmOn)
        setTimeout(() => {
          if (!drag && !(typeof pdrag !== 'undefined' && pdrag)) tmGuard(false);
        }, 0);
    },
    true
  )
);
document.addEventListener('contextmenu', ev => {
  if ((drag && drag.live) || (typeof pdrag !== 'undefined' && pdrag && pdrag.live)) ev.preventDefault();
});
document.addEventListener('pointerup', () => {
  const d = drag;
  if (!d) return;
  drag = null;
  clearTimeout(d.timer);
  if (!d.live) {
    if (d.kind === 'new') {
      dragEnd = Date.now();
      editEntry(null, true, { start: d.a, end: d.a + 30 * 60000 });
    }
    return;
  }
  dragEnd = Date.now();
  if (d.kind === 'new') {
    d.g && d.g.remove();
    editEntry(null, true, { start: d.lo, end: d.hi });
    return;
  }
  const e = docs[d.id];
  if (!e || (d.touch && !d.moved)) {
    render();
    return;
  }
  const na = d.kind === 'move' ? d.na : d.s0,
    nb = d.kind === 'move' ? d.nb : d.nb;
  if (na == null || (na === d.s0 && nb === d.s1)) {
    render();
    return;
  }
  const ss = e.sessions.map((s, j) => (j === d.i ? [na, s[1] ? nb : null] : s));
  put({
    ...e,
    sessions: ss,
    ...(d.i === 0 || Math.floor(e.at / 60000) === Math.floor(d.s0 / 60000) ? { at: Math.min(...ss.map(x => x[0])) } : {})
  });
  undoToast(
    `${d.kind === 'resize' ? 'Nuova fine' : 'Spostato'}: ${hm(na)}–${nb ? hm(nb) : 'in corso'}${dkey(na) !== dkey(d.s0) ? ' di ' + fday(na) : ''}`,
    e
  );
});
document.addEventListener('pointercancel', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  clearTimeout(d.timer);
  if (d.live) {
    d.g && d.g.remove();
    render();
  }
});
// dopo un trascinamento il clic non apre la entry
document.addEventListener(
  'click',
  ev => {
    if (Date.now() - dragEnd < 350 && ev.target.closest('.tkcol')) {
      ev.stopPropagation();
      ev.preventDefault();
    }
  },
  true
);

/* ---------- PLANNER: timeline per progetti con quattro livelli di zoom, come Toggl Plan ---------- */
const ZOOMS = [
  ['week', 'Settimana', 110],
  ['month', 'Mese', 44],
  ['q', '3 mesi', 15],
  ['year', 'Anno', 4]
];
let pz = (() => {
  let o = {};
  try {
    o = JSON.parse(localStorage.getItem('aika-planner')) || {};
  } catch (e) {}
  return { zoom: ZOOMS.some(z => z[0] === o.zoom) ? o.zoom : 'week' };
})();
const savePz = () => {
  try {
    localStorage.setItem('aika-planner', JSON.stringify(pz));
  } catch (e) {}
};
// giorni dell'intervallo visibile: settimana, ~mese, 13 settimane o anno, sempre da lunedì
function pRange() {
  const d = new Date(fromKey(day));
  let a, n;
  if (pz.zoom === 'week') {
    a = monday(fromKey(day));
    n = 7;
  } else if (pz.zoom === 'month') {
    const m1 = new Date(d.getFullYear(), d.getMonth(), 1).getTime(),
      m2 = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
    a = monday(m1);
    n = Math.round((monday(m2 - 1) + 7 * 864e5 - a) / 864e5);
  } else if (pz.zoom === 'q') {
    a = monday(new Date(d.getFullYear(), d.getMonth(), 1).getTime());
    n = 91;
  } else {
    a = monday(new Date(d.getFullYear(), 0, 1).getTime());
    n = Math.round((monday(new Date(d.getFullYear(), 11, 31).getTime()) + 7 * 864e5 - a) / 864e5);
  }
  const ds = [];
  for (let i = 0, t = a; i < n; i++, t = addDays(t, 1)) ds.push(t);
  return ds;
}
const pShift = s => shiftPer(pz.zoom, s);
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

function vPlanner() {
  const ds = pRange(),
    D = ds.length,
    a = ds[0],
    b = addDays(ds[D - 1], 1),
    now = Date.now(),
    td = dkey(now),
    zw = ZOOMS.find(z => z[0] === pz.zoom)[2];
  const k0 = dkey(a),
    k1 = dkey(ds[D - 1]);
  // pianificazioni che toccano l'intervallo (una barra per entry, anche se dura più giorni)
  const pe = list('entry')
    .filter(e => e.planned > 0 && visible(e))
    .map(e => {
      const s = dkey(e.at),
        u = e.until && e.until >= s ? e.until : s;
      return { e, s, u };
    })
    .filter(x => x.u >= k0 && x.s <= k1);
  const act = new Map();
  segs().forEach(x => {
    if (x.start < b && (x.end || now) > a) act.set(x.project, (act.get(x.project) || 0) + inSpan(x, a, b, now));
  });
  const pl = new Map();
  plans().forEach(p => {
    if (p.date >= k0 && p.date <= k1) pl.set(p.project, (pl.get(p.project) || 0) + p.hours);
  });
  const pids = [...new Set([...pe.map(x => x.e.project), ...(pz.zoom === 'week' || pz.zoom === 'month' ? [...act.keys()] : [])])];
  pids.sort(
    (p, q) => (pl.get(q) || 0) - (pl.get(p) || 0) || (act.get(q) || 0) - (act.get(p) || 0) || proj(p).name.localeCompare(proj(q).name)
  );
  const P = [...pl.values()].reduce((s, v) => s + v, 0),
    A = [...act.values()].reduce((s, v) => s + v, 0) / H;
  const pct = i => (i / D) * 100 + '%';
  // intestazione: mesi sopra, giorni o settimane sotto
  let months = '',
    cells = '';
  for (let i = 0; i < D; i++) {
    const d = new Date(ds[i]);
    if (i === 0 || d.getDate() === 1) {
      let j = i + 1;
      while (j < D && new Date(ds[j]).getDate() !== 1) j++;
      months += `<span style="left:${pct(i)};width:${pct(j - i)}">${(j - i) * zw < 60 ? '' : MESI[d.getMonth()]}${(j - i) * zw < 60 ? '' : pz.zoom === 'year' || i === 0 || d.getMonth() === 0 ? ' ' + d.getFullYear() : ''}</span>`;
    }
    if (pz.zoom === 'week' || pz.zoom === 'month')
      cells += `<span class="${dkey(ds[i]) === td ? 'td' : ''}${d.getDay() % 6 === 0 ? ' we' : ''}" style="left:${pct(i)};width:${pct(1)}">${pz.zoom === 'week' ? `<b>${d.getDate()}</b> ${esc(d.toLocaleDateString('it-IT', { weekday: 'short' }))}` : d.getDate()}</span>`;
    else if (d.getDay() === 1 && (pz.zoom === 'q' || d.getDate() <= 7))
      cells += `<span style="left:${pct(i)};width:${pct(pz.zoom === 'q' ? 7 : Math.min(D - i, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate() + 1))}">${pz.zoom === 'q' ? d.getDate() + ' ' + MESI[d.getMonth()] : ''}</span>`;
  }
  // sfondo: fine settimana, separatori, oggi
  let bg = '';
  for (let i = 0; i < D; i++) {
    const d = new Date(ds[i]);
    if (d.getDay() === 6 && pz.zoom !== 'year') bg += `<i class="we" style="left:${pct(i)};width:${pct(Math.min(2, D - i))}"></i>`;
    if (i && (pz.zoom === 'week' || pz.zoom === 'month' ? true : pz.zoom === 'q' ? d.getDay() === 1 : d.getDate() === 1))
      bg += `<i class="${pz.zoom === 'year' || d.getDate() === 1 ? 'mo' : 'ln'}" style="left:${pct(i)}"></i>`;
  }
  const ti = dayIdx(ds, td);
  if (ti >= 0 && ti < D) bg += `<i class="now" style="left:calc(${pct(ti)} + ${100 / D / 2}%)"></i>`;
  const LH = pz.zoom === 'week' ? 50 : pz.zoom === 'month' ? 44 : 30;
  const rows = pids
    .map(pid => {
      const p = proj(pid),
        bars = pe.filter(x => x.e.project === pid).sort((x, y) => x.s.localeCompare(y.s) || y.u.localeCompare(x.u));
      const ends = [];
      bars.forEach(x => {
        const i0 = Math.max(0, dayIdx(ds, x.s)),
          i1 = Math.min(D - 1, dayIdx(ds, x.u));
        x.i0 = i0;
        x.i1 = i1;
        let l = ends.findIndex(v => v < i0);
        if (l < 0) {
          l = ends.length;
          ends.push(0);
        }
        ends[l] = i1;
        x.l = l;
      });
      const nl = Math.max(1, ends.length);
      const bh = bars
        .map(x => {
          const e = x.e,
            done = edur(e) / H,
            pr = Math.min(1, done / e.planned),
            cutL = dayIdx(ds, x.s) < 0,
            cutR = dayIdx(ds, x.u) >= D,
            run = (e.sessions || []).some(s => !s[1]);
          const lbl = `${esc(e.title || p.name)}`,
            hrs = `${fdur(e.planned * H)}${done > 0 ? ` · fatte ${fdur(done * H)}` : ''}`;
          return `<div class="pbar${cutL ? ' cl' : ''}${cutR ? ' cr' : ''}${run ? ' run' : ''}" data-a="edit" data-id="${esc(e.id)}" style="left:${pct(x.i0)};width:calc(${pct(x.i1 - x.i0 + 1)} - 4px);top:${6 + x.l * LH}px;height:${LH - 8}px;--c:${esc(p.color)};--pr:${pr * 100}%" title="${esc((e.title || p.name) + ' · ' + fday(fromKey(x.s), { day: 'numeric', month: 'short' }) + (x.u !== x.s ? ' – ' + fday(fromKey(x.u), { day: 'numeric', month: 'short' }) : '') + ' · previste ' + fdur(e.planned * H) + (done > 0 ? ' · fatte ' + fdur(done * H) : ''))}">
        <span class="pt">${lbl}</span>${LH >= 38 ? `<span class="ph">${hrs}</span>` : ''}${pz.zoom !== 'year' ? '<i class="prs" title="Trascina per cambiare l’ultimo giorno"></i>' : ''}</div>`;
        })
        .join('');
      const ah = (act.get(pid) || 0) / H,
        ph = pl.get(pid) || 0;
      return `<div class="plr"><div class="plab" style="--c:${esc(p.color)}"><b>${esc(p.name)}</b>${p.client ? `<span>${esc(p.client)}</span>` : ''}<small>${ph ? 'previste ' + fdur(ph * H) : ''}${ph && ah ? ' · ' : ''}${ah ? 'fatte ' + fdur(ah * H) : ''}</small></div>
     <div class="ptrack" data-p="${esc(pid)}" style="height:${nl * LH + 6}px">${bh}</div></div>`;
    })
    .join('');
  const lbl =
    pz.zoom === 'week'
      ? fday(a, { day: 'numeric', month: 'short' }) + ' – ' + fday(ds[D - 1], { day: 'numeric', month: 'short', year: 'numeric' })
      : pz.zoom === 'month'
        ? new Date(fromKey(day)).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
        : pz.zoom === 'q'
          ? MESI[new Date(a + 7 * 864e5).getMonth()] + ' – ' + fday(ds[D - 1], { month: 'short', year: 'numeric' })
          : String(new Date(fromKey(day)).getFullYear());
  const cur = a <= now && now < b;
  return `<div class="tkbar pbarr"><div class="tknav"><button type="button" class="ghost sm" data-a="pprev" aria-label="Indietro">‹</button><button type="button" class="tkdate" data-a="ppick">${svgi(I_CAL)}<span>${esc(lbl)}</span></button><input type="date" id="ppick" class="vh" value="${day}" tabindex="-1" aria-label="Vai alla data"><button type="button" class="ghost sm" data-a="pnext" aria-label="Avanti">›</button>${cur ? '' : '<button type="button" class="ghost sm" data-a="pnow">Oggi</button>'}</div>
   <div class="tktot"><span>Previste</span><b>${fdur(P * H)}</b><span>Fatte</span><b>${fdur(A * H)}</b></div>
   <div class="tkright">${pz.zoom === 'week' ? '<button type="button" class="ghost" data-a="wcopy"><span class="lg">Copia la settimana precedente</span><span class="sh">Copia sett. prec.</span></button>' : ''}<button type="button" data-a="padd" data-d="${cur ? td : dkey(a)}">+ Pianifica</button></div></div>
   <div class="pscroll" id="pscroll"><div class="pgrid" style="--D:${D};--dw:${zw}px">
    <div class="plr phead"><div class="plab pcorner"><span class="small mute">Progetto</span></div><div class="ptrack phd"><div class="pmo">${months}</div><div class="pdy">${cells}</div></div></div>
    <div class="pbody"><div class="pbg">${bg}</div>${rows || `<div class="plr"><div class="plab"></div><div class="ptrack pempty">Nessuna pianificazione in questo periodo. Trascina su una riga o usa “+ Pianifica”.</div></div>`}
     <div class="plr padd"><div class="plab"><select id="paddp" aria-label="Aggiungi una riga di progetto"><option value="">+ Riga di progetto…</option>${projects()
       .filter(p => !p.archived && !pids.includes(p.id))
       .map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`)
       .join('')}</select></div><div class="ptrack" data-p="" style="height:${LH + 6}px"></div></div>
    </div></div></div>
   <div class="pzoom seg" role="group" aria-label="Zoom">${ZOOMS.map(([z, l]) => `<button type="button" class="${pz.zoom === z ? 'on' : ''}" data-a="pzoom" data-v="${z}">${l}</button>`).join('')}</div>
   <p class="small mute">Ogni barra è una entry con ore previste: trascinala per spostarla, tira il bordo destro per allungarla, trascina su una riga vuota per pianificare quei giorni. La parte più scura è il tempo già registrato.</p>`;
}
function pScrollTo(sc) {
  const ds = pRange(),
    i = dayIdx(ds, dkey(Date.now()));
  const g = sc.querySelector('.ptrack.phd');
  if (!g) return;
  if (i >= 0 && i < ds.length && sc.scrollWidth > sc.clientWidth)
    sc.scrollLeft = Math.max(0, g.offsetLeft + (g.offsetWidth * i) / ds.length - sc.clientWidth / 3);
}

/* trascinare nel planner: spostare una barra di giorni, allungarla, disegnarne una nuova su una riga */
let pdrag = null;
const pDayAt = (track, x) => {
  const r = track.getBoundingClientRect(),
    ds = pRange();
  return Math.max(0, Math.min(ds.length - 1, Math.floor(((x - r.left) / r.width) * ds.length)));
};
document.addEventListener('pointerdown', ev => {
  if (view !== 'planner' || ev.button > 0 || pdrag) return;
  const track = ev.target.closest('.pbody .ptrack');
  if (!track) return;
  const bar = ev.target.closest('.pbar'),
    ds = pRange();
  if (bar) {
    const e = docs[bar.dataset.id];
    if (!e) return;
    const kind = ev.target.closest('.prs') ? 'resize' : 'move';
    pdrag = {
      kind,
      e,
      bar,
      track,
      x0: ev.clientX,
      y0: ev.clientY,
      d0: pDayAt(track, ev.clientX),
      l0: bar.style.left,
      w0: bar.style.width,
      touch: ev.pointerType !== 'mouse',
      live: kind === 'resize'
    };
    if (pdrag.touch) {
      pdrag.live = false;
      pdrag.timer = setTimeout(() => {
        if (pdrag && !pdrag.live) {
          pdrag.live = true;
          bar.classList.add('drag');
          buzz(25);
        }
      }, HOLD);
    } else if (kind === 'resize') {
      bar.classList.add('drag');
      ev.preventDefault();
    }
    return;
  }
  pdrag = {
    kind: 'new',
    track,
    pid: track.dataset.p,
    x0: ev.clientX,
    y0: ev.clientY,
    d0: pDayAt(track, ev.clientX),
    touch: ev.pointerType !== 'mouse',
    live: false
  };
});
document.addEventListener('pointermove', ev => {
  const d = pdrag;
  if (!d) return;
  if (!d.live) {
    if (Math.abs(ev.clientX - d.x0) < 5 && Math.abs(ev.clientY - d.y0) < 5) return;
    if (d.touch) {
      clearTimeout(d.timer);
      pdrag = null;
      return;
    }
    d.live = true;
    d.bar && d.bar.classList.add('drag');
  }
  ev.preventDefault();
  if (d.touch && !d.moved) {
    if (Math.abs(ev.clientX - d.x0) < DEAD && Math.abs(ev.clientY - d.y0) < DEAD) return;
    d.moved = true;
  }
  const ds = pRange(),
    D = ds.length,
    di = pDayAt(d.track, ev.clientX);
  d.dd = di - d.d0;
  if (d.kind === 'move') {
    d.bar.style.left = `calc(${d.l0} + ${(d.dd * 100) / D}%)`;
    d.bar.querySelector('.pt').textContent =
      (d.e.title || proj(d.e.project).name) + ' → ' + fday(addDays(fromKey(dkey(d.e.at)), d.dd), { day: 'numeric', month: 'short' });
  } else if (d.kind === 'resize') {
    const s = dkey(d.e.at),
      u = d.e.until && d.e.until >= s ? d.e.until : s,
      nu = dkey(addDays(fromKey(u), d.dd));
    d.nu = nu < s ? s : nu;
    const i0 = Math.max(0, dayIdx(ds, s)),
      i1 = Math.min(D - 1, dayIdx(ds, d.nu));
    d.bar.style.width = `calc(${((i1 - i0 + 1) * 100) / D}% - 4px)`;
    d.bar.querySelector('.pt').textContent =
      (d.e.title || proj(d.e.project).name) + ' → ' + fday(fromKey(d.nu), { day: 'numeric', month: 'short' });
  } else {
    const lo = Math.min(d.d0, di),
      hi = Math.max(d.d0, di);
    d.lo = lo;
    d.hi = hi;
    if (!d.g) {
      d.g = document.createElement('div');
      d.g.className = 'pbar ghost';
      d.track.appendChild(d.g);
    }
    Object.assign(d.g.style, {
      left: (lo * 100) / D + '%',
      width: `calc(${((hi - lo + 1) * 100) / D}% - 4px)`,
      top: '6px',
      height: 'calc(100% - 12px)'
    });
    d.g.textContent =
      fday(ds[lo], { day: 'numeric', month: 'short' }) + (hi > lo ? ' – ' + fday(ds[hi], { day: 'numeric', month: 'short' }) : '');
  }
});
document.addEventListener('pointerup', () => {
  const d = pdrag;
  if (!d) return;
  pdrag = null;
  clearTimeout(d.timer);
  const ds = pRange();
  if (!d.live) {
    if (d.kind === 'new') {
      dragEnd = Date.now();
      editPlan(dkey(ds[d.d0]), { project: d.pid });
    }
    return;
  }
  dragEnd = Date.now();
  if (d.kind === 'new') {
    d.g && d.g.remove();
    editPlan(dkey(ds[d.lo]), { project: d.pid, until: dkey(ds[d.hi]) });
    return;
  }
  const e = docs[d.e.id];
  if (!e || !d.dd) {
    render();
    return;
  }
  if (d.kind === 'move') {
    const at2 = addDays(e.at, d.dd),
      ne = { ...e, at: at2 };
    if (e.until) ne.until = dkey(addDays(fromKey(e.until), d.dd));
    if (
      (e.sessions || []).length &&
      !window.confirm('Questa entry ha già del tempo registrato: sposto solo la pianificazione (il tempo registrato resta dov’è)?')
    ) {
      render();
      return;
    }
    put(ne);
    undoToast('Pianificazione spostata al ' + fday(at2, { day: 'numeric', month: 'long' }), e);
  } else {
    const ne = { ...e };
    if (d.nu === dkey(e.at)) delete ne.until;
    else ne.until = d.nu;
    put(ne);
    undoToast('Fino al ' + fday(fromKey(d.nu), { day: 'numeric', month: 'long' }), e);
  }
});
document.addEventListener('pointercancel', () => {
  if (!pdrag) return;
  const d = pdrag;
  pdrag = null;
  clearTimeout(d.timer);
  if (d.live) {
    d.g && d.g.remove();
    render();
  }
});
document.addEventListener(
  'click',
  ev => {
    if (Date.now() - dragEnd < 350 && ev.target.closest('.pbody')) {
      ev.stopPropagation();
      ev.preventDefault();
    }
  },
  true
);

/* ---------- CONTESTO DEL MOMENTO ---------- */
const mini = (e, lbl) =>
  `<div class="mini" data-a="${view === 'diario' && rdMode ? 'dread' : 'edit'}" data-id="${esc(e.id)}"><span class="small mute">${lbl}</span><span><span style="font-weight:500">${esc(e.title || 'Senza titolo')}</span> ${pchip(proj(e.project))}</span></div>`;
function ctxHtml(k, e) {
  const t0 = e ? e.start : fromKey(k) + 864e5 - 1,
    w = monday(t0),
    all = notes().filter(x => !isClose(x));
  const same = all.filter(x => dkey(x.start) === k && (!e || x.id !== e.id));
  const wth = new Map();
  all
    .filter(x => x.start >= w && x.start < addDays(w, 7))
    .forEach(x => thOf(x).forEach((l, kk) => wth.set(kk, { l, n: (wth.get(kk)?.n || 0) + 1 })));
  const mine = new Map();
  (e ? [e] : all.filter(x => dkey(x.start) === k)).forEach(x => thOf(x).forEach((l, kk) => mine.set(kk, l)));
  const prev = [...mine]
    .map(([kk, l]) => {
      const p = all.filter(x => x.start < fromKey(k) && thOf(x).has(kk)).pop();
      return p && { l, p };
    })
    .filter(Boolean);
  const near = all.filter(x => Math.abs(x.start - t0) < 3 * 864e5 && dkey(x.start) !== k && (!e || x.id !== e.id)).slice(-6);
  return `<div class="ctx"><div style="font-weight:700">Intorno a questo momento</div>
   ${e ? `<h3>Lo stesso giorno</h3>${same.map(x => mini(x, spanTxt(x, k))).join('') || '<p class="small mute">Nessun’altra entry.</p>'}` : ''}
   ${prev.length ? `<h3>L’ultima volta che ne avevi scritto</h3>${prev.map(o => mini(o.p, esc(o.l) + ' · ' + esc(fday(o.p.start, { day: 'numeric', month: 'short', year: '2-digit' })))).join('')}` : ''}
   <h3>Temi di quella settimana</h3>${
     wth.size
       ? `<div>${[...wth]
           .sort((a, b) => b[1].n - a[1].n)
           .slice(0, 14)
           .map(
             ([kk, v]) =>
               `<button type="button" class="tag" data-a="theme" data-k="${esc(kk)}">${esc(v.l)} <span class="mute">&nbsp;${v.n}</span></button>`
           )
           .join('')}</div>`
       : '<p class="small mute">Nessun tema.</p>'
   }
   ${near.length ? `<h3>Nei giorni vicini</h3>${near.map(x => mini(x, esc(fday(x.start)))).join('')}` : ''}</div>`;
}

/* ---------- DIARIO: tutte le entry, con filtri e viste salvate ---------- */
// periodo condiviso tra le viste: un solo giorno di riferimento (day); ogni vista ne mostra la settimana, il mese o l'anno
function shiftDay(n) {
  day = dkey(addDays(fromKey(day), n));
}
function shiftPer(per, s) {
  const g = new Date(fromKey(day));
  if (per === 'day') shiftDay(s);
  else if (per === 'week') shiftDay(7 * s);
  else if (per === 'month') {
    const t = new Date(g.getFullYear(), g.getMonth() + s, 1),
      last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    day = dkey(new Date(t.getFullYear(), t.getMonth(), Math.min(g.getDate(), last)).getTime());
  } else if (per === 'q') shiftPer('month', 3 * s);
  else if (per === 'year') shiftPer('month', 12 * s);
}
const shift = (t, y, m) => {
  const d = new Date(t);
  return new Date(d.getFullYear() + y, d.getMonth() + m, d.getDate()).getTime();
};
function echo(lbl, c) {
  const es = notes().filter(e => !isClose(e) && Math.abs(e.start - c) < 3.5 * 864e5);
  return `<div><div style="font-weight:700">${lbl}</div><div class="small mute" style="margin-bottom:4px">intorno al ${esc(fday(c, { day: 'numeric', month: 'long', year: 'numeric' }))}</div>${
    es
      .slice(0, 5)
      .map(e => mini(e, esc(fday(e.start))))
      .join('') || '<p class="small mute" style="margin:0">Ancora niente registrato.</p>'
  }</div>`;
}
const DF0 = () => ({ q: '', projects: [], themes: [], ambito: '', per: 'tutto', from: '', to: '', solo: '', fields: [] });
let df = DF0(),
  dview = '',
  dlimit = 60;
const slug = s =>
  low(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'vista';
const views = () => sett().views || [];
const PER = { tutto: 'Sempre', settimana: 'Ultimi 7 giorni', mese: 'Ultimi 30 giorni', anno: 'Ultimo anno', custom: 'Intervallo' };
const SOLO = {
  '': 'Tutte le entry',
  senza: 'Appunti senza orario',
  appunti: 'Con testo',
  todo: 'Con cose da fare',
  tempo: 'Con tempo',
  pianificate: 'Pianificate',
  chiusure: 'Chiusure della giornata'
};
function dRange() {
  const now = Date.now();
  if (df.per === 'settimana') return [addDays(now, -7), Infinity];
  if (df.per === 'mese') return [addDays(now, -30), Infinity];
  if (df.per === 'anno') return [addDays(now, -365), Infinity];
  if (df.per === 'custom') return [df.from ? fromKey(df.from) : -Infinity, df.to ? addDays(fromKey(df.to), 1) : Infinity];
  return [-Infinity, Infinity];
}
const dActive = () =>
  !!(df.q || df.projects.length || df.themes.length || df.ambito || df.per !== 'tutto' || df.solo || (df.fields || []).length);
function dFiltered() {
  const [a, b] = dRange(),
    s = low(df.q);
  return notes()
    .filter(e => {
      if (e.start < a || e.start >= b) return false;
      if (df.projects.length && !df.projects.includes(e.project)) return false;
      if (df.ambito && low(ambitoOf(e)) !== low(df.ambito)) return false;
      if (df.themes.length) {
        const t = thOf(e);
        if (!df.themes.every(k => t.has(k))) return false;
      }
      if ((dFull || df.solo === 'appunti') && !(e.note || '').trim()) return false;
      if (df.solo === 'todo' && !/^\s*[-*+] \[ \] /m.test(e.note || '')) return false;
      if (df.solo === 'tempo' && !(e.sessions || []).length) return false;
      if (df.solo === 'senza' && ((e.sessions || []).length || e.planned || isClose(e))) return false;
      if (df.solo === 'pianificate' && !e.planned) return false;
      if (df.solo === 'chiusure' && !isClose(e)) return false;
      if ((df.fields || []).length && !df.fields.every(x => fmatch(fval(e, x.k), x.v))) return false;
      if (
        s &&
        !((e.title || '') + ' ' + (e.note || '') + ' ' + (e.tags || []).join(' ') + ' ' + proj(e.project).name).toLowerCase().includes(s)
      )
        return false;
      return true;
    })
    .sort((x, y) => y.start - x.start);
}
function vDiario() {
  const sv = views().find(v => slug(v.name) === dview);
  const themes = [...themeIndex().values()].sort((a, b) => b.es.length - a.es.length);
  const chip = (lbl, a, v) =>
    `<button type="button" class="tag on" data-a="${a}" data-v="${esc(v)}" title="Togli il filtro">${lbl} ×</button>`;
  const chips = [
    ...df.projects.map(id => chip(esc(proj(id).name), 'dfrmp', id)),
    ...df.themes.map(k => chip('#' + esc((themeIndex().get(k) || { l: k }).l), 'dfrmt', k)),
    df.ambito ? chip('ambito: ' + esc(df.ambito), 'dfrma', '') : '',
    df.per !== 'tutto' ? chip(esc(df.per === 'custom' ? (df.from || '…') + ' → ' + (df.to || '…') : PER[df.per]), 'dfrmd', '') : '',
    df.solo ? chip(esc(SOLO[df.solo]), 'dfrms', '') : '',
    ...(df.fields || []).map((x, i) => chip(esc((fieldKeys().find(y => y.k === x.k) || { l: x.k }).l) + ': ' + esc(x.v), 'dfrmf', i))
  ].join('');
  return `<div class="dhead"><h1>${sv ? esc(sv.name) : 'Diario'}<span class="mute" id="dcount"></span></h1><div class="dtools"><div class="seg ctl dmode" role="group" aria-label="Modalità del diario"><button type="button" class="${rdMode ? 'on' : ''}" data-a="dmode" data-v="r" aria-pressed="${rdMode}" title="Lettura: toccando una entry si apre in sola lettura">${svgi('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>')}<span>Lettura</span></button><button type="button" class="${rdMode ? '' : 'on'}" data-a="dmode" data-v="m" aria-pressed="${!rdMode}" title="Modifica: toccando il titolo si apre l’editor">${svgi('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>')}<span>Modifica</span></button></div><button type="button" class="dtog${dExp ? ' on' : ''}" data-a="dexp" aria-pressed="${dExp}" title="Esplora: albero delle entry per data o per progetto, con la entry aperta accanto">${svgi('<path d="M4 5h6M4 5v14h6M4 12h6"/><rect x="12" y="3" width="8" height="4" rx="1"/><rect x="12" y="10" width="8" height="4" rx="1"/><rect x="12" y="17" width="8" height="4" rx="1"/>')}<span>Esplora</span></button><button type="button" class="dtog${dFull ? ' on' : ''}" data-a="dfull" aria-pressed="${dFull}" title="Mostra solo le entry che hanno testo, foto o schizzi">${svgi('<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7M9 7h3"/>')}<span>Solo con testo</span></button><button type="button" class="dtog${plumbOn ? ' on' : ''}" data-a="plumb" aria-pressed="${plumbOn}" title="Collegamenti nel testo: progetti, @persone, date, codici, link">${svgi('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>')}<span>Collegamenti</span></button><button type="button" class="dnew" data-a="newnote">${svgi('<path d="M12 5v14M5 12h14"/>')}<span>Appunto</span></button></div></div>
   <div class="dfil">
    <input id="dq" type="search" placeholder="Cerca nel testo, nei titoli, nei tag" value="${esc(df.q)}" aria-label="Cerca">
    <select id="dfp" aria-label="Filtra per progetto"><option value="">+ Progetto</option>${projects()
      .filter(p => !df.projects.includes(p.id))
      .map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`)
      .join('')}</select>
    <select id="dft" aria-label="Filtra per tag o tema"><option value="">+ Tag / tema</option>${themes
      .filter(t => !df.themes.includes(t.k))
      .map(t => `<option value="${esc(t.k)}">${esc(t.l)} (${t.es.length})</option>`)
      .join('')}</select>
    <select id="dfa" aria-label="Filtra per ambito"><option value="">Ogni ambito</option>${knownAmbiti()
      .filter(a => !hidden().has(low(a)))
      .map(a => `<option${low(a) === low(df.ambito) ? ' selected' : ''}>${esc(a)}</option>`)
      .join('')}</select>
    <select id="dfd" aria-label="Periodo">${Object.entries(PER)
      .map(([k, l]) => `<option value="${k}"${k === df.per ? ' selected' : ''}>${l}</option>`)
      .join('')}</select>
    ${df.per === 'custom' ? `<input type="date" id="dff" value="${esc(df.from)}" aria-label="Dal"><input type="date" id="dfu" value="${esc(df.to)}" aria-label="Al">` : ''}
    <select id="dfc" aria-label="Filtra per campo"><option value="">+ Campo</option>${fieldKeys()
      .map(x => `<option value="${esc(x.k)}">${esc(x.l)}</option>`)
      .join('')}</select>
    <select id="dfs" aria-label="Quali entry">${Object.entries(SOLO)
      .map(([k, l]) => `<option value="${k}"${k === df.solo ? ' selected' : ''}>${l}</option>`)
      .join('')}</select>
   </div>
   ${chips ? `<div class="row" style="margin:4px 0 6px">${chips}</div>` : ''}
   <div class="row" style="margin-bottom:14px">${dActive() ? `<button type="button" class="ghost" data-a="dfreset">Azzera filtri</button>` : ''}${dActive() && !sv ? `<button type="button" class="ghost" data-a="dfsave">Salva come vista…</button>` : ''}${sv ? `<button type="button" class="ghost" data-a="dfupd">Aggiorna la vista</button><button type="button" class="ghost" data-a="dfdel">Elimina la vista</button>` : ''}</div>
   ${dExp && !coarseNarrow() ? `<div class="dexp"><nav class="extree" id="extree" aria-label="Esplora"></nav><div class="expane" id="expane">${exId && docs[exId] ? '' : '<div id="dres"></div>'}</div></div>` : dExp ? `<nav class="extree" id="extree" aria-label="Esplora"></nav>` : `<div class="dgrid"><div id="dres"></div><aside id="daside"></aside></div>`}`;
}
function dFillList() {
  const x = exId;
  exId = '';
  try {
    dFill(true);
  } finally {
    exId = x;
  }
}
function dFill(inner) {
  if (dExp && !inner) {
    exFill();
    if (coarseNarrow() || (exId && docs[exId])) return;
  }
  const es = dFiltered(),
    shown = es.slice(0, dlimit),
    by = new Map();
  shown.forEach(e => {
    const k = dkey(e.start);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(e);
  });
  const tot = es.reduce((s, e) => s + edur(e), 0);
  $('#dcount').textContent = `${es.length} entry${tot ? ' · ' + fdur(tot) : ''}`;
  dIds = shown.map(e => e.id);
  $('#dres').innerHTML =
    [...by]
      .map(
        ([
          k,
          list
        ]) => `<section class="dday"><h3><span class="lk" data-a="dfday" data-d="${k}" title="Solo questo giorno">${esc(fday(fromKey(k), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</span></h3>
     ${list
       .map(
         e => `<article class="dent${rdMode ? ' rdable' : ''}"${rdMode ? ` data-a="dread" data-id="${esc(e.id)}"` : ''}><div class="small mute dt">${(e.sessions || []).length || e.planned ? spanTxt(e, k).split(', ').join('<br>') : `<span class="ndot" style="--c:${esc(proj(e.project).color)}" title="Appunto senza orario"></span>${hm(e.at)}`}${(e.sessions || []).length ? '<br><b>' + fdur(edur(e)) + '</b>' : ''}${e.planned ? '<br>prev. ' + fdur(e.planned * H) : ''}</div>
      <div><div class="ti"${rdMode ? '' : ` data-a="edit" data-id="${esc(e.id)}"`}>${isClose(e) ? '<span class="amb">chiusura</span> ' : ''}${esc(e.title || (isClose(e) ? '' : 'Senza titolo'))}</div>
      <div>${authorChip(e)}${e.project ? pchip(proj(e.project)) + phChip(e) : ''}${ambChip(e)}${tagChips(e)}</div>${e.note ? `<div class="note">${rnote(e.note, e)}</div>` : ''}</div></article>`
       )
       .join('')}</section>`
      )
      .join('') +
      (es.length > dlimit
        ? `<div class="row" style="margin:16px 0"><button type="button" class="ghost" data-a="dmore">Mostra altre ${Math.min(60, es.length - dlimit)}</button></div>`
        : '') ||
    `<div class="empty">${dFull ? 'Nessuna entry con testo in questa selezione. <button type="button" class="ghost sm" data-a="dfull">Mostra tutte</button>' : 'Nessuna entry con questi filtri.'}</div>`;
  // a lato: percorso del tema scelto, calendario del mese, ricordi
  let side = '';
  if (df.themes.length === 1) {
    const k = df.themes[0],
      rel = new Map(),
      ps = new Set();
    es.forEach(e => {
      ps.add(e.project);
      thOf(e).forEach((l, kk) => {
        if (kk !== k) rel.set(kk, { l, n: (rel.get(kk)?.n || 0) + 1 });
      });
    });
    side += `<div class="dbox"><div style="font-weight:700">Percorso #${esc((themeIndex().get(k) || { l: k }).l)}</div><p class="small mute" style="margin:2px 0 8px">${es.length} entry in ${[...ps].filter(Boolean).length} progetti${es.length ? `, dal ${esc(fday(es[es.length - 1].start, { day: 'numeric', month: 'short', year: 'numeric' }))}` : ''}</p>
      ${
        rel.size
          ? `<div class="small mute">Temi collegati</div><div>${[...rel]
              .sort((a, b) => b[1].n - a[1].n)
              .slice(0, 12)
              .map(
                ([kk, v]) =>
                  `<button type="button" class="tag" data-a="theme" data-k="${esc(kk)}">${esc(v.l)} <span class="mute">&nbsp;${v.n}</span></button>`
              )
              .join('')}</div>`
          : ''
      }</div>`;
  }
  const d = new Date(new Date(fromKey(day)).getFullYear(), new Date(fromKey(day)).getMonth(), 1),
    y = d.getFullYear(),
    m = d.getMonth(),
    nd = new Date(y, m + 1, 0).getDate(),
    lead = (d.getDay() + 6) % 7,
    td = dkey(Date.now()),
    cnt = {},
    hrs = {};
  notes().forEach(e => {
    const k = dkey(e.start);
    cnt[k] = (cnt[k] || 0) + 1;
  });
  segs().forEach(x => {
    const k = dkey(x.start);
    hrs[k] = (hrs[k] || 0) + dur(x) / H;
  });
  const mx = Math.max(1, ...Object.values(hrs)),
    selDay = df.per === 'custom' && df.from && df.from === df.to ? df.from : '';
  side += `<div class="dbox"><div class="row" style="justify-content:space-between;margin-bottom:6px"><button type="button" class="ghost sm" data-a="mprev" aria-label="Mese precedente">‹</button><b style="text-transform:capitalize">${esc(d.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }))}</b><button type="button" class="ghost sm" data-a="mnext" aria-label="Mese successivo">›</button></div>
    <div class="cal">${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map(x => `<span class="wd">${x}</span>`).join('')}${[...Array(lead)].map(() => '<span></span>').join('')}${[
      ...Array(nd)
    ]
      .map((_, i) => {
        const k = y + '-' + pad(m + 1) + '-' + pad(i + 1),
          h = hrs[k] || 0,
          pc = h ? Math.round(18 + (h / mx) * 72) : 0;
        return `<button type="button" data-a="dfday" data-d="${k}" class="${pc > 55 ? 'dk' : ''}${k === selDay ? ' sel' : ''}${k === td ? ' td' : ''}${cnt[k] ? ' has' : ''}" style="${pc ? `background:color-mix(in srgb,var(--ink) ${pc}%,var(--bg))` : ''}" aria-label="${esc(fday(fromKey(k), { weekday: 'long', day: 'numeric', month: 'long' }))}: ${cnt[k] || 0} entry, ${fdur(h * H)}">${i + 1}</button>`;
      })
      .join('')}</div>
    <p class="small mute calhint" style="margin:6px 0 0">Più scuro = più ore registrate; un punto = ci sono entry. Tocca un giorno per vederlo.</p></div>`;
  if (!dActive())
    side += `<div class="dbox">${echo('Un mese fa', shift(Date.now(), 0, -1))}</div><div class="dbox">${echo('Un anno fa', shift(Date.now(), -1, 0))}</div>`;
  const da = $('#daside');
  if (da) da.innerHTML = side;
}
function setDf(ch) {
  Object.assign(df, ch);
  dlimit = 60;
  render();
}
function openView(name) {
  const v = views().find(x => slug(x.name) === name);
  if (!v) return false;
  df = { ...DF0(), ...JSON.parse(JSON.stringify(v.f)) };
  dview = name;
  return true;
}
function saveView() {
  modal(
    `<h2>Salva vista</h2><label>Nome<input name="n" required placeholder="es. Corso Venezia · decisioni"></label><p class="small mute">La vista salva i filtri attuali e compare nel menu sotto Diario. Si sincronizza con gli altri dispositivi (è in aika.md).</p><div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      const n = f.n.trim();
      if (!n) return 'Serve un nome';
      if (views().some(v => slug(v.name) === slug(n))) return 'Esiste già una vista con questo nome';
      const st = sett();
      put({ ...st, views: [...views(), { name: n, f: JSON.parse(JSON.stringify(df)) }] });
      setTimeout(() => {
        location.hash = 'diario-' + slug(n);
      }, 0);
    }
  );
}

/* ---------- TRACK & PLAN: pianificato e registrato, ora per ora ---------- */
function vTrackPlan() {
  const tpwk = monday(fromKey(day));
  const now = Date.now(),
    days = [...Array(7)].map((_, i) => addDays(tpwk, i));
  const ss = segs(),
    ps = plans();
  let lo = 7,
    hi = 21;
  for (const t of days) {
    const d1 = addDays(t, 1);
    ss.filter(x => x.start < d1 && (x.end || now) > t).forEach(x => {
      lo = Math.min(lo, new Date(Math.max(x.start, t)).getHours());
      hi = Math.max(hi, Math.min(24, new Date(Math.min(x.end || now, d1 - 1)).getHours() + 1));
    });
    ps.filter(p => p.date === dkey(t)).forEach(p => {
      const h = new Date(p.at).getHours();
      lo = Math.min(lo, h);
      hi = Math.min(24, Math.max(hi, Math.ceil(h + new Date(p.at).getMinutes() / 60 + p.hours)));
    });
  }
  const rows = days
    .map(t => {
      const k = dkey(t),
        a = t + lo * H,
        b = t + hi * H,
        pos = (x, y) => `left:${((Math.max(x, a) - a) / (b - a)) * 100}%;width:${(ov(x, y, a, b) / (b - a)) * 100}%`;
      const dp = ps.filter(p => p.date === k),
        ds = ss.filter(x => x.start < addDays(t, 1) && (x.end || now) > t);
      const pl = dp.reduce((s, p) => s + p.hours, 0),
        ac = ds.reduce((s, x) => s + ov(x.start, x.end || now, t, addDays(t, 1)), 0) / H;
      return `<div class="tprow${k === dkey(now) ? ' today' : ''}"><div class="tpl"><b>${esc(fday(t, { weekday: 'short', day: 'numeric' }))}</b><span class="small mute">${fdur(pl * H)} → ${fdur(ac * H)}</span></div>
     <div class="tptrack">${dp.map(p => `<i class="pb" data-a="edit" data-id="${esc(p.id)}" style="${pos(p.at, p.at + p.hours * H)};border-color:${esc(proj(p.project).color)}" title="Pianificato: ${esc(p.title || proj(p.project).name)} · ${fdur(p.hours * H)}"><span>${esc(p.title || proj(p.project).name)}</span></i>`).join('')}
      ${ds.map(x => `<i class="sb" data-a="edit" data-id="${esc(x.id)}" style="${pos(x.start, x.end || now)};background:${esc(proj(x.project).color)}" title="Registrato: ${esc(x.title || proj(x.project).name)} · ${hm(x.start)}–${x.end ? hm(x.end) : 'in corso'}"></i>`).join('')}
      ${notes()
        .filter(e => isLoose(e) && dkey(e.at) === k && e.at >= a && e.at < b)
        .map(
          e =>
            `<i class="nd" data-a="edit" data-id="${esc(e.id)}" style="left:${((e.at - a) / (b - a)) * 100}%;--c:${esc(proj(e.project).color)}" title="Appunto delle ${hm(e.at)}: ${esc(e.title || '')}"></i>`
        )
        .join('')}
      ${k === dkey(now) && now > a && now < b ? `<i class="nowl" style="left:${((now - a) / (b - a)) * 100}%"></i>` : ''}</div></div>`;
    })
    .join('');
  const byP = new Map(),
    g = id => {
      if (!byP.has(id)) byP.set(id, { p: proj(id), pl: 0, ac: 0 });
      return byP.get(id);
    },
    w1 = addDays(tpwk, 7);
  ps.filter(p => {
    const t = fromKey(p.date);
    return t >= tpwk && t < w1;
  }).forEach(p => (g(p.project).pl += p.hours));
  ss.forEach(x => {
    const h = ov(x.start, x.end || now, tpwk, w1) / H;
    if (h) g(x.project).ac += h;
  });
  const tl = [...byP.values()].sort((a, b) => b.ac + b.pl - a.ac - a.pl),
    cur = tpwk === monday(now);
  const ticks = [...Array(hi - lo + 1)].map((_, i) => lo + i).filter(h => h % 3 === 0 || h === lo || h === hi);
  return `<div class="row" style="justify-content:space-between"><h1 style="margin:0">Track &amp; Plan</h1>
   <div class="row"><button type="button" class="ghost" data-a="tpprev" aria-label="Settimana precedente">‹</button><button type="button" class="ghost" data-a="tpnow">${cur ? 'Questa settimana' : 'Settimana del ' + esc(fday(tpwk, { day: 'numeric', month: 'short' }))}</button><button type="button" class="ghost" data-a="tpnext" aria-label="Settimana successiva">›</button></div></div>
   <p class="small mute">Riquadro tratteggiato: pianificato (dall’ora prevista, per le ore previste). Barra piena: tempo registrato. Cerchiolino: appunto senza orario. Tocca un elemento per aprire la entry.</p>
   <div class="tp"><div class="tprow axis"><div></div><div class="tpaxis">${ticks.map(h => `<span style="left:${((h - lo) / (hi - lo)) * 100}%">${h}</span>`).join('')}</div></div>${rows}</div>
   <h2>Pianificato e registrato per progetto</h2>
   ${
     tl
       .map(r => {
         const mx = Math.max(r.pl, r.ac, 0.01);
         return `<div class="prow">${pchip(r.p)}<div class="dual"><div class="bar"><i style="width:${(r.ac / mx) * 100}%;background:${esc(r.p.color)}"></i></div><div class="bar"><i class="p" style="width:${(r.pl / mx) * 100}%"></i></div></div><div class="n">${fdur(r.ac * H)} <span class="mute">/ ${fdur(r.pl * H)}</span></div></div>`;
       })
       .join('') || '<div class="empty">Niente in questa settimana.</div>'
   }`;
}

/* ---------- PROGETTI E TAG ---------- */
function vProgetti() {
  {
    const sp = pSel && docs[pSel];
    if (sp && sp.kind === 'project') return vProjPage(sp);
  }
  const ps = projects(),
    tot = id =>
      segs()
        .filter(e => e.project === id)
        .reduce((s, e) => s + dur(e), 0),
    st = sett();
  const tags = new Map();
  notes().forEach(e =>
    (e.tags || []).forEach(t => {
      const k = low(t);
      if (!tags.has(k)) tags.set(k, { l: t, n: 0 });
      tags.get(k).n++;
    })
  );
  const inl = [...themeIndex().values()].filter(t => !tags.has(t.k));
  return `<h1>Progetti e tag</h1><form class="row" data-f="padd" style="margin-bottom:18px"><input class="grow" name="n" placeholder="Nome del progetto o cantiere" required aria-label="Nome"><input name="c" placeholder="Commessa" style="width:140px" aria-label="Commessa"><input name="s" list="ambiti" placeholder="Ambito (lavoro)" style="width:180px" aria-label="Ambito">${
    teams.some(canAdmin)
      ? `<select name="v" style="width:auto" aria-label="Dove"><option value="">Personale</option>${teams
          .filter(canAdmin)
          .map(t => `<option value="${t.id}">Team: ${esc(t.name)}</option>`)
          .join('')}</select>`
      : ''
  }<button>Aggiungi</button></form>
  <datalist id="ambiti">${knownAmbiti()
    .map(a => `<option value="${esc(a)}">`)
    .join('')}</datalist>
  ${ps.map(p => `<div class="entry" tabindex="0" data-a="projpage" data-id="${esc(p.id)}" style="grid-template-columns:minmax(0,1fr) auto"><div>${pchip(p)} <span class="small mute">· ${esc(ambitoOf({ project: p.id, tags: [] }))}</span> ${p.code ? `<span class="small mute">· ${esc(p.code)}</span>` : ''}${p.client ? `<span class="small mute"> · ${esc(p.client)}</span>` : ''}${p.archived ? ' <span class="small mute">· archiviato</span>' : ''}${phasesOf(p).length ? ` <span class="small mute">· ${phasesOf(p).length} fasi</span>` : ''}${p.vault ? ` <span class="tchip">team ${esc((teamOf(p.vault) || {}).name || '')}</span>` : ''}</div><div class="d"><span>${fdur(tot(p.id))}</span><button type="button" class="ghost sm" data-a="dfproj" data-id="${esc(p.id)}" title="Apri nel diario">Diario</button></div></div>`).join('') || '<div class="empty">Nessun progetto. Aggiungine uno qui sopra.</div>'}
  <h2>Tag</h2><p class="small mute" style="max-width:68ch;margin-top:-4px">Tocca un tag per vedere il suo percorso nel diario; “Rinomina” lo cambia in tutte le entry (campo tag e #tag nel testo).</p>
  <div>${
    [...tags]
      .sort((a, b) => b[1].n - a[1].n)
      .map(
        ([k, v]) =>
          `<span class="tagg"><button type="button" class="tag" data-a="theme" data-k="${esc(k)}">#${esc(v.l)} <span class="mute">&nbsp;${v.n}</span></button><button type="button" class="link sm" data-a="tagren" data-k="${esc(k)}" aria-label="Rinomina ${esc(v.l)}">Rinomina</button></span>`
      )
      .join('') || '<p class="small mute">Nessun tag ancora.</p>'
  }</div>
  ${
    inl.length
      ? `<p class="small mute" style="margin:14px 0 4px">Temi scritti solo nel testo ([[tema]] o #tag)</p><div>${inl
          .sort((a, b) => b.es.length - a.es.length)
          .map(
            t =>
              `<button type="button" class="tag" data-a="theme" data-k="${esc(t.k)}">${esc(t.l)} <span class="mute">&nbsp;${t.es.length}</span></button>`
          )
          .join('')}</div>`
      : ''
  }
  <h2>Campi personalizzati</h2><p class="small mute" style="max-width:68ch;margin-top:-4px">Informazioni in più per progetti ed entry (oltre a commessa e committente). Si scrivono nei file come normali proprietà e si usano nei filtri del Diario, nelle viste salvate e nelle regole.</p>
  <div class="grid2" style="align-items:start">${[
    ['project', 'Dei progetti'],
    ['entry', 'Delle entry']
  ]
    .map(
      ([sc, l]) =>
        `<div><b>${l}</b>${sc === 'project' ? '<div class="small mute">committente (sempre presente)</div>' : ''}${defs()
          [sc].map(
            (d, i) =>
              `<div class="entry" data-a="defedit" data-s="${sc}" data-i="${i}" tabindex="0" style="grid-template-columns:minmax(0,1fr) auto;padding:10px 4px"><div>${esc(d.name)}</div><div class="d small mute">${esc(d.type)}${d.type === 'scelta' ? ': ' + d.options.map(esc).join(', ') : ''}</div></div>`
          )
          .join('')}<button type="button" class="ghost sm" data-a="defadd" data-s="${sc}" style="margin-top:8px">+ Campo</button></div>`
    )
    .join('')}</div>
  <h2>Ambiti e regole</h2><p class="small mute" style="max-width:68ch;margin-top:-4px">Ogni entry ha un ambito (lavoro, privato, attivismo politico…). Se non lo scrivi nella entry lo decidono, in ordine, le regole qui sotto e poi l’ambito del progetto. Le regole valgono anche per le entry passate.</p>
  ${(st.rules || []).map((r, i) => `<div class="entry" data-a="ruleedit" data-i="${i}" tabindex="0" style="grid-template-columns:minmax(0,1fr) auto"><div>Se ${r.project ? `il progetto è <b>${esc(r.project)}</b>` : r.tag ? `ha il tag <b>#${esc(r.tag)}</b>` : `<b>${esc(r.field)}</b> è <b>${esc(r.value)}</b>`} → ambito <span class="amb">${esc(r.ambito)}</span></div><div class="d small mute">${i + 1}</div></div>`).join('') || '<div class="empty">Nessuna regola.</div>'}
  <div class="row" style="margin-top:10px"><button type="button" class="ghost" data-a="ruleadd">+ Regola</button></div>
  <h2>Contesti di visualizzazione</h2><p class="small mute" style="max-width:68ch;margin-top:-4px">Un contesto decide cosa vedi in tutte le viste, report compresi: può nascondere alcuni ambiti (utile quando condividi lo schermo) e includere solo certi vault, committenti o progetti (per esempio un contesto «ufficio»). Si cambia e si modifica dal pulsante «Contesto» in fondo al menu, oppure da qui. Nascondere non protegge i file: restano leggibili nel vault.</p>
  ${Object.entries(ctxs())
    .map(
      ([k, v]) =>
        `<div class="entry" data-a="ctxedit" data-k="${esc(k)}" tabindex="0" style="grid-template-columns:minmax(0,1fr) auto"><div><b>${esc(k)}</b>${k === ctx ? ' <span class="amb">attivo</span>' : ''}<br><span class="small mute">${ctxSum(v)}</span></div><div class="d"></div></div>`
    )
    .join('')}
  <div class="row" style="margin-top:10px"><button type="button" class="ghost" data-a="ctxadd">+ Contesto</button></div>`;
}
function editDef(sc, i) {
  const st = sett(),
    ds = defs(),
    d = i != null ? ds[sc][i] : { name: '', type: 'testo', options: [] },
    RES =
      sc === 'entry'
        ? ['inizio', 'sessioni', 'fine', 'durata', 'titolo', 'progetto', 'tag', 'tags', 'ambito', 'pianificata', 'tipo']
        : ['nome', 'commessa', 'committente', 'colore', 'ambito', 'archiviato'];
  modal(
    `<h2>${i != null ? 'Campo' : 'Nuovo campo'} ${sc === 'entry' ? 'delle entry' : 'dei progetti'}</h2>
   <div class="grid2"><label>Nome<input name="n" value="${esc(d.name)}" required placeholder="es. fase, città, impresa"></label><label>Tipo<select name="t">${['testo', 'numero', 'data', 'scelta', 'sì/no'].map(t => `<option${t === d.type ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>
   <label>Opzioni (solo per “scelta”, separate da virgola)<input name="o" value="${esc((d.options || []).join(', '))}" placeholder="rilievo, progetto, cantiere"></label>
   <p class="small mute" style="margin:0">Rinominare il campo lo rinomina anche in tutti i file.</p>
   <div class="row" style="justify-content:space-between"><div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>${i != null ? `<button type="button" class="ghost" data-a="defdel" data-s="${sc}" data-i="${i}">Elimina</button>` : ''}</div>`,
    f => {
      const n = f.n.trim();
      if (!n) return 'Serve un nome';
      if (RES.includes(low(n))) return 'Questo nome è già usato da Aika';
      if (ds[sc].some((x, j) => j !== i && low(x.name) === low(n))) return 'Esiste già un campo con questo nome';
      const nd = {
          name: n,
          type: f.t,
          options:
            f.t === 'scelta'
              ? f.o
                  .split(',')
                  .map(x => x.trim())
                  .filter(Boolean)
              : []
        },
        list2 = [...ds[sc]];
      if (i != null) list2[i] = nd;
      else list2.push(nd);
      if (i != null && d.name !== n) {
        const ren = o => {
          if (!o.fields || !(d.name in o.fields)) return;
          const fl = { ...o.fields };
          fl[n] = fl[d.name];
          delete fl[d.name];
          put({ ...o, fields: fl });
        };
        (sc === 'entry' ? list('entry') : list('project')).forEach(ren);
      }
      put({ ...sett(), defs: { ...ds, [sc]: list2 } });
    }
  );
}
function chooseFieldValue(k) {
  const l = (fieldKeys().find(x => x.k === k) || { l: k }).l,
    vals = fieldValues(k);
  modal(
    `<h2>Filtra per ${esc(l)}</h2>${vals.length ? `<div>${vals.map(v => `<button type="button" class="tag" data-a="dfaddf" data-k="${esc(k)}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}</div>` : '<p class="small mute">Nessun valore ancora usato.</p>'}<label>Oppure scrivi il valore<input name="v"></label><div class="row"><button>Filtra</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      if (!f.v.trim()) return 'Scegli o scrivi un valore';
      setDf({ fields: [...df.fields, { k, v: f.v.trim() }] });
    }
  );
}
let tglRows = [];
function togglDialog() {
  tglRows = [];
  modal(
    `<h2>Importa da Toggl Track</h2><p class="small mute">In Toggl: Reports → Detailed → Export → CSV. Puoi scegliere più file insieme (per esempio un anno ciascuno). Ogni riga diventa una entry con il suo tempo; il committente diventa il committente del progetto. Le righe già importate vengono saltate, quindi puoi ripetere l’importazione con export più recenti.</p>
   <label>File CSV<input type="file" id="tglf" accept=".csv,text/csv" multiple></label><div id="tglsum"></div>
   <div class="row"><button id="tglgo" disabled>Importa</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      if (!tglRows.length) return 'Scegli prima i file';
      const map = {};
      summarize(tglRows).clients.forEach((c, i) => {
        const a = (f['am_' + i] || '').trim();
        if (a && low(a) !== 'lavoro') map[c.client] = a;
      });
      const res = vault.importToggl(tglRows, map);
      VER++;
      render();
      const msg = `Importate ${res.added} entry da Toggl${res.skipped ? `, ${res.skipped} già presenti` : ''}${res.flagged ? `; ${res.flagged} con durata strana hanno il tag #da-verificare` : ''}.`;
      status(res.added ? `Salvo i file: 0 di ${res.added}…` : msg);
      vault
        .flush()
        .then(() => status(msg + (sync ? ' Ora li carico su Dropbox: l’avanzamento è nell’etichetta in alto.' : ' File salvati.')));
    }
  );
}
async function togglFiles(files) {
  const out = [];
  try {
    for (const f of files) out.push(...readToggl(await f.text()));
  } catch (e) {
    $('#tglsum').innerHTML = `<p class="err small">${esc(e.message)}</p>`;
    return;
  }
  tglRows = out;
  const s = summarize(out),
    am = knownAmbiti();
  $('#tglsum').innerHTML =
    `<p><b>${s.rows}</b> righe, <b>${fdur(s.hours * H)}</b>, dal ${esc(fday(s.from, { day: 'numeric', month: 'short', year: 'numeric' }))} al ${esc(fday(s.to, { day: 'numeric', month: 'short', year: 'numeric' }))}.</p>
   <div class="small mute">Ambito per committente (vuoto = lavoro). Vale per i progetti nuovi; poi lo cambi quando vuoi in Progetti e tag.</div>
   <datalist id="ambiti5">${am.map(a => `<option value="${esc(a)}">`).join('')}</datalist>
   ${s.clients.map((c, i) => `<div class="row" style="margin:4px 0"><span class="grow" style="flex:1 1 200px"><b>${esc(c.client || '(nessun committente)')}</b> <span class="small mute">${fdur(c.hours * H)} · ${[...c.projects].slice(0, 4).map(esc).join(', ')}${c.projects.size > 4 ? '…' : ''}</span></span><input name="am_${i}" list="ambiti5" placeholder="lavoro" style="width:200px" aria-label="Ambito di ${esc(c.client)}"></div>`).join('')}`;
  $('#tglgo').disabled = false;
}
function renameTag(k) {
  const cur = [...notes()].flatMap(e => e.tags || []).find(t => low(t) === k) || k;
  modal(
    `<h2>Rinomina tag</h2><label>Nuovo nome per #${esc(cur)}<input name="n" value="${esc(cur)}" required></label><p class="small mute">Cambia il tag in tutte le entry (anche quelle nascoste dal contesto) e i #${esc(cur)} scritti nel testo.</p><div class="row"><button>Rinomina</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      const n = f.n.trim().replace(/^#/, '').replace(/\s+/g, '-');
      if (!n) return 'Serve un nome';
      let c = 0;
      const re = new RegExp('(^|[\\s(,;])#' + cur.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}_\\-])', 'giu');
      for (const e of list('entry')) {
        const has = (e.tags || []).some(t => low(t) === k),
          nn = (e.note || '').replace(re, (m, a) => a + '#' + n);
        if (has || nn !== e.note) {
          c++;
          put({ ...e, tags: [...new Set((e.tags || []).map(t => (low(t) === k ? n : t)))], note: nn });
        }
      }
      status(`Tag rinominato in ${c} entry.`);
    }
  );
}

/* ---------- IMPOSTAZIONI ---------- */
function vImpostazioni() {
  return `<h1>Impostazioni</h1>
  ${vault && vault.conflicts.length ? `<div class="echo" style="grid-template-columns:1fr"><div><b>${vault.conflicts.length} ${vault.conflicts.length === 1 ? 'copia' : 'copie'} in conflitto nel vault</b><p class="small" style="margin:4px 0">Il servizio di sincronizzazione ha trovato modifiche contemporanee da due dispositivi. Aika ignora queste copie finché non scegli: tocca «Confronta» per vedere le differenze con l’originale e tenere la versione giusta, o un po’ dell’una e un po’ dell’altra.</p>${vault.conflicts.map(p => `<div class="cfrow"><span class="small mute">${esc(p)}</span><button type="button" class="sm" data-a="cfopen" data-p="${esc(p)}">Confronta</button></div>`).join('')}<div class="row" style="margin-top:8px"><button type="button" class="ghost sm" data-a="cclean">Elimina le copie vuote o uguali all’originale</button></div></div></div>` : ''}
  <h2>Vault</h2><p class="small" style="max-width:68ch">${mode === 'dropbox' ? `Il vault è in <b>${DROPBOX_FOLDER}</b>; questo dispositivo ne tiene una copia per lavorare anche senza rete. ${dbxLine()}` : mode === 'folder' ? `I dati sono file di testo nella cartella <b>${esc((vault && vault.root.name) || '')}</b>: puoi aprirla anche con Obsidian o con qualsiasi editor.` : 'I dati sono file di testo nell’archivio interno di questo browser. Per sincronizzarli tra dispositivi o aprirli con Obsidian, spostali in una cartella.'} Ogni entry è un file <code>AAMMGG-HHMMSS.md</code>; progetti, regole, contesti e viste salvate sono in <code>aika.md</code>.</p>
  <div class="row"><button type="button" class="ghost" data-a="zip">Esporta vault (.zip)</button><button type="button" class="ghost" data-a="imp">Importa vault</button><button type="button" class="ghost" data-a="restore">Importa dalla prima versione</button><button type="button" class="ghost" data-a="toggl">Importa da Toggl (CSV)</button>
  ${'showDirectoryPicker' in window && mode !== 'dropbox' ? `<button type="button" class="ghost" data-a="${mode === 'folder' ? 'pick' : 'move'}">${mode === 'folder' ? 'Cambia cartella' : 'Sposta in una cartella'}</button>` : ''}${mode === 'folder' ? '<button type="button" class="ghost" data-a="rescan">Rileggi i file</button>' : ''}${mode === 'dropbox' ? '<button type="button" class="ghost" data-a="dbxSync">Sincronizza ora</button><button type="button" class="ghost" data-a="dbxOff">Scollega Dropbox</button>' : `<button type="button" class="ghost" data-a="dbxConnect">Collega Dropbox</button>`}</div>
  ${folderSection()}
  ${nbSection()}
  ${dumpSection()}
  ${cmdSection()}
  ${plumbSection()}
  <h2>Vault di team</h2>${teamSection()}
  <h2>Riepilogo per Claude</h2>
  <p class="small mute" style="margin-top:0">Aika tiene nel vault un file <code>${SUMMARY}</code> con tutte le voci (data, orari, ore, progetto, committente, ambito, tag, titolo, appunti), aggiornato dopo ogni modifica. Con Dropbox collegato a Claude, puoi chiedere report su misura: Claude legge quel file in un colpo solo invece di migliaia di entry.</p>
  <label class="swt"><input type="checkbox" id="sumon" ${(sett().summary || {}).on ? 'checked' : ''}> <span><b>Tieni aggiornato il riepilogo</b><br><span class="small mute">Vale per tutti i dispositivi (è scritto in aika.md).</span></span></label>
  <p class="small mute" style="margin:10px 0 6px">Non includere gli ambiti:</p><div class="row" style="gap:8px">${knownAmbiti()
    .map(
      a =>
        `<label class="swt" style="padding:8px 12px;align-items:center"><input type="checkbox" data-sumhide="${esc(a)}" ${((sett().summary || {}).hide || []).map(low).includes(low(a)) ? 'checked' : ''}> <span>${esc(a)}</span></label>`
    )
    .join('')}</div>
  ${(sett().summary || {}).on ? `<p class="small mute">Esempi di richieste a Claude: «Leggi ${SUMMARY} nella cartella aikatime di Dropbox e dimmi quante ore ho dato a Salesforce a novembre, per tipo di attività»; «riassumi gli appunti su #VMC degli ultimi tre mesi».</p>` : ''}
  <h2>Aspetto su questo dispositivo</h2><div class="seg skins" role="group" aria-label="Aspetto">${SKINS.map(([v, l]) => `<button type="button" class="${skin === v ? 'on' : ''}" data-a="skin" data-v="${v}"><i class="sk-${v}"></i>${l}</button>`).join('')}</div>
  <div class="tints" role="group" aria-label="Tonalità di colore"><span class="small mute">Tonalità</span>${TINTE.map(([c, n]) => `<button type="button" class="${low(tinta) === c ? 'on' : ''}" style="--sw:${c}" data-a="tinta" data-v="${c}" title="${n}${low(tinta) === c ? ' (tocca di nuovo per toglierla)' : ''}" aria-label="${n}" aria-pressed="${low(tinta) === c}"></button>`).join('')}${(() => {
    const own = tinted() && !TINTE.some(([c]) => c === low(tinta));
    return `<label class="tiride${own ? ' on' : ''}" title="Altra tonalità${own ? ' (scelta: ' + esc(tinta) + ')' : ''}"${own ? ` style="--sw:${esc(tinta)}"` : ''}><input type="color" id="tinta" value="${esc(tinted() ? tinta : '#c3a6ee')}" aria-label="Altra tonalità"></label>${own ? `<button type="button" class="tclear" data-a="tinta" data-v="none" title="Togli la tonalità" aria-label="Togli la tonalità">×</button>` : ''}`;
  })()}</div>
  <label class="swt" style="margin-top:14px"><input type="checkbox" id="haptic"${hapticOn ? ' checked' : ''}> <span><b>Vibrazione breve al tocco</b><br><span class="small mute">Sul telefono: avvio e stop del tempo, cose da fare, trascinamento.</span></span></label>
  <div class="row" style="margin-top:8px"><button type="button" class="ghost sm" data-a="buzztest">Prova la vibrazione</button></div>
  <h2>Contesto su questo dispositivo</h2><p class="small">Attivo: <b>${esc(ctx)}</b>. <button type="button" class="link" data-a="ctx">Cambia</button></p>`;
}

/* ---------- menu laterale ---------- */
const IC = {
  tracker: '<circle cx="12" cy="13.5" r="7"/><path d="M12 13.5V9.5M10 3.5h4M12 3.5v3M18 7l1.5-1.5"/>',
  planner: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M7.5 14h3M13.5 14h3M7.5 17h3"/>',
  trackplan:
    '<rect x="3.5" y="5.5" width="13" height="4" rx="1" stroke-dasharray="2 2"/><rect x="3.5" y="14" width="9" height="4" rx="1"/><path d="M19.5 3v18"/>',
  diario: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M8.5 3v18M11.5 8h4.5M11.5 11.5h4.5M11.5 15h3"/>',
  equilibrio: '<path d="M12 4v16M8 20h8M5 7h14M5 7l-2.5 6a2.5 2.5 0 0 0 5 0zM19 7l-2.5 6a2.5 2.5 0 0 0 5 0z"/>',
  report:
    '<path d="M4 4v16h16"/><rect x="7" y="12" width="3" height="5"/><rect x="12" y="7" width="3" height="10"/><rect x="17" y="10" width="3" height="7"/>',
  progetti: '<path d="M3.5 12.5V4.5h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.5"/>',
  impostazioni: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.2"/><circle cx="15" cy="17" r="2.2"/>',
  vista: '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>'
};
const ico = (k, cls = '') =>
  `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]}</svg>`;
const NAV = [
  ['tracker', 'Tracker'],
  ['planner', 'Planner'],
  ['trackplan', 'Track & Plan'],
  ['diario', 'Diario'],
  ['equilibrio', 'Equilibrio'],
  ['report', 'Report'],
  ['progetti', 'Progetti e tag']
];
function renderNav() {
  const n = $('#nav');
  if (!n) return;
  const h = location.hash.slice(1);
  n.innerHTML =
    NAV.map(
      ([k, l]) =>
        `<a href="#${k}" title="${esc(l)}" class="${view === k && !(k === 'diario' && dview) ? 'on' : ''}">${ico(k)}<span>${esc(l)}</span></a>` +
        (k === 'diario'
          ? views()
              .map(
                v =>
                  `<a href="#diario-${slug(v.name)}" class="sub${view === 'diario' && dview === slug(v.name) ? ' on' : ''}">${ico('vista')}<span>${esc(v.name)}</span></a>`
              )
              .join('')
          : '')
    ).join('') +
    `<div class="navsp"></div><a href="#impostazioni" title="Impostazioni" class="${view === 'impostazioni' ? 'on' : ''}">${ico('impostazioni')}<span>Impostazioni</span></a>`;
  const t = $('#vtitle');
  if (t)
    t.textContent =
      view === 'diario' && dview
        ? (views().find(v => slug(v.name) === dview) || {}).name || 'Diario'
        : (NAV.find(x => x[0] === view) || ['', 'Impostazioni'])[1];
}

/* ---------- EQUILIBRIO ---------- */
const slots = () => list('slot').sort((a, b) => String(a.from).localeCompare(String(b.from)));
const ov = (a1, b1, a2, b2) => Math.max(0, Math.min(b1, b2) - Math.max(a1, a2));
const WD = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];
function slotIv(a, b) {
  const out = [];
  let d = new Date(a);
  d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1).getTime();
  for (; d < b; d = addDays(d, 1)) {
    const wd = (new Date(d).getDay() + 6) % 7;
    for (const s of slots()) {
      if (!(s.days || []).includes(wd)) continue;
      const x = at(d, s.from),
        y = at(d, s.to, String(s.to) <= String(s.from) ? 1 : 0);
      if (y > a && x < b) out.push({ s, x, y });
    }
  }
  return out;
}
const inSlot = t => slotIv(t, t + 1).find(i => i.x <= t && i.y > t);
function wstats(w) {
  const b = addDays(w, 7),
    now = Date.now(),
    es = segs().filter(e => e.start < b && (e.end || now) > w);
  let work = 0,
    pers = 0;
  const byP = new Map();
  es.forEach(e => {
    const h = ov(e.start, e.end || now, w, b) / H;
    if (sph(e) === 'lavoro') work += h;
    else pers += h;
    byP.set(e.project, (byP.get(e.project) || 0) + h);
  });
  const we = es.filter(e => sph(e) === 'lavoro'),
    iv = slotIv(w, Math.min(b, now)).filter(i => i.x >= w && i.x < now);
  const broken = iv.filter(i => we.some(e => ov(e.start, e.end || now, i.x, i.y) > 5 * 6e4)).length,
    eve = new Set(),
    wkd = new Set();
  we.forEach(e => {
    const s = new Date(e.start),
      f = new Date(e.end || now);
    if ((s.getDay() + 6) % 7 >= 5) wkd.add(dkey(e.start));
    if (f.getHours() >= 20 || s.getHours() >= 20 || dkey(f) !== dkey(s)) eve.add(dkey(e.start));
  });
  return { work, pers, byP, n: iv.length, broken, eve: eve.size, wkd: wkd.size };
}
const brow = (lbl, act, goal, type, col) => {
  const over = act > goal,
    pc = goal ? Math.min(100, (act / goal) * 100) : 0,
    rest = goal - act;
  const txt =
    type === 'min'
      ? rest > 0
        ? `mancano ${fdur(rest * H)}`
        : 'obiettivo raggiunto'
      : rest >= 0
        ? `restano ${fdur(rest * H)}`
        : `<b>oltre di ${fdur(-rest * H)}</b>`;
  return `<div class="prow">${lbl}<div class="bar" style="height:12px"><i style="width:${pc}%;background:${type !== 'min' && over ? '#e03131' : col}"></i></div><div class="n">${fdur(act * H)} <span class="mute">/ ${fdur(goal * H)}</span><br><span class="small mute">${type === 'min' ? 'minimo' : 'tetto'} · ${txt}</span></div></div>`;
};
function vEquilibrio() {
  const eqwk = monday(fromKey(day));
  const st = sett(),
    w = wstats(eqwk),
    cap = +st.cap || 0,
    awake = 7 * (+st.awake || 17),
    now = Date.now();
  const goals = Object.entries(st.goals || {}).filter(([id, g]) => docs[id] && projVisible(docs[id]) && +g.h > 0);
  const pg = goals.filter(([id]) => projSphere(id) === 'personale'),
    assigned = cap + pg.reduce((s, [, g]) => s + +g.h, 0),
    free = Math.max(0, awake - assigned);
  const cur = eqwk === monday(now);
  const title = `Lavoro ${fdur(w.work * H)}${cap ? ' su ' + cap + 'h' : ''}, tempo per te ${fdur(w.pers * H)}`;
  const seg = (h, c, l) => (h > 0 ? `<div style="flex:${h};background:${c};min-width:2px" title="${esc(l)}: ${fdur(h * H)}"></div>` : '');
  const days = [...Array(7)]
    .map((_, i) => {
      const d0 = addDays(eqwk, i),
        d1 = addDays(d0, 1),
        pos = (a, b) => `left:${((Math.max(a, d0) - d0) / (d1 - d0)) * 100}%;width:${(ov(a, b, d0, d1) / (d1 - d0)) * 100}%`;
      const sl = slotIv(d0, d1)
        .map(x => `<i class="sl" style="${pos(x.x, x.y)}" title="${esc(x.s.name)}"></i>`)
        .join('');
      const es = segs().filter(e => e.start < d1 && (e.end || now) > d0);
      const eb = es
        .map(
          e =>
            `<i class="en" style="${pos(e.start, e.end || now)};background:${sph(e) === 'lavoro' ? 'var(--ink)' : esc(proj(e.project).color)}" title="${esc(e.title || proj(e.project).name)}"></i>`
        )
        .join('');
      const vb = es
        .filter(e => sph(e) === 'lavoro')
        .flatMap(e =>
          slotIv(Math.max(e.start, d0), Math.min(e.end || now, d1)).map(x => [Math.max(e.start, x.x), Math.min(e.end || now, x.y)])
        )
        .filter(([a, b]) => b > a)
        .map(([a, b]) => `<i class="vi" style="${pos(a, b)}"></i>`)
        .join('');
      return `<div class="hr"><span class="small">${esc(fday(d0, { weekday: 'short', day: 'numeric' }))}</span><div class="track">${sl}${eb}${vb}</div></div>`;
    })
    .join('');
  const hist = [...Array(6)]
    .map((_, i) => {
      const m = addDays(monday(now), -7 * i),
        s = wstats(m);
      return `<tr><td>${esc(fday(m, { day: 'numeric', month: 'short' }))}</td><td class="r">${cap && s.work > cap ? '<b>▲ ' + fdur(s.work * H) + '</b>' : fdur(s.work * H)}</td><td class="r">${fdur(s.pers * H)}</td><td class="r">${s.eve}</td><td class="r">${s.wkd}</td><td class="r">${s.n ? Math.round(((s.n - s.broken) / s.n) * 100) + '%' : '–'}</td></tr>`;
    })
    .join('');
  return `<div class="row" style="justify-content:space-between;margin-bottom:10px"><span class="mute">${cur ? 'Questa settimana' : 'Settimana del ' + esc(fday(eqwk, { day: 'numeric', month: 'long' }))}</span>
    <div class="row"><button type="button" class="ghost" data-a="eqprev" aria-label="Settimana precedente">‹</button>${cur ? '' : '<button type="button" class="ghost" data-a="eqnow">Oggi</button>'}<button type="button" class="ghost" data-a="eqnext" aria-label="Settimana successiva">›</button></div></div>
   <h1>${esc(title)}</h1>
   <div class="kpis"><div class="kpi"><span class="small mute">Fasce protette rispettate</span><b>${w.n ? w.n - w.broken + ' su ' + w.n : '–'}</b></div><div class="kpi"><span class="small mute">Sere con lavoro</span><b>${w.eve}</b></div><div class="kpi"><span class="small mute">Giorni di weekend con lavoro</span><b>${w.wkd}</b></div><div class="kpi"><span class="small mute">Ore sveglie ancora libere</span><b>${fdur(free * H)}</b></div></div>
   <h2>Budget delle ore</h2><p class="mute small" style="margin-top:-4px">Come in YNAB: ogni ora sveglia della settimana (${fdur(awake * H)}) riceve un compito. Tetto al lavoro, minimi per ciò che conta. Conta come lavoro tutto ciò che ha ambito “lavoro”.</p>
   <div style="display:flex;height:28px;border-radius:3px;overflow:hidden;background:var(--plane);margin:8px 0 4px">${seg(cap, 'var(--ink)', 'Lavoro')}${pg.map(([id, g]) => seg(+g.h, esc(proj(id).color), proj(id).name)).join('')}${seg(free, 'var(--plane)', 'Da assegnare')}</div>
   <div class="row small mute" style="gap:4px 16px;margin-bottom:10px"><span><span class="sw" style="background:var(--ink)"></span> Lavoro ${fdur(cap * H)}</span>${pg.map(([id, g]) => `<span>${pchip(proj(id))} ${fdur(+g.h * H)}</span>`).join('')}<span>Da assegnare ${fdur(free * H)}</span></div>
   ${cap ? brow('<span class="chip"><b style="color:var(--ink)">Tutto il lavoro</b></span>', w.work, cap, 'max', 'var(--ink)') : ''}
   ${goals.map(([id, g]) => brow(pchip(proj(id)), w.byP.get(id) || 0, +g.h, g.t === 'max' ? 'max' : 'min', esc(proj(id).color))).join('')}
   <div class="row" style="margin-top:12px"><button type="button" class="ghost" data-a="budget">Assegna le ore</button></div>
   <h2>La settimana ora per ora</h2><p class="mute small" style="margin-top:-4px"><span class="sw" style="background:var(--ink)"></span> lavoro &nbsp; <span class="sw" style="background:#7aa2e3"></span> altro (colore del progetto) &nbsp; <span class="sw sl0"></span> fascia protetta &nbsp; <span class="sw" style="background:#e03131"></span> lavoro dentro una fascia</p>
   <div class="hours">${days}<div class="hr"><span></span><div class="row small mute" style="justify-content:space-between"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div></div></div>
   <h2>Fasce protette</h2>
   ${
     slots()
       .map(
         s =>
           `<div class="entry" data-a="slotedit" data-id="${esc(s.id)}" tabindex="0" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="ti">${esc(s.name)}</div><span class="small mute">${WD.map((l, i) => ((s.days || []).includes(i) ? `<b style="color:var(--ink)">${l}</b>` : l)).join(' ')}</span></div><div class="d">${esc(s.from)}–${esc(s.to)}</div></div>`
       )
       .join('') || '<div class="empty">Nessuna fascia protetta.</div>'
   }
   <div class="row" style="margin-top:12px"><button type="button" class="ghost" data-a="slotadd">+ Fascia protetta</button>${slots().length ? '' : '<button type="button" class="ghost" data-a="preset">Proponi la mia settimana tipo</button>'}</div>
   <h2>Segnali delle ultime settimane</h2><div class="scroll"><table class="tbl"><thead><tr><th>Settimana</th><th class="r">Lavoro</th><th class="r">Altro</th><th class="r">Sere</th><th class="r">Weekend</th><th class="r">Fasce rispettate</th></tr></thead><tbody>${hist}</tbody></table></div>`;
}
function editSlot(s) {
  const isNew = !s;
  s = s || { id: uid('sl'), kind: 'slot', name: '', days: [0, 1, 2, 3, 4], from: '20:00', to: '07:00' };
  modal(
    `<h2>${isNew ? 'Nuova fascia protetta' : 'Fascia protetta'}</h2><label>Nome<input name="n" value="${esc(s.name)}" placeholder="Es. Sera, Pranzo, Pilates" required></label>
   <div class="small mute">Giorni</div><div class="row">${['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'].map((l, i) => `<label style="display:flex;align-items:center;gap:6px;color:var(--ink)"><input type="checkbox" name="d${i}" ${(s.days || []).includes(i) ? 'checked' : ''} style="width:20px;min-height:20px">${l}</label>`).join('')}</div>
   <div class="grid2"><label>Dalle<input type="time" name="f" value="${esc(s.from)}" required></label><label>Alle<input type="time" name="t" value="${esc(s.to)}" required></label></div>
   <p class="small mute" style="margin:0">Se la fine viene prima dell’inizio la fascia passa la mezzanotte; con orari uguali vale tutto il giorno.</p>
   <div class="row" style="justify-content:space-between"><div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>${isNew ? '' : `<button type="button" class="ghost" data-a="slotdel" data-id="${esc(s.id)}">Elimina</button>`}</div>`,
    f => {
      const days = [0, 1, 2, 3, 4, 5, 6].filter(i => f['d' + i]);
      if (!f.n.trim()) return 'Serve un nome';
      if (!days.length) return 'Scegli almeno un giorno';
      put({ ...s, name: f.n.trim(), days, from: f.f, to: f.t });
    }
  );
}
function editBudget() {
  const st = sett(),
    ps = projects().filter(p => !p.archived);
  modal(
    `<h2>Assegna le ore della settimana</h2><div class="grid2"><label>Tetto al lavoro (ore/settimana)<input type="number" name="cap" min="0" max="120" step="0.5" value="${esc(st.cap)}"></label><label>Ore sveglie al giorno<input type="number" name="aw" min="8" max="24" step="0.5" value="${esc(st.awake || 17)}"></label></div>
   <div class="small mute">Per ogni progetto: ore a settimana e tipo (minimo da raggiungere o tetto da non superare). Lascia vuoto per nessun obiettivo.</div>
   ${
     ps
       .map(p => {
         const g = (st.goals || {})[p.id] || {};
         return `<div class="row">${pchip(p)}<span class="small mute">${esc(ambitoOf({ project: p.id, tags: [] }))}</span><span style="flex:1"></span><input type="number" name="h_${esc(p.id)}" min="0" max="120" step="0.5" value="${g.h ? esc(g.h) : ''}" style="width:90px" aria-label="Ore ${esc(p.name)}"><select name="t_${esc(p.id)}" style="width:auto"><option value="min"${g.t !== 'max' ? ' selected' : ''}>minimo</option><option value="max"${g.t === 'max' ? ' selected' : ''}>tetto</option></select></div>`;
       })
       .join('') || '<p class="small mute">Crea prima i progetti, anche quelli personali.</p>'
   }
   <div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      const goals = { ...(st.goals || {}) };
      ps.forEach(p => {
        const h = +f['h_' + p.id];
        if (h > 0) goals[p.id] = { h, t: f['t_' + p.id] === 'max' ? 'max' : 'min' };
        else delete goals[p.id];
      });
      put({ ...sett(), cap: Math.max(0, +f.cap || 0), awake: Math.min(24, Math.max(8, +f.aw || 17)), goals });
    }
  );
}
async function preset() {
  for (const [n, d, f, t] of [
    ['Mattina per me', [0, 1, 2, 3, 4], '06:00', '08:00'],
    ['Pausa pranzo', [0, 1, 2, 3, 4], '13:00', '14:00'],
    ['Pilates', [1], '18:30', '20:30'],
    ['Sera', [0, 1, 2, 3, 4, 6], '19:30', '06:00'],
    ['Weekend', [5, 6], '00:00', '00:00']
  ])
    await put({ id: uid('sl'), kind: 'slot', name: n, days: d, from: f, to: t });
  let casa = list('project').find(p => /casa nuova/i.test(p.name));
  if (!casa) {
    casa = { id: uid('p'), kind: 'project', name: 'Casa nuova', code: '', color: PAL[4], ambito: 'privato' };
    await put(casa);
  }
  const st = sett();
  await put({ ...st, cap: st.cap || 35, goals: { ...(st.goals || {}), [casa.id]: { h: 10, t: 'min' } } });
  status('Settimana tipo proposta: modifica pure ogni fascia.');
}

/* ---------- timer: sessioni, pause e ripresa ---------- */
function stopRunning(t) {
  const now = t || Date.now();
  let n = 0;
  for (const e of list('entry')) {
    const i = (e.sessions || []).findIndex(s => !s[1]);
    if (i >= 0) {
      const ss = e.sessions.map((s, j) => (j === i ? [s[0], Math.max(now, s[0] + 1000)] : s));
      put({ ...e, sessions: ss });
      n++;
    }
  }
  if (n) timerChanged();
}
// o: {project,title} per una entry nuova, oppure {id} per riprendere una entry esistente
async function startTimer(o, force) {
  const sl = inSlot(Date.now()),
    target = o.id ? docs[o.id] : { project: o.project, tags: [] };
  if (!force && sl && target && sph({ e: target }) === 'lavoro') {
    modal(
      `<h2>Sei nella fascia “${esc(sl.s.name)}”</h2><p>Dalle ${esc(sl.s.from)} alle ${esc(sl.s.to)} questo tempo è tuo. Vuoi davvero avviare un lavoro adesso?</p><div class="row"><button type="button" class="ghost" data-a="close">No, lascio stare</button><button>Avvia comunque</button></div>`,
      () => {
        startTimer(o, true).then(ok => {
          if (ok && o.go) location.hash = 'tracker';
        });
      }
    );
    return false;
  }
  const now = Date.now();
  stopRunning(now);
  if (o.id && docs[o.id]) {
    const e = docs[o.id];
    put({ ...e, sessions: [...(e.sessions || []), [now, null]] });
  } else {
    const id = newId(now);
    put({ id, kind: 'entry', at: now, sessions: [[now, null]], title: o.title || '', project: o.project || '', tags: [], note: '' });
  }
  buzz(35);
  requestAnimationFrame(() => {
    const b = document.querySelector('.tktop .playb');
    if (b) {
      b.classList.remove('pop');
      void b.offsetWidth;
      b.classList.add('pop');
    }
  });
  day = dkey(now);
  timerChanged();
  return true;
}

/* ---------- REPORT: riepilogo come in Toggl (filtri, ore per giorno, distribuzione, dettaglio) ---------- */
const DIMS = [
  ['progetto', 'Progetti'],
  ['committente', 'Committenti'],
  ['ambito', 'Ambiti'],
  ['tag', 'Tag'],
  ['descrizione', 'Descrizioni'],
  ['giorno', 'Giorni'],
  ['persona', 'Persone']
];
let rpx = (() => {
    let o = {};
    try {
      o = JSON.parse(localStorage.getItem('aika-report')) || {};
    } catch (e) {}
    return { slice: o.slice || 'progetto', by: o.by || 'progetto', sub: o.sub ?? 'descrizione' };
  })(),
  ropen = new Set();
const rfil = { clients: [], projects: [], tags: [], ambiti: [], q: '' };
const saveRpx = () => {
  try {
    localStorage.setItem('aika-report', JSON.stringify(rpx));
  } catch (e) {}
};
// gruppo di una sessione per una dimensione: chiave, etichetta, colore
function gby(x, by) {
  const e = x.e || x,
    cs = sett().colors || {};
  if (by === 'descrizione') {
    const t = (x.title || e.title || '').trim();
    return { by, k: low(t), label: t || '(senza descrizione)', color: proj(x.project).color };
  }
  if (by === 'persona') {
    const t = teamOf(e.vault),
      a = e.vault ? e.author || '' : '',
      m = t && (t.settings.members || []).find(x => x.sigla === a);
    return {
      by,
      k: a || '~io',
      label: !e.vault || a === mySigla(e) ? 'Io' : m ? m.name : a.toUpperCase() || '?',
      color: !e.vault || a === mySigla(e) ? '#2f6fde' : autoColor(a)
    };
  }
  if (by === 'giorno') {
    const k = dkey(x.start || e.at);
    return { by, k, label: fday(fromKey(k), { weekday: 'short', day: 'numeric', month: 'short' }), color: '#8a8a84' };
  }
  if (by === 'committente') {
    const c = proj(x.project).client || '';
    return { by, k: c, label: c || 'Senza committente', color: c ? (cs.client || {})[c] || autoColor(c) : NOC };
  }
  if (by === 'ambito') {
    const a = x.amb || ambitoOf(e);
    return {
      by,
      k: a,
      label: a,
      color: (cs.ambito || {})[a] || (low(a) === 'lavoro' ? '#2f6fde' : low(a) === 'privato' ? '#e67700' : autoColor(a))
    };
  }
  if (by === 'tag') {
    const t = (e.tags || [])[0] || '';
    return { by, k: t, label: t ? '#' + t : 'Senza tag', color: t ? (cs.tag || {})[t] || autoColor(t) : NOC };
  }
  const p = proj(x.project);
  return { by: 'progetto', k: x.project || '', label: p.name, sub: p.client, color: p.color };
}
function range() {
  const now = Date.now(),
    d = new Date(now);
  const g = new Date(fromKey(day));
  if (rp.per === 'week') {
    const a = monday(fromKey(day));
    return [a, addDays(a, 7)];
  }
  if (rp.per === 'month') {
    return [new Date(g.getFullYear(), g.getMonth(), 1).getTime(), new Date(g.getFullYear(), g.getMonth() + 1, 1).getTime()];
  }
  if (rp.per === 'year') {
    return [new Date(g.getFullYear(), 0, 1).getTime(), new Date(g.getFullYear() + 1, 0, 1).getTime()];
  }
  const a = rp.from ? fromKey(rp.from) : addDays(monday(now), -28),
    b = rp.to ? addDays(fromKey(rp.to), 1) : addDays(monday(now), 7);
  return [a, Math.max(b, a + 864e5)];
}
const rMatch = x => {
  const e = x.e || x,
    p = proj(x.project);
  if (rfil.projects.length && !rfil.projects.includes(x.project || '')) return false;
  if (rfil.clients.length && !rfil.clients.includes(p.client || '')) return false;
  if (rfil.tags.length && !(e.tags || []).some(t => rfil.tags.includes(t)) && !(rfil.tags.includes('') && !(e.tags || []).length))
    return false;
  if (rfil.ambiti.length && !rfil.ambiti.includes(x.amb || ambitoOf(e))) return false;
  if (rfil.q) {
    const h = low((x.title || e.title || '') + ' ' + (e.note || ''));
    if (
      !low(rfil.q)
        .split(/\s+/)
        .filter(Boolean)
        .every(w => h.includes(w))
    )
      return false;
  }
  return true;
};
function reportData() {
  const [a, b] = range(),
    now = Date.now();
  const es = segs()
    .filter(x => x.start < b && (x.end || now) > a && rMatch(x))
    .map(x => ({ ...x, ms: inSpan(x, a, b, now) }))
    .filter(x => x.ms > 0);
  const ps = plans().filter(p => {
    const t = fromKey(p.date);
    return t >= a && t < b && rMatch(p);
  });
  const ns = notes().filter(e => !isClose(e) && e.note && e.start >= a && e.start < b && rMatch(e));
  const T = es.reduce((s, x) => s + x.ms, 0),
    P = ps.reduce((s, p) => s + p.hours, 0) * H;
  const th = new Map();
  ns.forEach(e => thOf(e).forEach((l, k) => th.set(k, { l, n: (th.get(k)?.n || 0) + 1 })));
  const elapsed = Math.max(1, Math.round((Math.min(b, addDays(fromKey(dkey(now)), 1)) - a) / 864e5));
  return { a, b, es, ps, ns, T, P, th, elapsed: a > now ? Math.round((b - a) / 864e5) : elapsed };
}
const group = (list, by, val) => {
  const m = new Map();
  list.forEach(x => {
    const g = gby(x, by);
    const o = m.get(g.k) || { g, v: 0, items: [] };
    o.v += val(x);
    o.items.push(x);
    m.set(g.k, o);
  });
  return [...m.values()].sort((p, q) => q.v - p.v);
};
const hdec = ms => {
  const h = ms / H;
  return (h >= 10 ? h.toFixed(1) : h.toFixed(2)).replace(/\.?0+$/, '').replace('.', ',') + ' h';
};

// ore per giorno (o per settimana / mese se il periodo è lungo), con il pianificato come contorno
function rBars(d) {
  const nd = Math.round((d.b - d.a) / 864e5),
    unit = nd <= 31 ? 'd' : nd <= 190 ? 'w' : 'm',
    bk = [];
  for (let t = d.a; t < d.b;) {
    const n =
      unit === 'd'
        ? addDays(t, 1)
        : unit === 'w'
          ? addDays(t, 7)
          : new Date(new Date(t).getFullYear(), new Date(t).getMonth() + 1, 1).getTime();
    bk.push({ a: t, b: Math.min(n, d.b), v: 0, p: 0 });
    t = n;
  }
  d.es.forEach(x =>
    bk.forEach(k => {
      k.v += inSpan(x, k.a, k.b, Date.now());
    })
  );
  d.ps.forEach(p => {
    const t = fromKey(p.date),
      k = bk.find(k => t >= k.a && t < k.b);
    if (k) k.p += p.hours * H;
  });
  const mx = Math.max(H, ...bk.map(k => Math.max(k.v, k.p))),
    step = [1, 2, 4, 5, 10, 20, 25, 50, 100, 200, 500].find(s => mx / H / s <= 5) || 1000,
    top = Math.ceil(mx / H / step) * step * H;
  const W = 760,
    Hh = 330,
    L = 40,
    B = 34,
    bw = (W - L) / bk.length,
    y = v => Hh - B - (v / top) * (Hh - B - 22);
  const lbl = k =>
    unit === 'd'
      ? nd <= 7
        ? `<tspan font-weight="600">${esc(new Date(k.a).toLocaleDateString('it-IT', { weekday: 'short' }))}</tspan> ${new Date(k.a).getDate()}`
        : new Date(k.a).getDate()
      : unit === 'w'
        ? fday(k.a, { day: 'numeric', month: 'short' })
        : MESI[new Date(k.a).getMonth()];
  const every = Math.ceil(bk.length / (unit === 'd' && nd > 7 ? 16 : 14));
  return `<svg class="rbars" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Ore per ${unit === 'd' ? 'giorno' : unit === 'w' ? 'settimana' : 'mese'}">
   ${[...Array(Math.round(top / H / step) + 1)]
     .map((_, i) => {
       const v = i * step * H;
       return `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="ax">${i * step}h</text>`;
     })
     .join('')}
   ${bk
     .map((k, i) => {
       const x = L + i * bw,
         w = Math.max(2, bw * 0.62),
         cx = x + (bw - w) / 2;
       return `<g><title>${esc(fday(k.a, { weekday: 'short', day: 'numeric', month: 'short' }))}${unit !== 'd' ? ' →' : ''}: ${fdur(k.v)}${k.p ? ` (previste ${fdur(k.p)})` : ''}</title>
     ${k.p ? `<rect x="${cx - 1}" y="${y(k.p)}" width="${w + 2}" height="${y(0) - y(k.p)}" class="pl" rx="3"/>` : ''}
     ${k.v ? `<rect x="${cx}" y="${y(k.v)}" width="${w}" height="${y(0) - y(k.v)}" class="bv" rx="3"/>` : ''}
     ${k.v && bw >= 22 ? `<text x="${cx + w / 2}" y="${y(k.v) - 6}" text-anchor="middle" class="vl">${hdec(k.v)}</text>` : ''}
     ${i % every === 0 ? `<text x="${x + bw / 2}" y="${Hh - 12}" text-anchor="middle" class="ax">${lbl(k)}</text>` : ''}</g>`;
     })
     .join('')}
   <line x1="${L}" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="base"/></svg>`;
}

// ciambella della distribuzione
function rDonut(d) {
  const gs = group(d.es, rpx.slice, x => x.ms),
    T = d.T || 1,
    R = 90,
    r = 58,
    C = 130;
  let acc = 0;
  const top = gs.slice(0, 9),
    rest = gs.slice(9).reduce((s, o) => s + o.v, 0);
  if (rest) top.push({ g: { k: '~', label: 'Altri', color: '#9a9a94' }, v: rest });
  const arc = (a0, a1) => {
    const p = (a, rr) => [C + rr * Math.sin(a), C - rr * Math.cos(a)],
      [x0, y0] = p(a0, R),
      [x1, y1] = p(a1, R),
      [x2, y2] = p(a1, r),
      [x3, y3] = p(a0, r),
      l = a1 - a0 > Math.PI ? 1 : 0;
    return `M${x0} ${y0}A${R} ${R} 0 ${l} 1 ${x1} ${y1}L${x2} ${y2}A${r} ${r} 0 ${l} 0 ${x3} ${y3}Z`;
  };
  const segs2 = top
    .map(o => {
      const a0 = (acc / T) * 2 * Math.PI;
      acc += o.v;
      const a1 = Math.min((acc / T) * 2 * Math.PI, 2 * Math.PI - 1e-4),
        m = (a0 + a1) / 2,
        pc = (o.v / T) * 100;
      return `<path d="${arc(a0, a1)}" fill="${esc(o.g.color)}" class="sl"><title>${esc(o.g.label)}: ${fdur(o.v)} (${pc.toFixed(1).replace('.', ',')}%)</title></path>${pc >= 4 ? `<text x="${C + (R + 22) * Math.sin(m)}" y="${C - (R + 22) * Math.cos(m) + 4}" text-anchor="middle" class="pc">${pc.toFixed(1).replace('.', ',')}%</text>` : ''}`;
    })
    .join('');
  return `<svg class="rdonut" viewBox="0 0 260 260" role="img" aria-label="Distribuzione">${d.T ? segs2 : `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="var(--line)" stroke-width="${R - r}"/>`}
   <text x="${C}" y="${C + 2}" text-anchor="middle" class="tot" style="font-size:${clock(d.T).length > 8 ? 19 : 24}px">${clock(d.T)}</text><text x="${C}" y="${C + 22}" text-anchor="middle" class="ax">${esc((DIMS.find(x => x[0] === rpx.slice) || [])[1] || '').toUpperCase()}</text></svg>
   <div class="rleg">${top.map(o => `<span><i style="background:${esc(o.g.color)}"></i>${esc(o.g.label)} <b>${((o.v / T) * 100).toFixed(1).replace('.', ',')}%</b></span>`).join('')}</div>`;
}

function rTable(d) {
  const gs = group(d.es, rpx.by, x => x.ms),
    T = d.T || 1,
    pl = new Map();
  d.ps.forEach(p => {
    const k = gby(p, rpx.by).k;
    pl.set(k, (pl.get(k) || 0) + p.hours * H);
  });
  const hasP = d.ps.length > 0;
  const row = (o, lvl, key) => {
    const open = ropen.has(key),
      canOpen = lvl === 0 && rpx.sub && rpx.sub !== rpx.by;
    return `<div class="rtr lvl${lvl}${open ? ' open' : ''}"${canOpen ? ` data-a="rtog" data-k="${esc(key)}" role="button" tabindex="0" aria-expanded="${open}"` : ''}>
     <span class="rtn">${canOpen ? `<span class="chev">${svgi('<path d="M9 6l6 6-6 6"/>')}</span>` : '<span class="chev"></span>'}${lvl === 0 || rpx.sub !== 'descrizione' ? `<i style="background:${esc(o.g.color)}"></i>` : ''}<span class="rtl"><span class="lb" style="${lvl === 0 && o.g.by === 'progetto' ? `--c:${esc(o.g.color)}` : ''}">${esc(o.g.label)}</span><span class="rts mute">${o.g.sub ? `<span class="rsb">${esc(o.g.sub)}</span>` : ''}${lvl === 0 ? `<span class="rcn">(${o.items.length})</span>` : ''}</span></span></span>
     <span class="rtd">${clock(o.v)}</span><span class="rtp"><span class="pbarx"><i style="width:${(o.v / T) * 100}%;background:${esc(o.g.color)}"></i></span><span class="pcv">${((o.v / T) * 100).toFixed(2).replace('.', ',')}%</span></span>${hasP ? `<span class="rtd mute">${lvl === 0 && pl.get(o.g.k) ? fdur(pl.get(o.g.k)) : ''}</span>` : ''}</div>
     ${
       open
         ? group(o.items, rpx.sub, x => x.ms)
             .map(s => row(s, 1, key + '|' + s.g.k))
             .join('')
         : ''
     }`;
  };
  const sel = (id, v, opts) =>
    `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}"${v === k ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  return `<div class="rcard"><div class="rch"><h2>Dettaglio</h2><span class="edsp"></span><label class="rsel">Raggruppa per ${sel('rby', rpx.by, DIMS)}</label><label class="rsel">e poi ${sel('rsub', rpx.sub, [['', '—'], ...DIMS])}</label></div>
   <div class="rtable"><div class="rtr rth"><span>${esc((DIMS.find(x => x[0] === rpx.by) || [])[1])}${rpx.sub ? ' | ' + esc((DIMS.find(x => x[0] === rpx.sub) || [])[1]) : ''}</span><span class="rtd">Durata</span><span class="rtp">%</span>${hasP ? '<span class="rtd">Previste</span>' : ''}</div>
   ${gs.map(o => row(o, 0, o.g.k)).join('') || '<div class="empty">Nessun tempo registrato con questi filtri.</div>'}</div></div>`;
}

function rChips() {
  const n = k => rfil[k].length,
    c = (k, l, ic) =>
      `<button type="button" class="rchip${n(k) ? ' on' : ''}" data-a="rfil" data-k="${k}">${svgi(ic)}${l}${n(k) ? ` · ${n(k)}` : ''}</button>`;
  return `<div class="rchips">${c('clients', 'Committente', '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-4 4-6 7-6s6 2 7 6"/>')}${c('projects', 'Progetto', I_FOLD)}${c('tags', 'Tag', '<path d="M4 12V5a1 1 0 0 1 1-1h7l8 8-8 8z"/><circle cx="8.5" cy="8.5" r="1.3"/>')}${c('ambiti', 'Ambito', '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 3 2.5 13 0 16"/>')}
   <label class="rq">${svgi('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>')}<input type="search" id="rq" value="${esc(rfil.q)}" placeholder="Descrizione o appunti" aria-label="Filtra per descrizione"></label>
   ${['clients', 'projects', 'tags', 'ambiti'].some(n) || rfil.q ? '<button type="button" class="link" data-a="rclear">Togli i filtri</button>' : ''}</div>`;
}
function rFilterDialog(k) {
  const [a, b] = range(),
    now = Date.now(),
    inR = segs().filter(x => x.start < b && (x.end || now) > a);
  let items;
  if (k === 'projects')
    items = list('project')
      .map(p => ({ v: p.id, l: p.name, s: p.client, c: p.color }))
      .concat([{ v: '', l: 'Senza progetto', c: NOC }]);
  else if (k === 'clients')
    items = [...new Set(list('project').map(p => p.client || ''))].map(c => ({ v: c, l: c || 'Senza committente' }));
  else if (k === 'tags')
    items = [...new Set(list('entry').flatMap(e => e.tags || []))].map(t => ({ v: t, l: '#' + t })).concat([{ v: '', l: 'Senza tag' }]);
  else items = knownAmbiti().map(x => ({ v: x, l: x }));
  const used = new Map();
  inR.forEach(x => {
    const v = k === 'projects' ? x.project || '' : k === 'clients' ? proj(x.project).client || '' : k === 'ambiti' ? x.amb : null;
    if (v != null) used.set(v, (used.get(v) || 0) + dur(x));
    if (k === 'tags') ((x.tags || []).length ? x.tags : ['']).forEach(t => used.set(t, (used.get(t) || 0) + dur(x)));
  });
  items.sort((p, q) => (used.get(q.v) || 0) - (used.get(p.v) || 0) || String(p.l).localeCompare(String(q.l)));
  const title = { projects: 'Progetto', clients: 'Committente', tags: 'Tag', ambiti: 'Ambito' }[k];
  modal(
    `<h2>Filtra per ${title.toLowerCase()}</h2><input type="search" id="rfq" placeholder="Cerca" autocomplete="off" aria-label="Cerca">
   <div class="rflist">${items.map((it, i) => `<label class="rfi" data-l="${esc(low(it.l + ' ' + (it.s || '')))}"><input type="checkbox" name="v${i}" value="${esc(it.v)}"${rfil[k].includes(it.v) ? ' checked' : ''}>${it.c ? `<i style="background:${esc(it.c)}"></i>` : ''}<span>${esc(it.l)}${it.s ? ` <span class="mute">• ${esc(it.s)}</span>` : ''}</span><span class="mute small">${used.get(it.v) ? fdur(used.get(it.v)) : ''}</span></label>`).join('')}</div>
   <div class="row"><button>Applica</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      rfil[k] = Object.keys(f)
        .filter(n => /^v\d+$/.test(n))
        .map(n => f[n]);
      ropen.clear();
      render();
    }
  );
}

// esportazione PDF: la pagina del report in versione da stampa (il browser la salva come PDF)
let rprint = null;
function rPdfDialog() {
  const [a, b] = range(),
    o = rprint || {};
  modal(
    `<h2>Esporta il report in PDF</h2>
   <label>Titolo<input name="t" value="${esc(o.t || 'Report ore')}"></label>
   <label>Sottotitolo (facoltativo)<input name="s" value="${esc(o.s || '')}" placeholder="Es. per Il Prisma, commessa Salesforce"></label>
   <div class="grid2"><label class="swt"><input type="checkbox" name="g" checked> <span>Grafici</span></label><label class="swt"><input type="checkbox" name="x" checked> <span>Dettaglio completo (con il secondo livello aperto)</span></label>
   <label class="swt"><input type="checkbox" name="n"${d0Notes() ? ' checked' : ''}> <span>Sintesi degli appunti</span></label><label class="swt"><input type="checkbox" name="e"> <span>Elenco di tutte le voci</span></label></div>
   <p class="small mute" style="margin:0">Si apre la finestra di stampa: scegli «Salva come PDF». Periodo e filtri sono quelli attivi nel report (${esc(fday(a, { day: 'numeric', month: 'short' }))} – ${esc(fday(b - 1, { day: 'numeric', month: 'short', year: 'numeric' }))}).</p>
   <div class="row"><button>Crea il PDF</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      rprint = { t: f.t.trim() || 'Report ore', s: f.s.trim(), g: !!f.g, x: !!f.x, n: !!f.n, e: !!f.e };
      close();
      const old = document.title;
      document.title = `${rprint.t} ${dkey(a)} – ${dkey(b - 1)}`;
      document.body.classList.add('printing');
      render();
      const done = () => {
        document.title = old;
        document.body.classList.remove('printing');
        rprint = { ...rprint, on: false };
        render();
        window.removeEventListener('afterprint', done);
      };
      window.addEventListener('afterprint', done);
      setTimeout(() => window.print(), 120);
    }
  );
}
const d0Notes = () => reportData().ns.length > 0;
function rPrintHead(d) {
  const f = [];
  if (rfil.clients.length) f.push('committente: ' + rfil.clients.map(x => x || 'nessuno').join(', '));
  if (rfil.projects.length) f.push('progetto: ' + rfil.projects.map(id => proj(id).name).join(', '));
  if (rfil.tags.length) f.push('tag: ' + rfil.tags.map(t => (t ? '#' + t : 'nessuno')).join(', '));
  if (rfil.ambiti.length) f.push('ambito: ' + rfil.ambiti.join(', '));
  if (rfil.q) f.push('testo: “' + rfil.q + '”');
  if (ctx !== 'completo') f.push('contesto: ' + ctx);
  return `<header class="phead1"><div><h1>${esc(rprint.t)}</h1>${rprint.s ? `<p class="psub">${esc(rprint.s)}</p>` : ''}<p class="pmeta">${esc(fday(d.a, { day: 'numeric', month: 'long', year: 'numeric' }))} – ${esc(fday(d.b - 1, { day: 'numeric', month: 'long', year: 'numeric' }))}${f.length ? ' · ' + esc(f.join(' · ')) : ''}</p></div><div class="pgen">Aika · creato il ${esc(fday(Date.now(), { day: 'numeric', month: 'long', year: 'numeric' }))} alle ${hm(Date.now())}</div></header>`;
}
function rEntries(d) {
  const by = new Map();
  d.es.forEach(x => {
    const k = dkey(x.start);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(x);
  });
  return `<div class="rcard pentries"><div class="rch"><h2>Voci</h2></div><table class="ptab"><thead><tr><th>Data</th><th>Orario</th><th>Progetto</th><th>Attività</th><th class="r">Durata</th></tr></thead><tbody>${[
    ...by
  ]
    .sort((p, q) => (p[0] < q[0] ? -1 : 1))
    .map(([k, xs]) =>
      xs
        .sort((p, q) => p.start - q.start)
        .map(
          (x, i) =>
            `<tr><td>${i ? '' : esc(fday(fromKey(k), { weekday: 'short', day: 'numeric', month: 'short' }))}</td><td>${hm(x.start)}–${x.end ? hm(x.end) : '…'}</td><td>${esc(proj(x.project).name)}</td><td>${esc(x.title || '')}</td><td class="r">${clock(x.ms)}</td></tr>`
        )
        .join('')
    )
    .join('')}<tr class="ptot"><td colspan="4">Totale</td><td class="r">${clock(d.T)}</td></tr></tbody></table></div>`;
}
function vReport() {
  const d = reportData();
  if (rprint && document.body.classList.contains('printing')) {
    const keep = new Set(ropen);
    if (rprint.x) group(d.es, rpx.by, x => x.ms).forEach(o => ropen.add(o.g.k));
    const html = `${rPrintHead(d)}<div class="rkpis"><div><span>Ore totali</span><b>${clock(d.T)}</b></div>${d.P ? `<div><span>Previste</span><b>${fdur(d.P)}</b></div>` : ''}<div><span>Media giornaliera</span><b>${(d.T / d.elapsed / H).toFixed(2).replace('.', ',')} ore</b></div><div><span>Voci</span><b>${d.es.length}</b></div></div>
     ${rprint.g ? `<div class="rgrid"><div class="rcard"><div class="rch"><h2>Durata per ${Math.round((d.b - d.a) / 864e5) <= 31 ? 'giorno' : Math.round((d.b - d.a) / 864e5) <= 190 ? 'settimana' : 'mese'}</h2></div>${rBars(d)}</div><div class="rcard"><div class="rch"><h2>Distribuzione per ${esc(((DIMS.find(x => x[0] === rpx.slice) || [])[1] || '').toLowerCase())}</h2></div>${rDonut(d)}</div></div>` : ''}
     ${rTable(d)}${rprint.e ? rEntries(d) : ''}${
       rprint.n && d.ns.length
         ? `<div class="rcard"><div class="rch"><h2>Sintesi degli appunti</h2></div>${group(d.ns, 'progetto', () => 1)
             .map(
               o =>
                 `<h3 style="margin:14px 0 4px">${esc(o.g.label)}</h3>${o.items
                   .sort((x, y) => x.start - y.start)
                   .map(
                     e =>
                       `<div class="step"><div class="small"><b>${esc(fday(e.start))}</b></div><div><div style="font-weight:600">${esc(e.title || 'Senza titolo')}</div><div class="note">${rnote(e.note, e)}</div></div></div>`
                   )
                   .join('')}`
             )
             .join('')}</div>`
         : ''
     }`;
    ropen.clear();
    keep.forEach(k => ropen.add(k));
    return `<div class="rprint">${html}</div>`;
  }

  const wo = Math.round((monday(fromKey(day)) - monday(Date.now())) / (7 * 864e5)),
    lbl =
      rp.per === 'week'
        ? (wo === 0
            ? 'Questa settimana'
            : wo === -1
              ? 'Settimana scorsa'
              : fday(d.a, { day: 'numeric', month: 'short' }) +
                ' – ' +
                fday(d.b - 1, { day: 'numeric', month: 'short', year: 'numeric' })) +
          ' · S' +
          isoWeek(d.a)
        : rp.per === 'month'
          ? new Date(d.a).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
          : rp.per === 'year'
            ? String(new Date(d.a).getFullYear())
            : fday(d.a, { day: 'numeric', month: 'short' }) + ' – ' + fday(d.b - 1, { day: 'numeric', month: 'short', year: 'numeric' });
  const ah = d.T / d.elapsed;
  return `<div class="rtop"><h1>Report</h1><span class="edsp"></span><div class="ract"><button type="button" data-a="rpdf">Esporta PDF</button><button type="button" class="ghost" data-a="prisma">Report Prisma</button><button type="button" class="ghost" data-a="utopen">Foglio ore UT</button><button type="button" class="ghost" data-a="cmd">Copia testo</button><button type="button" class="ghost" data-a="ccsv">Copia CSV</button><button type="button" class="ghost" data-a="dcsv">Scarica CSV</button></div></div>
   <div class="tkbar rbar"><div class="tknav">${rp.per === 'custom' ? `<input type="date" id="rfrom" value="${rp.from}" aria-label="Dal"><span>–</span><input type="date" id="rto" value="${rp.to}" aria-label="Al">` : `<button type="button" class="ghost sm" data-a="rprev" aria-label="Precedente">‹</button><span class="tkdate">${svgi(I_CAL)}<span>${esc(lbl)}</span></span><button type="button" class="ghost sm" data-a="rnext" aria-label="Successivo">›</button>`}</div>
    <select id="rper" aria-label="Periodo" style="width:auto"><option value="week"${rp.per === 'week' ? ' selected' : ''}>Settimana</option><option value="month"${rp.per === 'month' ? ' selected' : ''}>Mese</option><option value="year"${rp.per === 'year' ? ' selected' : ''}>Anno</option><option value="custom"${rp.per === 'custom' ? ' selected' : ''}>Intervallo</option></select>
    ${rChips()}</div>
   <div class="rkpis"><div><span>Ore totali</span><b>${clock(d.T)}</b></div><div><span>Previste</span><b>${d.P ? fdur(d.P) : '–'}</b></div><div><span>Media giornaliera</span><b>${(ah / H).toFixed(2).replace('.', ',')} ore</b></div><div><span>Appunti · temi</span><b>${d.ns.length} · ${d.th.size}</b></div></div>
   <div class="rgrid"><div class="rcard"><div class="rch"><h2>Durata per ${Math.round((d.b - d.a) / 864e5) <= 31 ? 'giorno' : Math.round((d.b - d.a) / 864e5) <= 190 ? 'settimana' : 'mese'}</h2>${d.P ? '<span class="small mute">riquadro chiaro: previste</span>' : ''}</div>${rBars(d)}</div>
    <div class="rcard"><div class="rch"><h2>Distribuzione</h2><span class="edsp"></span><label class="rsel">per <select id="rslice">${DIMS.filter(
      x => x[0] !== 'giorno'
    )
      .map(([k, l]) => `<option value="${k}"${rpx.slice === k ? ' selected' : ''}>${l}</option>`)
      .join('')}</select></label></div>${rDonut(d)}</div></div>
   ${rTable(d)}
   <div class="rcard"><div class="rch"><h2>Sintesi degli appunti</h2></div>
   ${
     d.th.size
       ? `<div style="margin-bottom:8px">${[...d.th]
           .sort((a, b) => b[1].n - a[1].n)
           .map(
             ([k, v]) =>
               `<button type="button" class="tag" data-a="theme" data-k="${esc(k)}">${esc(v.l)} <span class="mute">&nbsp;${v.n}</span></button>`
           )
           .join('')}</div>`
       : ''
   }
   ${
     group(d.ns, 'progetto', () => 1)
       .map(
         o =>
           `<h3 style="margin:18px 0 4px">${pchip(o.g.k ? proj(o.g.k) : NOP)}</h3>${o.items
             .sort((x, y) => x.start - y.start)
             .map(
               e =>
                 `<div class="step"><div class="small"><b>${esc(fday(e.start))}</b>${(e.sessions || []).length ? ' · ' + fdur(edur(e)) : ''}</div><div><div style="font-weight:500;cursor:pointer" data-a="edit" data-id="${esc(e.id)}">${esc(e.title || 'Senza titolo')}</div><div class="note clip">${rnote(e.note, e)}</div></div></div>`
             )
             .join('')}`
       )
       .join('') || '<div class="empty">Nessun appunto nel periodo.</div>'
   }</div>`;
}
function reportMd() {
  const d = reportData(),
    gs = group(d.es, rpx.by, x => x.ms);
  let s = `# Report ${fday(d.a, { day: 'numeric', month: 'long', year: 'numeric' })} – ${fday(d.b - 1, { day: 'numeric', month: 'long', year: 'numeric' })}\n\nOre ${fdur(d.T)}${d.P ? ` · previste ${fdur(d.P)}` : ''}${ctx !== 'completo' ? ` · contesto: ${ctx}` : ''}\n\n## Per ${((DIMS.find(x => x[0] === rpx.by) || [])[1] || '').toLowerCase()}\n`;
  gs.forEach(o => {
    s += `- ${o.g.label}: ${fdur(o.v)} (${((o.v / (d.T || 1)) * 100).toFixed(1).replace('.', ',')}%)\n`;
    if (rpx.sub && rpx.sub !== rpx.by) group(o.items, rpx.sub, x => x.ms).forEach(q => (s += `  - ${q.g.label}: ${fdur(q.v)}\n`));
  });
  if (d.th.size) s += `\n## Temi\n${[...d.th.values()].map(v => `${v.l} (${v.n})`).join(', ')}\n`;
  if (d.ns.length) {
    s += '\n## Appunti\n';
    group(d.ns, 'progetto', () => 1).forEach(o => {
      s += `\n### ${o.g.label}\n`;
      o.items.forEach(e => (s += `- ${fday(e.start)} — ${e.title || 'Senza titolo'}: ${e.note.replace(/\s+/g, ' ').trim()}\n`));
    });
  }
  return s;
}
function reportCsv() {
  const d = reportData();
  const c = v => '"' + String(v).replace(/"/g, '""') + '"';
  return (
    'entry;data;inizio;fine;progetto;committente;ambito;attivita;tag;ore;appunti\n' +
    d.es
      .map(e =>
        [
          e.id,
          dkey(e.start),
          hm(e.start),
          e.end ? hm(e.end) : '',
          proj(e.project).name,
          proj(e.project).client || '',
          e.amb,
          e.title || '',
          (e.tags || []).join(' '),
          (e.ms / H).toFixed(2).replace('.', ','),
          (e.note || '').replace(/\s+/g, ' ')
        ]
          .map(c)
          .join(';')
      )
      .join('\n')
  );
}

function editRule(i) {
  const st = sett(),
    r = i != null ? st.rules[i] : { project: '', tag: '', field: '', value: '', ambito: '' };
  modal(
    `<h2>${i != null ? 'Regola' : 'Nuova regola'}</h2>
   <div class="grid2"><label>Se il progetto è<select name="p"><option value="">—</option>${list('project')
     .sort((a, b) => a.name.localeCompare(b.name))
     .map(p => `<option${low(p.name) === low(r.project) ? ' selected' : ''}>${esc(p.name)}</option>`)
     .join('')}</select></label><label>oppure ha il tag<input name="t" value="${esc(r.tag)}" placeholder="es. ullarc"></label>
   <label>oppure il campo<select name="fk"><option value="">—</option>${fieldKeys()
     .map(x => `<option value="${esc(x.k)}"${x.k === r.field ? ' selected' : ''}>${esc(x.l)}</option>`)
     .join('')}</select></label><label>vale<input name="fv" value="${esc(r.value || '')}" placeholder="es. Goldman Sachs"></label></div>
   <label>allora l’ambito è<input name="a" list="ambiti2" value="${esc(r.ambito)}" required placeholder="es. attivismo politico"></label><datalist id="ambiti2">${knownAmbiti()
     .map(a => `<option value="${esc(a)}">`)
     .join('')}</datalist>
   <div class="row" style="justify-content:space-between"><div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>${i != null ? `<button type="button" class="ghost" data-a="ruledel" data-i="${i}">Elimina</button>` : ''}</div>`,
    f => {
      const p = f.p.trim(),
        t = f.t.trim().replace(/^#/, ''),
        a = f.a.trim(),
        fk = f.fk,
        fv = f.fv.trim();
      if (!p && !t && !(fk && fv)) return 'Scegli un progetto, un tag o un campo con il suo valore';
      if (!a) return 'Scrivi l’ambito';
      const rules = [...(st.rules || [])],
        nr = p
          ? { project: p, tag: '', field: '', value: '', ambito: a }
          : t
            ? { project: '', tag: t, field: '', value: '', ambito: a }
            : { project: '', tag: '', field: fk, value: fv, ambito: a };
      if (i != null) rules[i] = nr;
      else rules.push(nr);
      put({ ...st, rules });
    }
  );
}
function editCtx(k) {
  const st = sett(),
    c = k ? ctxs()[k] : { hide: [] },
    am = knownAmbiti();
  modal(
    `<h2>${k ? 'Contesto' : 'Nuovo contesto'}</h2><label>Nome<input name="n" value="${esc(k || '')}" required placeholder="es. lavoro, presentazione"></label>
   <div class="small mute">Ambiti da nascondere</div><div class="row">${am.map((a, i) => `<label style="display:flex;align-items:center;gap:6px;color:var(--ink)"><input type="checkbox" name="h${i}" value="${esc(a)}" ${(c.hide || []).map(low).includes(low(a)) ? 'checked' : ''} style="width:20px;min-height:20px">${esc(a)}</label>`).join('')}</div>
   <label>Altri ambiti (separati da virgola)<input name="x" value=""></label>
   <details class="nsbox"${(c.vaults || []).length || (c.clients || []).length || (c.projects || []).length ? ' open' : ''}><summary>Cosa includere in questo contesto <span class="small mute">(se lasci vuoto, vale tutto)</span></summary>
    ${teams.length ? `<div class="small mute">Vault</div><div class="row">${['personale', ...teams.map(t => t.name)].map((n, i) => `<label class="ck"><input type="checkbox" name="nv${i}" value="${esc(n)}" ${(c.vaults || []).map(low).includes(low(n)) ? 'checked' : ''}>${esc(n)}</label>`).join('')}</div>` : ''}
    ${chipField(
      'nc',
      'Solo questi committenti',
      c.clients || [],
      [
        ...new Set(
          list('project')
            .map(p => p.client)
            .filter(Boolean)
        )
      ].sort(),
      'Cerca un committente'
    )}
    ${chipField(
      'np',
      'Solo questi progetti',
      c.projects || [],
      list('project')
        .filter(p => p.name && !p.archived)
        .map(p => ({ v: p.name, c: p.color, g: p.client || '' })),
      'Cerca un progetto'
    )}</details>
   <div class="row" style="justify-content:space-between"><div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>${k && k !== 'completo' ? `<button type="button" class="ghost" data-a="ctxdel" data-k="${esc(k)}">Elimina</button>` : ''}</div>`,
    f => {
      const n = f.n.trim();
      if (!n) return 'Serve un nome';
      const hide = [
        ...am.filter((a, i) => f['h' + i]),
        ...f.x
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
      ];
      const sp = x =>
          (x || '')
            .split('\n')
            .map(y => y.trim())
            .filter(Boolean),
        vaults = teams.length ? ['personale', ...teams.map(t => t.name)].filter((x, i) => f['nv' + i]) : c.vaults || [];
      const contexts = { ...ctxs() };
      if (k && k !== n) delete contexts[k];
      contexts[n] = { hide, vaults, clients: sp(f.nc), projects: sp(f.np) };
      if (k === ctx && k !== n) setCtx(n);
      put({ ...st, contexts });
    }
  );
}
function setCtx(k) {
  ctx = k;
  try {
    localStorage.setItem('aika-contesto', k);
  } catch (e) {}
  ctxBadge();
  render();
}
function warnBadge() {
  const n = vault && ready ? vault.conflicts.length : 0;
  document.querySelectorAll('.warnb').forEach(b => {
    b.hidden = !n;
    b.innerHTML = n
      ? `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.3v.2"/></svg><span>${n}</span>`
      : '';
    b.title = b.ariaLabel = n ? `${n} ${n === 1 ? 'copia' : 'copie'} in conflitto: vedi Impostazioni` : '';
  });
}
function ctxBadge() {
  const cc = ctxs()[ctx] || {},
    on = ctx !== 'completo' && [cc.hide, cc.vaults, cc.clients, cc.projects].some(x => (x || []).length);
  document.querySelectorAll('.ctxb').forEach(b => {
    b.hidden = !ready;
    b.textContent = window.innerWidth < 600 ? ctx : on ? 'Vista: ' + ctx : 'Contesto: ' + ctx;
    b.title = 'Contesto di visualizzazione: ' + ctx;
    b.classList.toggle('on', !!on);
  });
  document.body.classList.toggle('ctxon', !!on);
}
/* ---------- CAMPO A PILLOLE con menu cercabile: scrivi per filtrare, scegli dall'elenco; il testo scritto a mano si convalida (maiuscole, accenti e spazi non contano) ---------- */
const chipNorm = x =>
  low(String(x))
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const chipO = o => (typeof o === 'string' ? { v: o } : o);
function chipField(name, label, vals, opts, ph) {
  opts = opts.map(chipO);
  return `<div class="chipf" data-name="${esc(name)}" data-opts="${esc(JSON.stringify(opts))}"><span class="chipl">${esc(label)}</span>
   <div class="chipbox">${vals.map(v => chipHtml(v, opts)).join('')}<input class="chipin" placeholder="${esc(ph || '')}" aria-label="${esc(label)}" autocomplete="off" enterkeyhint="done" role="combobox" aria-expanded="false"></div>
   <input type="hidden" name="${esc(name)}" value="${esc(vals.join('\n'))}"><div class="chiperr small" role="status"></div></div>`;
}
const chipHtml = (v, opts) => {
  const o = opts && opts.find(x => chipNorm(x.v) === chipNorm(v)),
    ok = !opts || !!o;
  return `<span class="chip${ok ? ' ok' : ' bad'}" data-v="${esc(v)}"${o && o.c ? ` style="--c:${esc(o.c)}"` : ''}>${o && o.c ? '<i></i>' : ok ? '✓ ' : '? '}${esc(v)}<button type="button" class="chipx" aria-label="Togli ${esc(v)}">×</button></span>`;
};
const chipOpts = f => JSON.parse(f.dataset.opts || '[]');
function chipSync(f) {
  f.querySelector('input[type=hidden]').value = [...f.querySelectorAll('.chip')].map(c => c.dataset.v).join('\n');
}
function chipAdd(f, v) {
  const opts = chipOpts(f),
    inp = f.querySelector('.chipin');
  if (![...f.querySelectorAll('.chip')].some(c => chipNorm(c.dataset.v) === chipNorm(v)))
    inp.insertAdjacentHTML('beforebegin', chipHtml(v, opts));
  inp.value = '';
  f.querySelector('.chiperr').textContent = '';
  chipSync(f);
  chipClose(f);
}
function chipPanel(f) {
  let pan = f.querySelector('.chippan');
  const inp = f.querySelector('.chipin'),
    q = chipNorm(inp.value),
    have = new Set([...f.querySelectorAll('.chip')].map(c => chipNorm(c.dataset.v)));
  if (!pan) {
    pan = document.createElement('div');
    pan.className = 'pppanel chippan';
    pan.setAttribute('role', 'listbox');
    f.appendChild(pan);
  }
  const os = chipOpts(f).filter(o => !have.has(chipNorm(o.v)) && (!q || chipNorm([o.v, o.g].filter(Boolean).join(' ')).includes(q)));
  os.sort(
    (a, b) =>
      (q ? (chipNorm(a.v).startsWith(q) ? 0 : 1) - (chipNorm(b.v).startsWith(q) ? 0 : 1) : 0) ||
      String(a.g || '').localeCompare(String(b.g || '')) ||
      String(a.v).localeCompare(String(b.v))
  );
  let g = null,
    html = '';
  os.slice(0, 80).forEach((o, i) => {
    if (o.g != null && o.g !== g && !q) {
      g = o.g;
      html += `<div class="ppg">${esc(g || 'Senza committente')}</div>`;
    }
    html += `<div class="ppo${i === 0 && q ? ' on' : ''}" role="option" data-v="${esc(o.v)}" style="--c:${esc(o.c || 'var(--ink)')}">${o.c ? '<i></i>' : ''}<span>${esc(o.v)}</span>${q && o.g ? `<small>${esc(o.g)}</small>` : ''}</div>`;
  });
  pan.innerHTML = html || `<div class="ppg">${q ? 'Nessun risultato per «' + esc(inp.value.trim()) + '»' : 'Niente da aggiungere'}</div>`;
  inp.setAttribute('aria-expanded', 'true');
}
function chipClose(f) {
  const pan = f && f.querySelector('.chippan');
  if (pan) pan.remove();
  const i = f && f.querySelector('.chipin');
  if (i) i.setAttribute('aria-expanded', 'false');
}
function chipCommit(inp) {
  const f = inp.closest('.chipf'),
    t = inp.value.trim().replace(/,$/, '').trim(),
    err = f.querySelector('.chiperr');
  if (!t) return;
  const on = f.querySelector('.chippan .ppo.on');
  if (on) return chipAdd(f, on.dataset.v);
  const opts = chipOpts(f).map(o => o.v),
    n = chipNorm(t);
  let hit = opts.find(o => chipNorm(o) === n);
  if (!hit) {
    const st = opts.filter(o => chipNorm(o).startsWith(n));
    if (st.length === 1) hit = st[0];
    else {
      const inc = opts.filter(o => chipNorm(o).includes(n));
      if (inc.length === 1) hit = inc[0];
      else {
        err.textContent =
          inc.length > 1
            ? `«${t}» corrisponde a più valori: scegli dall’elenco.`
            : `«${t}» non esiste. Controlla come è scritto, oppure scegli dall’elenco.`;
        return;
      }
    }
  }
  chipAdd(f, hit);
}
document.addEventListener('focusin', ev => {
  const i = ev.target;
  if (i.classList && i.classList.contains('chipin')) chipPanel(i.closest('.chipf'));
});
document.addEventListener(
  'keydown',
  ev => {
    const i = ev.target;
    if (!i.classList || !i.classList.contains('chipin')) return;
    const f = i.closest('.chipf'),
      pan = f.querySelector('.chippan');
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      if (!pan) return;
      ev.preventDefault();
      const os = [...pan.querySelectorAll('.ppo')];
      if (!os.length) return;
      let k = os.findIndex(o => o.classList.contains('on'));
      os.forEach(o => o.classList.remove('on'));
      k = ev.key === 'ArrowDown' ? Math.min(os.length - 1, k + 1) : Math.max(0, k - 1);
      os[k].classList.add('on');
      os[k].scrollIntoView({ block: 'nearest' });
      return;
    }
    if (ev.key === 'Escape' && pan) {
      ev.preventDefault();
      ev.stopPropagation();
      chipClose(f);
      return;
    }
    if (ev.key === 'Enter' || ev.key === ',') {
      ev.preventDefault();
      ev.stopPropagation();
      const on = pan && pan.querySelector('.ppo.on');
      if (on && !i.value.trim()) return chipAdd(f, on.dataset.v);
      chipCommit(i);
      return;
    }
    if (ev.key === 'Backspace' && !i.value) {
      const c = i.previousElementSibling;
      if (c && c.classList.contains('chip')) {
        c.remove();
        chipSync(f);
        chipPanel(f);
      }
    }
  },
  true
);
document.addEventListener('input', ev => {
  const i = ev.target;
  if (!i.classList || !i.classList.contains('chipin')) return;
  const f = i.closest('.chipf');
  f.querySelector('.chiperr').textContent = '';
  if (i.value.endsWith(',')) return chipCommit(i);
  chipPanel(f);
});
document.addEventListener('focusout', ev => {
  const i = ev.target;
  if (!i.classList || !i.classList.contains('chipin')) return;
  const f = i.closest('.chipf');
  setTimeout(() => {
    if (f.contains(document.activeElement)) return;
    if (i.value.trim()) {
      const p = f.querySelector('.chippan .ppo.on');
      if (p) p.classList.remove('on');
      chipCommit(i);
    }
    chipClose(f);
  }, 150);
});
document.addEventListener(
  'pointerdown',
  ev => {
    const o = ev.target.closest && ev.target.closest('.chippan .ppo');
    if (o) {
      ev.preventDefault();
      const f = o.closest('.chipf');
      chipAdd(f, o.dataset.v);
      f.querySelector('.chipin').focus();
    }
  },
  true
);
document.addEventListener(
  'click',
  ev => {
    const x = ev.target.closest && ev.target.closest('.chipx');
    if (x) {
      ev.preventDefault();
      ev.stopPropagation();
      const f = x.closest('.chipf');
      x.closest('.chip').remove();
      chipSync(f);
      if (f.querySelector('.chippan')) chipPanel(f);
    } else if (ev.target.classList && ev.target.classList.contains('chipin') && !ev.target.closest('.chipf').querySelector('.chippan'))
      chipPanel(ev.target.closest('.chipf'));
    else if (ev.target.classList && ev.target.classList.contains('chipbox')) ev.target.querySelector('.chipin').focus();
  },
  true
);
const ctxSum = v => {
  const p = [];
  if ((v.hide || []).length) p.push('nasconde ' + v.hide.map(esc).join(', '));
  if ((v.vaults || []).length) p.push('vault: ' + v.vaults.map(esc).join(', '));
  if ((v.clients || []).length) p.push('solo ' + v.clients.map(esc).join(', '));
  if ((v.projects || []).length) p.push('progetti: ' + v.projects.map(esc).join(', '));
  return p.join(' · ') || 'tutto visibile';
};
function chooseCtx() {
  modal(
    `<h2>Contesto di visualizzazione</h2><p class="small mute" style="margin:-4px 0 4px">Vale solo su questo dispositivo.</p><div class="ctxlist" role="group" aria-label="Contesti">${Object.entries(
      ctxs()
    )
      .map(
        ([k, v]) =>
          `<button type="button" class="ctxopt${k === ctx ? ' on' : ''}" data-a="ctxset" data-k="${esc(k)}" aria-pressed="${k === ctx}"><span class="ck" aria-hidden="true">${k === ctx ? '✓' : ''}</span><span class="cn"><b>${esc(k)}</b><small>${ctxSum(v)}</small></span></button><button type="button" class="ghost ctxed" data-a="ctxedit" data-k="${esc(k)}" aria-label="Modifica il contesto ${esc(k)}" title="Modifica">${svgi('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>')}</button>`
      )
      .join(
        ''
      )}</div><div class="row" style="margin-top:4px"><button type="button" class="ghost" data-a="ctxadd">+ Nuovo contesto</button><span class="edsp"></span><button type="button" class="ghost" data-a="close">Chiudi</button></div>`,
    null
  );
}

/* ---------- finestre ---------- */
let onSub = null;
/* ---------- report Prisma: foglio Excel del mese nello stile del WebTS ---------- */
let prs = null; // stato del pannello: mese, configurazione in modifica, righe escluse
// nomi di progetto con la virgola spezzati da una versione precedente: si ricuciono se insieme formano un progetto esistente
function prFix(ns) {
  const has = n => list('project').some(p => low(p.name) === low(n)),
    out = [];
  for (let i = 0; i < ns.length; i++) {
    let ok = false;
    if (!has(ns[i]))
      for (let j = i + 1; j < ns.length; j++) {
        const n = ns.slice(i, j + 1).join(', ');
        if (has(n)) {
          out.push(n);
          i = j;
          ok = true;
          break;
        }
      }
    if (!ok) out.push(ns[i]);
  }
  return out;
}
const prCfg = () => {
  const p = sett().prisma || {};
  return {
    person: p.person || '',
    round: p.round || 'ora',
    rows: (p.rows || []).map(r => ({ ...r, projects: prFix([...(r.projects || [])]) })),
    fill: p.fill ? { ...p.fill } : null
  };
};
function prHours(y, m) {
  const a = new Date(y, m, 1).getTime(),
    b = new Date(y, m + 1, 1).getTime(),
    nd = new Date(y, m + 1, 0).getDate(),
    by = new Map();
  // ore per progetto; le sessioni in una fase vanno sotto «Progetto › Fase» (by.names: nome leggibile di ogni chiave)
  by.names = new Map();
  for (const e of list('entry'))
    if (!isPh(e))
      for (const [s0, f0] of e.sessions || []) {
        if (s0 < a || s0 >= b) continue;
        const p = proj(e.project),
          f = phaseOf(e, s0),
          n = f ? p.name + PSEP + f.name : p.name,
          k = low(n);
        if (!by.has(k)) {
          by.set(k, Array(nd).fill(0));
          by.names.set(k, n);
        }
        by.get(k)[new Date(s0).getDate() - 1] += ((f0 || Date.now()) - s0) / H;
      }
  return by;
}
const PSEP = ' › ';
// un progetto in una riga prende anche le ore delle sue fasi, tranne quelle che stanno in un'altra riga (claimed)
const prRowH = (r, by, nd, claimed = new Set()) => {
  const out = Array(nd).fill(0),
    add = a => a && a.forEach((h, i) => (out[i] += h));
  (r.projects || []).forEach(n => {
    const k = low(n);
    add(by.get(k));
    if (!n.includes(PSEP)) for (const [kk, a] of by) if (kk.startsWith(k + low(PSEP)) && !claimed.has(kk)) add(a);
  });
  return out;
};
// righe che vengono dalle fasi con una commessa WebTS (pagina del progetto), se una riga scritta a mano non le prende già
function prAutos(rows) {
  const mine = new Set(rows.flatMap(r => r.projects.map(low))),
    out = [];
  for (const p of list('project'))
    for (const f of phasesOf(p))
      if (f.code) {
        const n = p.name + PSEP + f.name;
        if (!mine.has(low(n))) out.push({ commessa: f.code, attivita: f.act || f.name, projects: [n], auto: true, pid: p.id });
      }
  return out;
}
const prClaimed = (rows, autos) => new Set([...rows, ...autos].flatMap(r => r.projects.map(low)));
function prRead() {
  const f = $('#box');
  if (!f || !prs) return;
  const fd = new FormData(f),
    g = k => String(fd.get(k) ?? '').trim();
  prs.ym = g('ym') || prs.ym;
  const c = prs.cfg;
  c.person = g('person');
  c.round = g('round') || 'ora';
  c.rows = c.rows.map((r, i) => ({
    commessa: g('c_' + i),
    attivita: g('a_' + i),
    projects: String(fd.get('p_' + i) ?? '')
      .split('\n')
      .map(x => x.trim())
      .filter(Boolean)
  }));
  prs.off = new Set(c.rows.map((_, i) => i).filter(i => !fd.get('inc_' + i)));
  prs.aoff = new Set((prs.autos || []).filter((_, i) => !fd.get('ainc_' + i)).map(r => low(r.projects[0])));
  c.fill = fd.get('fon')
    ? { commessa: g('fc'), attivita: g('fa'), ore: +g('fo').replace(',', '.') || 0 }
    : c.fill && c.fill.off
      ? c.fill
      : c.fill
        ? { ...c.fill, off: true }
        : null;
}
function prismaOpen() {
  if (!prs) {
    const d = new Date(fromKey(day));
    prs = { ym: d.getFullYear() + '-' + pad(d.getMonth() + 1), cfg: prCfg(), off: null };
  }
  const [y, m] = prs.ym.split('-').map(Number),
    mi = m - 1,
    nd = new Date(y, m, 0).getDate(),
    by = prHours(y, mi),
    c = prs.cfg;
  const sum = a => a.reduce((p, q) => p + q, 0),
    aAll = prAutos(c.rows),
    cl = prClaimed(c.rows, aAll);
  const autos = (prs.autos = aAll.filter(r => sum(prRowH(r, by, nd, cl)) > 0));
  if (!prs.aoff) prs.aoff = new Set();
  const rh = c.rows.map(r => sum(prRowH(r, by, nd, cl)));
  if (!prs.off) prs.off = new Set(c.rows.map((_, i) => i).filter(i => !rh[i]));
  const used = cl,
    pOf = k => list('project').find(p => low(p.name) === k.split(low(PSEP))[0]);
  const loose = [...by]
    .filter(([k, a]) => !used.has(k) && !used.has(k.split(low(PSEP))[0]) && a.some(Boolean))
    .map(([k, a]) => ({ k, n: by.names.get(k) || k, h: sum(a), p: pOf(k) }))
    .sort((p, q) => (q.p && low(q.p.client) === 'il prisma') - (p.p && low(p.p.client) === 'il prisma') || q.h - p.h);
  const opts = list('project')
    .filter(p => p.name && !p.archived)
    .flatMap(p => [
      { v: p.name, c: p.color, g: p.client || '' },
      ...phasesOf(p).map(f => ({ v: p.name + PSEP + f.name, c: p.color, g: p.client || '' }))
    ]);
  const fl = c.fill && !c.fill.off ? c.fill : null,
    fv = c.fill || { commessa: 'A$$_0002 - Assenze', attivita: 'Z99 A completamento TS', ore: 12 };
  modal(
    `<h2>Report Prisma</h2>
   <p class="small mute" style="margin:0">Il foglio Excel del mese come nel WebTS: una riga per commessa, sotto le attività, una colonna per giorno. Per ogni attività scegli i progetti di Aika che vi confluiscono e spunta quelle da mettere nel report. Le righe restano salvate in aika.md.</p>
   <div class="prtop"><label>Mese<input type="month" name="ym" id="prym" value="${esc(prs.ym)}" required></label><label>Persona<input name="person" value="${esc(c.person)}" placeholder="COGNOME NOME"></label><label>Ore<select name="round"><option value="ora"${c.round === 'ora' ? ' selected' : ''}>Arrotondate all’ora</option><option value="mezz"${c.round === 'mezz' ? ' selected' : ''}>Alla mezz’ora</option><option value="no"${c.round === 'no' ? ' selected' : ''}>Esatte</option></select></label></div>
   <div class="prrows">${
     c.rows
       .map(
         (
           r,
           i
         ) => `<fieldset class="prrow${prs.off.has(i) ? ' off' : ''}"><div class="prh"><label class="princ"><input type="checkbox" name="inc_${i}"${prs.off.has(i) ? '' : ' checked'}>Nel report</label><b class="small">${rh[i] ? fhours(roundH(rh[i], 'no')) : 'nessuna ora'}</b><button type="button" class="ghost sm" data-a="prdel" data-i="${i}" aria-label="Togli la riga">×</button></div>
     <label>Commessa<input name="c_${i}" value="${esc(r.commessa)}" placeholder="C26-0060 - SALESFORCE.COM ITALY…"></label><label>Attività<input name="a_${i}" value="${esc(r.attivita)}" placeholder="C1T150 CONSTRUCTION MANAGEMENT"></label>
     ${chipField('p_' + i, 'Progetti di Aika', r.projects, opts, 'Cerca un progetto')}</fieldset>`
       )
       .join('') || '<p class="small mute">Ancora nessuna riga: aggiungine una o parti dai progetti qui sotto.</p>'
   }</div>
   <div class="row"><button type="button" class="ghost" data-a="prrow">+ Riga</button></div>
   ${autos.length ? `<div class="prauto"><div class="small"><b>Dalle fasi dei progetti</b> <span class="mute">(commessa e attività si cambiano nella pagina del progetto)</span></div>${autos.map((r, i) => `<label class="cfrow"><input type="checkbox" name="ainc_${i}"${prs.aoff.has(low(r.projects[0])) ? '' : ' checked'}><span class="small"><b>${esc(r.projects[0])}</b> · ${esc(r.commessa)} / ${esc(r.attivita)} · ${fhours(roundH(sum(prRowH(r, by, nd, cl)), 'no'))}</span></label>`).join('')}</div>` : ''}
   ${
     loose.length
       ? `<div class="prloose"><div class="small"><b>Ore del mese non assegnate a nessuna riga</b></div>${loose
           .slice(0, 12)
           .map(
             o =>
               `<div class="cfrow"><span class="small">${esc(o.n)}${o.p && o.p.client ? ` <span class="mute">· ${esc(o.p.client)}</span>` : ''} · ${fhours(roundH(o.h, 'no'))}</span><button type="button" class="sm" data-a="pradd" data-n="${esc(o.n)}">+ Riga</button></div>`
           )
           .join('')}</div>`
       : ''
   }
   <fieldset class="prrow${fl ? '' : ' off'}"><label class="princ"><input type="checkbox" name="fon"${fl ? ' checked' : ''}>Riga di completamento (porta ogni giorno feriale, e ogni giorno con ore, a un totale fisso)</label>
     <label>Commessa<input name="fc" value="${esc(fv.commessa)}"></label><label>Attività<input name="fa" value="${esc(fv.attivita)}"></label><label>Ore al giorno<input name="fo" inputmode="decimal" value="${esc(String(fv.ore || 12))}"></label></fieldset>
   <div class="row"><button>Scarica Excel</button><button type="button" class="ghost" data-a="close">Chiudi</button></div>`,
    async () => {
      prRead();
      const c = prs.cfg,
        [yy, mm] = prs.ym.split('-').map(Number),
        n2 = new Date(yy, mm, 0).getDate(),
        b2 = prHours(yy, mm - 1);
      const save = {
        person: c.person,
        round: c.round,
        rows: c.rows
          .filter(r => r.commessa || r.attivita || r.projects.length)
          .map(r => ({ commessa: r.commessa, attivita: r.attivita, projects: r.projects })),
        fill: c.fill && !c.fill.off ? c.fill : null
      };
      if (JSON.stringify(save) !== JSON.stringify(sett().prisma || {})) put({ ...sett(), prisma: save });
      const a2 = prAutos(c.rows),
        cl2 = prClaimed(c.rows, a2);
      const rows = [
        ...c.rows.filter((r, i) => !prs.off.has(i) && (r.commessa || r.attivita || r.projects.length)),
        ...a2.filter(r => !prs.aoff.has(low(r.projects[0])) && prRowH(r, b2, n2, cl2).some(Boolean))
      ].map(r => ({ commessa: r.commessa, attivita: r.attivita || r.projects.join(' + '), hours: prRowH(r, b2, n2, cl2) }));
      if (!rows.length && !save.fill) return 'Spunta almeno una riga da mettere nel report (con dei progetti, o con commessa e attività).';
      const blob = new Blob([prismaXlsx({ year: yy, month: mm - 1, person: c.person, rows, fill: save.fill, round: c.round })], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }),
        l = document.createElement('a');
      l.href = URL.createObjectURL(blob);
      l.download = `Report Prisma ${prs.ym}.xlsx`;
      document.body.appendChild(l);
      l.click();
      setTimeout(() => {
        URL.revokeObjectURL(l.href);
        l.remove();
      }, 2000);
      status('Report Prisma scaricato.');
      return 'keep';
    }
  );
}
/* ---------- report foglio ore UT: proposta di righe per il foglio Excel dell'ufficio tecnico ---------- */
let uts = null; // stato del pannello: periodo, file letto, modifiche alle righe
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
function utRead() {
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
function utOpen() {
  if (!uts) {
    const t = Date.now(),
      d = new Date(fromKey(day));
    let last = null;
    try {
      last = localStorage.getItem(UT_LAST);
    } catch (e) {}
    uts = {
      from: last && last < dkey(t) ? dkey(fromKey(last) + 864e5) : dkey(new Date(d.getFullYear(), d.getMonth(), 1).getTime()),
      to: dkey(t),
      cfg: utCfg(),
      wb: null,
      ed: {}
    };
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
async function utCopy() {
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
function utDownload() {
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
async function utLoad(file) {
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
/* ---------- confronto di una copia in conflitto con l'originale ---------- */
const CF_LBL = {
  inizio: 'Inizio',
  sessioni: 'Sessioni',
  fine: 'Fine',
  titolo: 'Titolo',
  progetto: 'Progetto',
  tag: 'Tag',
  tags: 'Tag',
  ambito: 'Ambito',
  pianificata: 'Pianificata',
  fino: 'Fino al',
  tipo: 'Tipo',
  autore: 'Autore',
  body: 'Testo'
};
const cfWhen = v => {
  const t = parseTimeLocal(v);
  return t == null ? String(v ?? '') : fday(t, { day: 'numeric', month: 'short' }) + ' ' + hm(t);
};
function parseTimeLocal(v) {
  const m = String(v ?? '').match(/^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d))?/);
  return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime() : null;
}
const cfSess = v => (Array.isArray(v) ? v : []).map(x => (Array.isArray(x) ? x : [x && x.inizio, x && x.fine]));
function cfShow(k, v) {
  if (v === undefined || v === null || v === '') return '<span class="mute">—</span>';
  if (k === 'sessioni')
    return (
      cfSess(v)
        .map(([a, b]) => `${esc(cfWhen(a))} → ${b ? esc(hm(parseTimeLocal(b))) : '<b>in corso</b>'}`)
        .join('<br>') || '<span class="mute">—</span>'
    );
  if (k === 'inizio' || k === 'fine') return esc(cfWhen(v));
  if (Array.isArray(v)) return v.map(x => esc(typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', ');
  if (typeof v === 'object') return esc(JSON.stringify(v));
  return esc(String(v));
}
// differenze riga per riga del testo (LCS): le righe solo da una parte sono evidenziate
function cfDiff(a, b) {
  const A = String(a || '')
      .replace(/\s+$/, '')
      .split('\n'),
    B = String(b || '')
      .replace(/\s+$/, '')
      .split('\n');
  if (A.length * B.length > 400000) return [A.map(l => [0, l]), B.map(l => [0, l])];
  const n = A.length,
    m = B.length,
    L = [...Array(n + 1)].map(() => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ra = [],
    rb = [];
  let i = 0,
    j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) {
      ra.push([0, A[i++]]);
      rb.push([0, B[j++]]);
    } else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) ra.push([1, A[i++]]);
    else rb.push([1, B[j++]]);
  }
  return [ra, rb];
}
// unione dei due testi: le righe comuni una volta sola, quelle diverse di tutte e due le versioni al loro posto
function cfMerge(a, b) {
  const [ra, rb] = cfDiff(a, b),
    out = [];
  let i = 0,
    j = 0;
  while (i < ra.length || j < rb.length) {
    if (i < ra.length && ra[i][0]) {
      out.push(ra[i++][1]);
      continue;
    }
    if (j < rb.length && rb[j][0]) {
      out.push(rb[j++][1]);
      continue;
    }
    if (i < ra.length) {
      out.push(ra[i][1]);
      i++;
      j++;
    } else j++;
  }
  return out.join('\n') + '\n';
}
const cfTxt = r =>
  r.length && !(r.length === 1 && r[0][1] === '')
    ? r.map(([d, l]) => `<div class="${d ? 'cfd' : ''}">${esc(l) || '&nbsp;'}</div>`).join('')
    : '<span class="mute">—</span>';
function cfDur(ss) {
  let t = 0;
  for (const [a, b] of cfSess(ss)) {
    const x = parseTimeLocal(a),
      y = parseTimeLocal(b);
    if (x != null && y != null && y > x) t += y - x;
  }
  return t;
}
async function cfOpen(path) {
  const pr = await vault.conflictPair(path);
  if (!pr) {
    status('Non trovo l’originale di questa copia.');
    return;
  }
  const name = path.split('/').pop();
  if (pr.original == null) {
    modal(
      `<h2>Copia in conflitto</h2><p class="small">L’originale non c’è più: la copia è l’unica versione rimasta.</p><div class="row"><button type="button" data-a="cfkeep" data-v="b">Usala come originale</button><button type="button" class="ghost" data-a="close">Chiudi</button></div>`,
      null
    );
    $('#box').dataset.cf = path;
    $('#box').dataset.cfb = pr.copy || '';
    return;
  }
  if (!(pr.copy || '').trim()) {
    modal(
      `<h2>Copia in conflitto</h2><p class="small">La copia <b>${esc(name)}</b> è vuota (uno scaricamento interrotto): non c’è niente da perdere.</p><div class="row"><button type="button" data-a="cfkeep" data-v="a">Elimina la copia</button><button type="button" class="ghost" data-a="close">Chiudi</button></div>`,
      null
    );
    $('#box').dataset.cf = path;
    return;
  }
  const A = parseMd(pr.original),
    B = parseMd(pr.copy),
    fa = A.fm || {},
    fb = B.fm || {};
  const keys = [...new Set([...Object.keys(fa), ...Object.keys(fb)])].filter(k => k !== 'durata');
  const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
  const diffK = keys.filter(k => !same(fa[k], fb[k])),
    bodyDiff = String(A.body || '').trim() !== String(B.body || '').trim();
  const pick = (k, both) =>
    `<div class="cfpick" role="radiogroup" aria-label="${esc(CF_LBL[k] || k)}"><label><input type="radio" name="${esc(k)}" value="a" checked>Originale</label><label><input type="radio" name="${esc(k)}" value="b">Copia</label>${both ? `<label><input type="radio" name="${esc(k)}" value="ab">Tutte e due</label>` : ''}</div>`;
  const row = k =>
    `<div class="cfk">${esc(CF_LBL[k] || k)}</div><div class="cfv">${cfShow(k, fa[k])}</div><div class="cfv">${cfShow(k, fb[k])}</div>${pick(k, k === 'sessioni' || k === 'tag' || k === 'tags')}`;
  const [da, db] = cfDiff(A.body, B.body);
  const t = fa.titolo || fb.titolo || 'Senza titolo';
  modal(
    `<h2>Confronta: ${esc(t)}</h2>
    <p class="small mute" style="margin:0">Due dispositivi hanno cambiato questa entry nello stesso momento. Per ogni differenza scegli quale versione tenere; quello che è uguale resta com’è.</p>
    ${
      !diffK.length && !bodyDiff
        ? `<p class="small"><b>Le due versioni dicono la stessa cosa</b>: puoi eliminare la copia senza perdere niente.</p>`
        : `<div class="cfgrid"><div></div><div class="cfh">Originale</div><div class="cfh">Copia</div>
      ${diffK.map(row).join('')}
      ${bodyDiff ? `<div class="cfk">Testo</div><div class="cfv cft">${cfTxt(da)}</div><div class="cfv cft">${cfTxt(db)}</div>${pick('body', true)}` : ''}</div>`
    }
    <p class="small mute" style="margin:0">${keys.length - diffK.length} ${keys.length - diffK.length === 1 ? 'proprietà uguale' : 'proprietà uguali'}${bodyDiff ? '' : ' e testo uguale'}. «Tutte e due» unisce sessioni, tag o righe del testo (per la stessa sessione vale la fine più tarda).</p>
    <div class="row">${diffK.length || bodyDiff ? '<button>Salva le scelte</button><button type="button" class="ghost" data-a="cfkeep" data-v="a">Tieni l’originale</button><button type="button" class="ghost" data-a="cfkeep" data-v="b">Tieni la copia</button>' : '<button type="button" data-a="cfkeep" data-v="a">Elimina la copia</button>'}<button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    async f => {
      const fm = {};
      for (const k of keys) {
        const c = diffK.includes(k) ? f[k] : 'a';
        if (c === 'ab') {
          if (k === 'sessioni') {
            const m = new Map();
            [...cfSess(fa[k]), ...cfSess(fb[k])].forEach(([x, y]) => {
              const o = m.get(x);
              if (!o || (!o[1] && y) || (o[1] && y && (parseTimeLocal(y) || 0) > (parseTimeLocal(o[1]) || 0))) m.set(x, [x, y || null]);
            });
            fm[k] = [...m.values()]
              .sort((p, q) => (parseTimeLocal(p[0]) || 0) - (parseTimeLocal(q[0]) || 0))
              .map(([x, y]) => (y ? [x, y] : [x]));
          } else
            fm[k] = [
              ...new Set([
                ...(Array.isArray(fa[k]) ? fa[k] : fa[k] ? [fa[k]] : []),
                ...(Array.isArray(fb[k]) ? fb[k] : fb[k] ? [fb[k]] : [])
              ])
            ];
        } else {
          const v = (c === 'b' ? fb : fa)[k];
          if (v !== undefined) fm[k] = v;
        }
        if (k === 'sessioni' && ('durata' in fa || 'durata' in fb)) {
          const d = cfDur(fm.sessioni);
          if (d) fm.durata = fdur(d);
        }
      }
      const bc = bodyDiff ? f.body : 'a',
        body = bc === 'b' ? B.body : bc === 'ab' ? cfMerge(A.body, B.body) : A.body;
      await cfDone(path, writeMd(fm, body));
    }
  );
  $('#box').dataset.cf = path;
  $('#box').dataset.cfb = pr.copy;
}
async function cfDone(path, text) {
  await vault.resolveConflict(path, text);
  VER++;
  warnBadge();
  render();
  status(text == null ? 'Copia eliminata: resta l’originale.' : 'Versione salvata; la copia in conflitto è stata eliminata.');
}
function modal(html, fn) {
  $('#box').innerHTML = html;
  onSub = fn;
  $('#ov').classList.add('on');
  setTimeout(() => {
    const f = $('#box').querySelector('[autofocus],input:not([type=hidden]),textarea');
    f && f.focus();
  }, 30);
}
function close() {
  clearTimeout(edTimer);
  edState = null;
  pal = null;
  if (needRender) {
    needRender = false;
    setTimeout(render, 0);
  }
  $('#ov').classList.remove('on', 'full', 'reading', 'xwide', 'palov');
  onSub = null;
  rdCur = null;
}
const sesRow = (i, s, e) =>
  `<div class="row ses" data-i="${i}"><input type="date" name="sd${i}" value="${dkey(s)}" style="width:auto" aria-label="Data"><input type="time" name="ss${i}" value="${hm(s)}" style="width:auto" required aria-label="Inizio"><span>–</span><input type="time" name="se${i}" value="${e ? hm(e) : ''}" style="width:auto" aria-label="Fine"${e ? '' : ' placeholder="in corso"'}><button type="button" class="ghost" data-a="sesdel" aria-label="Togli sessione">×</button></div>`;
// l'inizio della prima sessione (la più presto) si riporta subito su Data e Ora generali dell'entry
function sesSyncAt() {
  const box = $('#box'),
    on = $('#tson');
  if (!box || !on || !on.checked) return;
  let best = null;
  for (const r of box.querySelectorAll('#seslist .ses')) {
    const i = r.dataset.i,
      d = box.querySelector(`[name=sd${i}]`).value,
      h = box.querySelector(`[name=ss${i}]`).value;
    if (!d || !h) continue;
    const t = new Date(d + 'T' + h).getTime();
    if (!isNaN(t) && (best == null || t < best.t)) best = { t, d, h };
  }
  if (!best) return;
  const fd = box.querySelector('[name=d]'),
    fh = box.querySelector('[name=h]');
  if (fd && fd.value !== best.d) fd.value = best.d;
  if (fh && fh.value !== best.h) fh.value = best.h;
}
for (const k of ['input', 'change'])
  document.addEventListener(k, ev => {
    const t = ev.target;
    if (t.name && /^s[sd]\d+$/.test(t.name) && t.closest('#seslist')) sesSyncAt();
  });
// e: entry esistente, oppure null per una nuova (withTime: con una sessione già pronta)
const mdBar = () =>
  `<span class="mdbar" role="toolbar" aria-label="Formattazione"><button type="button" data-a="md" data-v="b" title="Grassetto (Ctrl+B)" aria-label="Grassetto"><b>G</b></button><button type="button" data-a="md" data-v="i" title="Corsivo (Ctrl+I)" aria-label="Corsivo"><i>C</i></button><button type="button" data-a="md" data-v="s" title="Barrato" aria-label="Barrato"><s>S</s></button><button type="button" data-a="md" data-v="ul" title="Elenco a trattini" aria-label="Elenco a trattini">${svgi('<path d="M9 7h11M9 12h11M9 17h11M4.5 7h1M4.5 12h1M4.5 17h1"/>')}</button><button type="button" data-a="md" data-v="task" title="Cosa da fare (casella)" aria-label="Cosa da fare">${svgi('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 12l3 3 5-6"/>')}</button></span>`;
// formattazione nel testo: avvolge la selezione con i segni Markdown, o li toglie se ci sono già
/* ---------- ALLEGATI: foto (ridotte) e PDF nel vault, incorporati come in Obsidian con ![[nome]] ---------- */
async function shrinkImage(file) {
  try {
    const bm = await createImageBitmap(file),
      M = 2000,
      k = Math.min(1, M / Math.max(bm.width, bm.height)),
      c = document.createElement('canvas');
    c.width = Math.round(bm.width * k);
    c.height = Math.round(bm.height * k);
    c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    return blob && blob.size < file.size ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch (e) {
    return null;
  }
}
async function attachFiles(files, id) {
  const pv = $('#box [name=p]'),
    sv = vaultOf(homeOf({ kind: 'entry', project: pv ? pv.value : '' })) || vault;
  if (!sv) return;
  let n = 0;
  for (const f of files) {
    const pdf = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name),
      img = /^image\//.test(f.type);
    if (!pdf && !img) {
      status('Si possono allegare foto e PDF.');
      continue;
    }
    status(`Allego ${f.name}…`);
    let data = null,
      ext = '';
    if (img) {
      data = await shrinkImage(f);
      ext = data ? 'jpg' : (f.name.split('.').pop() || 'jpg').toLowerCase();
    }
    if (!data) data = new Uint8Array(await f.arrayBuffer());
    if (pdf) ext = 'pdf';
    const base = pdf
      ? `${id} ${
          f.name
            .replace(/\.pdf$/i, '')
            .replace(/[\\/:*?"<>|#^[\]]+/g, ' ')
            .trim()
            .slice(0, 60) || 'documento'
        }`
      : `${id} foto`;
    let k = 1,
      name = pdf ? `${base}.pdf` : `${base} ${k}.${ext}`;
    while (sv.assetPath(name)) name = pdf ? `${base} ${++k}.pdf` : `${base} ${++k}.${ext}`;
    await sv.writeAsset(name, data);
    insertEmbed(name);
    n++;
  }
  if (n) {
    status(n === 1 ? 'Allegato aggiunto.' : `${n} allegati aggiunti.`);
    if (sync) scheduleSync();
  }
}
document.addEventListener('change', ev => {
  if (ev.target.id === 'attfile') {
    const f = ev.target;
    attachFiles([...f.files], f.dataset.id);
    f.value = '';
  }
});
function attView(name, u) {
  const o = document.createElement('div');
  o.id = 'attov';
  o.className = 'attov';
  const pdf = /\.pdf$/i.test(name);
  o.innerHTML = `<div class="atttop"><span>${esc(name)}</span><span class="edsp"></span><a class="btn ghost" href="${u}" download="${esc(name)}">Scarica</a>${pdf ? `<a class="btn ghost" href="${u}" target="_blank" rel="noopener">Apri</a>` : ''}<button type="button" data-a="attclose">Chiudi</button></div>
   ${pdf ? `<object data="${u}" type="application/pdf" class="attpdfv"><p class="small">Questo browser non mostra i PDF qui: usa «Apri» o «Scarica».</p></object>` : `<img src="${u}" alt="${esc(name)}">`}`;
  document.body.appendChild(o);
}
document.addEventListener(
  'keydown',
  ev => {
    if (ev.key === 'Escape') {
      const o = document.getElementById('attov');
      if (o) {
        ev.stopPropagation();
        o.remove();
      }
    }
  },
  true
);
/* ---------- COLLEGAMENTI tra entry [[AAMMGG-HHMMSS|titolo]] e «Citata in» ---------- */
const backlinks = memo(() => {
  const m = new Map();
  for (const e of list('entry'))
    for (const x of String(e.note || '').matchAll(/\[\[(\d{6}-\d{6}(?:-[a-z0-9]{1,8}){0,2})(?:\|[^\]\n]*)?\]\]/gi)) {
      const k = x[1];
      if (k === e.id) continue;
      if (!m.has(k)) m.set(k, new Set());
      m.get(k).add(e.id);
    }
  return m;
});
const citedBy = id =>
  [...(backlinks().get(id) || [])]
    .map(x => docs[x])
    .filter(e => e && visible(e))
    .sort((a, b) => b.at - a.at);
function elinkPanel(btn) {
  const t = $('#nt');
  if (!t) return;
  let pan = document.getElementById('elpan');
  if (pan) {
    pan.remove();
    return;
  }
  const self = btn.dataset.id;
  pan = document.createElement('div');
  pan.id = 'elpan';
  pan.className = 'pppanel elpan';
  pan.innerHTML = `<div class="ppsearch">${svgi('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>')}<input type="search" id="elq" placeholder="Cerca una entry, oppure scrivi un tema" autocomplete="off"></div><div class="ppl" id="ell"></div>`;
  btn.closest('.edtools').after(pan);
  const q = pan.querySelector('#elq');
  const fill = () => {
    const w = low(q.value).split(/\s+/).filter(Boolean);
    const es = list('entry')
      .filter(
        e =>
          e.id !== self &&
          visible(e) &&
          !isClose(e) &&
          (!w.length ||
            w.every(x =>
              low(
                [e.title, proj(e.project).name, e.note, fday(e.at, { day: 'numeric', month: 'long', year: 'numeric' }), dkey(e.at)].join(
                  ' '
                )
              ).includes(x)
            ))
      )
      .sort((a, b) => b.at - a.at)
      .slice(0, 40);
    const tq = q.value.trim().replace(/[\]\[|\n]/g, '');
    $('#ell').innerHTML =
      (tq
        ? `<div class="ppo" data-theme="${esc(tq)}" style="--c:var(--ink)"><span>Usa «${esc(tq)}» come tema <small>[[${esc(tq)}]]</small></span></div>`
        : '<div class="ppg">Scrivi per cercare una entry, oppure un tema</div>') +
        es
          .map(
            e =>
              `<div class="ppo" data-el="${esc(e.id)}" style="--c:${esc(proj(e.project).color)}"><i></i><span>${esc(e.title || (e.note || '').split('\n')[0].slice(0, 60) || 'Senza titolo')}</span><small>${esc(fday(e.at, { day: 'numeric', month: 'short', year: '2-digit' }))}${e.project ? ' · ' + esc(proj(e.project).name) : ''}</small></div>`
          )
          .join('') || '<div class="ppg">Nessuna entry trovata</div>';
  };
  q.addEventListener('input', fill);
  fill();
  q.focus();
  pan.addEventListener('pointerdown', ev => {
    const o = ev.target.closest('[data-el],[data-theme]');
    if (!o) return;
    ev.preventDefault();
    let ins;
    if (o.dataset.theme != null) ins = `[[${o.dataset.theme}]]`;
    else {
      const e = docs[o.dataset.el],
        lbl = (e.title || '').replace(/[\]|\n]/g, ' ').trim();
      ins = `[[${e.id}${lbl ? '|' + lbl : ''}]]`;
    }
    const p = t.selectionStart ?? t.value.length;
    t.value = t.value.slice(0, p) + ins + t.value.slice(p);
    t.selectionStart = t.selectionEnd = p + ins.length;
    pan.remove();
    t.focus();
    t.dispatchEvent(new Event('input', { bubbles: true }));
  });
  q.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      pan.remove();
      if (pan.dataset.typed) {
        const p = t.selectionStart;
        t.value = t.value.slice(0, p) + '[[' + t.value.slice(p);
        t.selectionStart = t.selectionEnd = p + 2;
      }
      t.focus();
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const o = pan.querySelector('[data-el]') || pan.querySelector('[data-theme]');
      if (o) o.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    }
  });
}
// scrivendo «[[» nell'editor si apre la ricerca delle entry
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id !== 'nt' || ev.inputType !== 'insertText') return;
  const p = t.selectionStart;
  if (t.value.slice(p - 2, p) === '[[') {
    const b = document.querySelector('#box [data-a=elinkins]');
    if (b && !document.getElementById('elpan')) {
      t.value = t.value.slice(0, p - 2) + t.value.slice(p);
      t.selectionStart = t.selectionEnd = p - 2;
      elinkPanel(b);
      const pn = document.getElementById('elpan');
      if (pn) pn.dataset.typed = '1';
    }
  }
});
const citedHtml = id => {
  const cs = citedBy(id);
  return cs.length
    ? `<div class="cited"><h3>Citata in</h3>${cs.map(x => `<div class="mini" data-a="elink" data-id="${esc(x.id)}"><span class="small mute">${esc(fday(x.at, { day: 'numeric', month: 'short', year: 'numeric' }))}</span><span><span style="font-weight:500">${esc(x.title || 'Senza titolo')}</span> ${x.project ? pchip(proj(x.project)) : ''}</span></div>`).join('')}</div>`
    : '';
};
function mdApply(t, k) {
  const a = t.selectionStart,
    b = t.selectionEnd,
    v = t.value;
  if (k === 'task') {
    const ls = v.lastIndexOf('\n', a - 1) + 1,
      le = v.indexOf('\n', b > a && v[b - 1] === '\n' ? b - 1 : b),
      end = le < 0 ? v.length : le,
      blk = v.slice(ls, end).split('\n'),
      all = blk.every(l => /^\s*- \[[ xX]\] /.test(l));
    const nb = blk
      .map(l => (all ? l.replace(/^(\s*)- \[[ xX]\] /, '$1') : /^\s*- \[[ xX]\] /.test(l) ? l : l.replace(/^(\s*)(- )?/, '$1- [ ] ')))
      .join('\n');
    t.value = v.slice(0, ls) + nb + v.slice(end);
    t.selectionStart = t.selectionEnd = ls + nb.split('\n')[0].length;
    t.focus();
    return;
  }
  if (k === 'ul') {
    const ls = v.lastIndexOf('\n', a - 1) + 1,
      le = v.indexOf('\n', b > a && v[b - 1] === '\n' ? b - 1 : b),
      end = le < 0 ? v.length : le,
      blk = v.slice(ls, end).split('\n'),
      all = blk.every(l => /^\s*- /.test(l));
    const nb = blk.map(l => (all ? l.replace(/^(\s*)- /, '$1') : /^\s*- /.test(l) ? l : '- ' + l)).join('\n');
    t.value = v.slice(0, ls) + nb + v.slice(end);
    t.selectionStart = a === b ? Math.max(ls, a + (nb.length - (end - ls))) : ls;
    t.selectionEnd = a === b ? t.selectionStart : ls + nb.length;
    t.focus();
    return;
  }
  const m = { b: '**', i: '*', s: '~~' }[k],
    sel = v.slice(a, b),
    n = m.length;
  if (sel.length >= 2 * n && sel.startsWith(m) && sel.endsWith(m) && !(k === 'i' && sel.startsWith('**'))) {
    t.value = v.slice(0, a) + sel.slice(n, -n) + v.slice(b);
    t.selectionStart = a;
    t.selectionEnd = b - 2 * n;
  } else if (v.slice(a - n, a) === m && v.slice(b, b + n) === m && !(k === 'i' && (v[a - n - 1] === '*' || v[b + n] === '*'))) {
    t.value = v.slice(0, a - n) + sel + v.slice(b + n);
    t.selectionStart = a - n;
    t.selectionEnd = b - n;
  } else {
    t.value = v.slice(0, a) + m + sel + m + v.slice(b);
    t.selectionStart = a + n;
    t.selectionEnd = b + n;
  }
  t.focus();
}
/* ---------- LETTURA del diario: la entry si apre in sola lettura, si scorre tra le entry senza rischiare di aprire l'editor ---------- */
let rdMode = (() => {
    try {
      return localStorage.getItem('aika-dmode') !== 'm';
    } catch (e) {
      return true;
    }
  })(),
  dIds = [],
  rdCur = null,
  rdList = [];
/* ---------- Esplora: albero delle entry (per data o per committente/progetto) e vista nota accanto ---------- */
const lsGet = (k, d) => {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : v;
    } catch (e) {
      return d;
    }
  },
  lsSet = (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch (e) {}
  };
let exIds = [],
  dExp = lsGet('aika-dexp', '') === '1',
  exGroup = lsGet('aika-exg', 'data'),
  exId = (() => {
    try {
      return sessionStorage.getItem('aika-exid') || '';
    } catch (e) {
      return '';
    }
  })();
let exOpenSet = (() => {
    try {
      const v = JSON.parse(localStorage.getItem('aika-exopen'));
      return v ? new Set(v) : null;
    } catch (e) {
      return null;
    }
  })(),
  exAll = new Set();
const coarseNarrow = () => window.innerWidth <= 900;
function exSetId(id) {
  exId = id || '';
  try {
    sessionStorage.setItem('aika-exid', exId);
  } catch (e) {}
}
const MESIL = [
  'gennaio',
  'febbraio',
  'marzo',
  'aprile',
  'maggio',
  'giugno',
  'luglio',
  'agosto',
  'settembre',
  'ottobre',
  'novembre',
  'dicembre'
];
function exTree(es) {
  // nodi: {k,l,n,kids|items}
  if (exGroup === 'progetto') {
    const cl = new Map();
    for (const e of es) {
      const p = e.project ? proj(e.project) : null,
        c = (p && p.client) || (p ? 'Senza committente' : 'Senza progetto'),
        pk = e.project || '-';
      if (!cl.has(c)) cl.set(c, new Map());
      const m = cl.get(c);
      if (!m.has(pk)) m.set(pk, { k: 'p' + pk, l: p ? p.name : 'Senza progetto', c: p && p.color, items: [] });
      m.get(pk).items.push(e);
    }
    return [...cl]
      .sort((a, b) => a[0].localeCompare(b[0], 'it'))
      .map(([c, m]) => ({ k: 'c' + c, l: c, kids: [...m.values()].sort((a, b) => a.l.localeCompare(b.l, 'it')) }));
  }
  const ys = new Map();
  for (const e of es) {
    const d = new Date(e.start),
      y = d.getFullYear(),
      mk = y + '-' + pad(d.getMonth() + 1);
    if (!ys.has(y)) ys.set(y, new Map());
    const m = ys.get(y);
    if (!m.has(mk)) m.set(mk, { k: 'm' + mk, l: MESIL[d.getMonth()], items: [] });
    m.get(mk).items.push(e);
  }
  return [...ys]
    .sort((a, b) => b[0] - a[0])
    .map(([y, m]) => ({ k: 'y' + y, l: String(y), kids: [...m.values()].sort((a, b) => b.k.localeCompare(a.k)) }));
}
function exIsOpen(k) {
  if (exOpenSet) return exOpenSet.has(k);
  const n = new Date(),
    y = n.getFullYear(),
    mk = y + '-' + pad(n.getMonth() + 1);
  return k === 'y' + y || k === 'm' + mk;
}
function exToggle(k) {
  if (!exOpenSet) {
    exOpenSet = new Set();
    const n = new Date();
    exOpenSet.add('y' + n.getFullYear());
    exOpenSet.add('m' + n.getFullYear() + '-' + pad(n.getMonth() + 1));
  }
  exOpenSet.has(k) ? exOpenSet.delete(k) : exOpenSet.add(k);
  lsSet('aika-exopen', JSON.stringify([...exOpenSet]));
}
const exCount = n => (n.items ? n.items.length : n.kids.reduce((s, x) => s + exCount(x), 0));
function exLeaf(e) {
  const d = new Date(e.start),
    lab =
      exGroup === 'progetto'
        ? `${d.getDate()} ${MESI[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + String(d.getFullYear()).slice(2) : ''}`
        : pad(d.getDate());
  return `<a class="exl${e.id === exId ? ' on' : ''}" data-a="exopen" data-id="${esc(e.id)}" href="#diario" title="${esc((e.title || 'Senza titolo') + (e.project ? ' · ' + proj(e.project).name : ''))}"><span class="exd">${lab}</span>${exGroup === 'data' && e.project ? `<span class="exdot" style="--c:${esc(proj(e.project).color)}"></span>` : ''}<span class="ext">${esc(e.title || 'Senza titolo')}</span>${(e.note || '').trim() ? '' : '<span class="exe" title="Senza appunti"></span>'}</a>`;
}
function exNode(n, lev) {
  const op = exIsOpen(n.k),
    cnt = exCount(n);
  let inner = '';
  if (op) {
    if (n.kids) inner = n.kids.map(x => exNode(x, lev + 1)).join('');
    else {
      const lim = exAll.has(n.k) ? n.items.length : 150;
      inner =
        n.items.slice(0, lim).map(exLeaf).join('') +
        (n.items.length > lim
          ? `<button type="button" class="link small exmore" data-a="exall" data-k="${esc(n.k)}">Mostra tutte (${n.items.length})</button>`
          : '');
    }
  }
  return `<div class="exn lev${lev}${op ? ' open' : ''}"><button type="button" class="exh" data-a="extog" data-k="${esc(n.k)}" aria-expanded="${op}"><span class="exar">${svgi('<path d="M9 6l6 6-6 6"/>')}</span>${n.c ? `<span class="exdot" style="--c:${esc(n.c)}"></span>` : ''}<span class="ext">${esc(n.l)}</span><span class="exc">${cnt}</span></button>${op ? `<div class="exk">${inner}</div>` : ''}</div>`;
}
function exFill() {
  const t = $('#extree');
  if (!t) return;
  const es = dFiltered();
  exIds = es.map(e => e.id);
  $('#dcount') && ($('#dcount').textContent = `${es.length} entry`);
  const keep = t.scrollTop;
  t.innerHTML =
    `<div class="exhead"><div class="seg ctl exg" role="group" aria-label="Raggruppa"><button type="button" class="${exGroup === 'data' ? 'on' : ''}" data-a="exg" data-v="data">Per data</button><button type="button" class="${exGroup === 'progetto' ? 'on' : ''}" data-a="exg" data-v="progetto">Per progetto</button></div></div>` +
    (es.length
      ? exTree(es)
          .map(n => exNode(n, 0))
          .join('')
      : '<p class="small mute" style="padding:8px">Nessuna entry con questi filtri.</p>');
  t.scrollTop = keep;
  exPane();
}
function exPane() {
  const p = $('#expane');
  if (!p) return;
  const e = exId && docs[exId];
  if (!e) {
    if (!$('#dres')) {
      p.innerHTML = '<div id="dres"></div>';
      dFillList();
    }
    return;
  }
  const p0 = e.project ? proj(e.project) : null,
    i = exIds.indexOf(e.id),
    pv = i > 0 ? exIds[i - 1] : '',
    nx = i >= 0 && i < exIds.length - 1 ? exIds[i + 1] : '';
  const nav = (t, l, ic) =>
    `<button type="button" class="ghost sm" data-a="exopen" data-id="${esc(t)}" aria-label="${l}"${t ? '' : ' disabled'}>${svgi(ic)}</button>`;
  p.innerHTML = `<div class="exbar"><span class="crumbs small">${p0 ? `${p0.client ? `<span>${esc(p0.client)}</span><i>/</i>` : ''}<span>${esc(p0.name)}</span><i>/</i>` : ''}<span>${esc(fday(e.start || e.at, { day: 'numeric', month: 'short', year: 'numeric' }))}</span></span><span class="edsp"></span>
    ${nav(pv, 'Entry più recente', '<path d="M15 5l-7 7 7 7"/>')}${nav(nx, 'Entry precedente', '<path d="M9 5l7 7-7 7"/>')}<button type="button" class="ghost sm" data-a="edit" data-id="${esc(e.id)}" title="Modifica (e)">${svgi('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>')}<span>Modifica</span></button><button type="button" class="ghost sm" data-a="exclose" title="Torna all’elenco" aria-label="Chiudi la entry">${svgi('<path d="M6 6l12 12M18 6L6 18"/>')}</button></div>
    ${rdArticle(e)}`;
  document.querySelectorAll('#extree .exl').forEach(a => a.classList.toggle('on', a.dataset.id === exId));
}
/* ---------- palette dei comandi (Ctrl+P) e cambio rapido tra le entry (Ctrl+O) ---------- */
let pal = null; // {kind, items, sel}
const fire = (a, data = {}) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.hidden = true;
  b.dataset.a = a;
  Object.assign(b.dataset, data);
  document.body.appendChild(b);
  b.click();
  b.remove();
};
const goView = v => {
  close();
  location.hash = '#' + v;
};
function palCommands() {
  const r = running(),
    C = [];
  NAV.forEach(([k, l]) => C.push({ l: 'Vai a: ' + l, k: 'vai apri ' + k, run: () => goView(k) }));
  C.push({ l: 'Vai a: Impostazioni', k: 'vai opzioni settings', run: () => goView('impostazioni') });
  views().forEach(v => C.push({ l: 'Vista del diario: ' + v.name, k: 'vista diario', run: () => goView('diario-' + slug(v.name)) }));
  C.push({ l: 'Cerca una entry…', k: 'trova apri ctrl o', hint: 'Ctrl+O', run: () => palOpen('q') });
  if (r)
    C.push({
      l: 'Ferma il tempo in corso' + (r.title ? ': ' + r.title : ''),
      k: 'stop timer',
      run: () => {
        close();
        fire('stop');
      }
    });
  C.push({
    l: 'Avvia un nuovo tempo…',
    k: 'start timer inizia',
    run: () => {
      goView('tracker');
      setTimeout(() => {
        const i = $('.tkin');
        if (i) i.focus();
      }, 150);
    }
  });
  C.push({
    l: 'Nuova entry con orario',
    k: 'aggiungi tempo',
    run: () => {
      close();
      editEntry(null, true);
    }
  });
  C.push({
    l: 'Nuovo appunto senza orario',
    k: 'nota',
    run: () => {
      close();
      fire('newnote');
    }
  });
  C.push({
    l: 'Nuovo segnaposto (non lavoro)',
    k: 'pranzo pausa buco',
    run: () => {
      close();
      editEntry(null, true, null, true);
    }
  });
  C.push({
    l: 'Chiudi la giornata',
    k: 'chiusura giorno',
    run: () => {
      close();
      closeDay(dkey(Date.now()));
    }
  });
  C.push({
    l: 'Report Prisma (Excel)',
    k: 'webts commesse',
    run: () => {
      goView('report');
      setTimeout(() => fire('prisma'), 200);
    }
  });
  C.push({
    l: 'Foglio ore UT',
    k: 'ufficio tecnico excel righe',
    run: () => {
      goView('report');
      setTimeout(() => fire('utopen'), 200);
    }
  });
  C.push({
    l: (dExp ? 'Chiudi' : 'Apri') + ' Esplora nel diario',
    k: 'albero explorer',
    run: () => {
      dExp = !dExp;
      lsSet('aika-dexp', dExp ? '1' : '');
      goView('diario');
      render();
    }
  });
  C.push({
    l: (plumbOn ? 'Spegni' : 'Accendi') + ' i collegamenti nel testo',
    k: 'plumber link',
    run: () => {
      close();
      fire('plumb');
    }
  });
  C.push({
    l: (dFull ? 'Mostra tutte le entry' : 'Solo entry con testo') + ' nel diario',
    k: 'appunti filtro',
    run: () => {
      close();
      fire('dfull');
    }
  });
  C.push({
    l: 'Cambia contesto…',
    k: 'vista namespace',
    run: () => {
      close();
      fire('ctx');
    }
  });
  SKINS.forEach(([k, l]) =>
    C.push({
      l: 'Aspetto: ' + l,
      k: 'tema colori skin',
      run: () => {
        close();
        setSkin(k);
        render();
      }
    })
  );
  C.push({
    l: document.body.classList.contains('ribbon') ? 'Menu laterale esteso' : 'Menu laterale a icone',
    k: 'ribbon barra',
    run: () => {
      close();
      fire('ribbon');
    }
  });
  if (sync)
    C.push({
      l: 'Sincronizza ora con Dropbox',
      k: 'sync aggiorna',
      run: () => {
        close();
        fire('dbxSync');
      }
    });
  return C;
}
const palWords = q => low(q).split(/\s+/).filter(Boolean);
function palItems() {
  const q = ($('#palq') || {}).value || '',
    w = palWords(q);
  if (pal.kind === 'p') {
    const C = palCommands();
    return w.length
      ? C.filter(c => {
          const h = low(c.l + ' ' + c.k);
          return w.every(x => h.includes(x));
        })
      : C;
  }
  const es = [...notes()].sort((a, b) => (b.start || b.at || 0) - (a.start || a.at || 0)),
    out = [];
  for (const e of es) {
    if (out.length >= 40) break;
    if (!w.length) {
      out.push(e);
      continue;
    }
    const h = low((e.title || '') + ' ' + (e.project ? proj(e.project).name : '') + ' ' + (e.tags || []).join(' '));
    if (w.every(x => h.includes(x))) {
      out.push(e);
      continue;
    }
  }
  if (w.length && out.length < 40) {
    const seen = new Set(out.map(e => e.id));
    for (const e of es) {
      if (out.length >= 40) break;
      if (seen.has(e.id) || !e.note) continue;
      const h = low(e.note.slice(0, 4000));
      if (w.every(x => h.includes(x))) out.push(e);
    }
  }
  return out.map(e => ({
    l: e.title || 'Senza titolo',
    sub: `${e.project ? proj(e.project).name + ' · ' : ''}${fday(e.start || e.at, { day: 'numeric', month: 'short', year: 'numeric' })}`,
    c: e.project ? proj(e.project).color : '',
    run: () => {
      close();
      if (view === 'diario' && dExp && !coarseNarrow()) {
        exSetId(e.id);
        render();
      } else
        readEntry(
          e.id,
          out.map(x => x.id)
        );
    },
    id: e.id
  }));
}
function palPaint() {
  if (!pal) return;
  const items = palItems().map(x => (x.run ? x : x));
  pal.items = items;
  pal.sel = Math.min(pal.sel, Math.max(0, items.length - 1));
  const l = $('#pall');
  if (!l) return;
  l.innerHTML = items.length
    ? items
        .map(
          (x, i) =>
            `<button type="button" class="palit${i === pal.sel ? ' on' : ''}" data-a="palgo" data-i="${i}" role="option" aria-selected="${i === pal.sel}">${x.c ? `<span class="exdot" style="--c:${esc(x.c)}"></span>` : ''}<span class="pall1">${esc(x.l)}</span>${x.sub ? `<span class="small mute">${esc(x.sub)}</span>` : ''}${x.hint ? `<kbd>${esc(x.hint)}</kbd>` : ''}</button>`
        )
        .join('')
    : '<p class="small mute" style="padding:8px 12px">Niente da mostrare.</p>';
  const on = l.querySelector('.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}
function palOpen(kind) {
  pal = { kind, items: [], sel: 0 };
  modal(
    `<div class="pal"><div class="palrow"><input id="palq" autocomplete="off" spellcheck="false" placeholder="${kind === 'p' ? 'Scrivi un comando…' : 'Cerca una entry per titolo, progetto, tag o testo…'}" aria-label="${kind === 'p' ? 'Comandi' : 'Cerca una entry'}"><button type="button" class="ghost palx" data-a="close" aria-label="Chiudi">${svgi('<path d="M6 6l12 12M18 6L6 18"/>')}</button></div><div id="pall" class="pall" role="listbox"></div><div class="small mute palf">↑↓ per scegliere · Invio per aprire · Esc per chiudere${kind === 'p' ? ' · Ctrl+O per cercare una entry' : ' · Ctrl+P per i comandi'}</div></div>`,
    null
  );
  $('#ov').classList.add('palov');
  palPaint();
  setTimeout(() => {
    const i = $('#palq');
    if (i) i.focus();
  }, 20);
}
function palRun(i) {
  const x = pal && pal.items[i];
  if (!x) return;
  pal = null;
  $('#ov').classList.remove('palov');
  x.run();
}
document.addEventListener('input', ev => {
  if (ev.target.id === 'palq' && pal) {
    pal.sel = 0;
    palPaint();
  }
});
document.addEventListener(
  'keydown',
  ev => {
    const mod = (ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey;
    if (mod && (ev.key === 'p' || ev.key === 'P' || ev.key === 'o' || ev.key === 'O') && ready) {
      if ($('#ov').classList.contains('full') && !pal) return;
      ev.preventDefault();
      ev.stopPropagation();
      palOpen(/p/i.test(ev.key) ? 'p' : 'q');
      return;
    }
    if (pal && ev.target.id === 'palq') {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        const n = pal.items.length;
        if (n) {
          pal.sel = (pal.sel + (ev.key === 'ArrowDown' ? 1 : -1) + n) % n;
          palPaint();
        }
        return;
      }
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        palRun(pal.sel);
        return;
      }
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        pal = null;
        close();
        return;
      }
    }
    // Esplora: e per modificare, ← → tra le entry, quando non si scrive in un campo
    if (
      view === 'diario' &&
      dExp &&
      exId &&
      docs[exId] &&
      !$('#ov').classList.contains('on') &&
      !ev.target.closest('input,textarea,select,[contenteditable]') &&
      !ev.ctrlKey &&
      !ev.metaKey &&
      !ev.altKey
    ) {
      if (ev.key === 'e') {
        ev.preventDefault();
        editEntry(docs[exId]);
        return;
      }
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
        const i = exIds.indexOf(exId),
          to = exIds[i + (ev.key === 'ArrowRight' ? 1 : -1)];
        if (i >= 0 && to) {
          ev.preventDefault();
          exSetId(to);
          exPane();
        }
        return;
      }
      if (ev.key === 'Escape') {
        exSetId('');
        render();
        return;
      }
    }
  },
  true
);
function rdWhen(e) {
  const ss = e.sessions || [],
    run = ss.some(x => !x[1]);
  return ss.length
    ? `${esc(fday(ss[0][0], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${esc(spanTxt(e))}${run ? ' · in corso' : ' · ' + fdur(edur(e))}`
    : `${esc(fday(e.at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${hm(e.at)}`;
}
function rdArticle(e, when) {
  return `<article class="rdbody"><div class="small mute">${when || rdWhen(e)}</div><h1>${isClose(e) ? '<span class="amb">chiusura</span> ' : ''}${esc(e.title || (isClose(e) ? '' : 'Senza titolo'))}</h1>
    <div class="rdchips">${authorChip(e)}${e.project ? pchip(proj(e.project)) + phChip(e) : ''}${ambChip(e)}${tagChips(e)}</div>
    ${e.note ? `<div class="note rdnote">${rnote(e.note, e)}</div>` : '<p class="mute">Nessun appunto.</p>'}${citedHtml(e.id)}</article>`;
}
function readEntry(id, list) {
  const e = docs[id];
  if (!e) return;
  rdCur = id;
  if (list) rdList = list;
  else if (!rdList.includes(id)) rdList = dIds;
  const L = rdList,
    i = L.indexOf(id),
    n = L.length,
    pv = i > 0 ? L[i - 1] : '',
    nx = i >= 0 && i < n - 1 ? L[i + 1] : '';
  const ss = e.sessions || [],
    run = ss.some(x => !x[1]);
  const when = ss.length
    ? `${esc(fday(ss[0][0], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${esc(spanTxt(e))}${run ? ' · in corso' : ' · ' + fdur(edur(e))}`
    : `${esc(fday(e.at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${hm(e.at)}`;
  const nav = (t, l, ic) =>
    `<button type="button" class="ghost sm" data-a="rdnav" data-id="${esc(t)}" aria-label="${l}"${t ? '' : ' disabled'}>${svgi(ic)}</button>`;
  modal(
    `<div class="rd">
   <div class="edtop"><button type="button" class="ghost edback" data-a="close" title="Torna al diario (Esc)">${svgi('<path d="M15 5l-7 7 7 7"/>')}<span>Diario</span></button><span class="edsp"></span>
    ${nav(pv, 'Entry più recente', '<path d="M15 5l-7 7 7 7"/>')}<span class="small mute">${i >= 0 ? i + 1 + ' di ' + n : ''}</span>${nav(nx, 'Entry precedente', '<path d="M9 5l7 7-7 7"/>')}
    <button type="button" data-a="edit" data-id="${esc(e.id)}">${svgi('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>')} Modifica</button></div>
   ${rdArticle(e, when)}</div>`,
    null
  );
  $('#ov').classList.add('full', 'reading');
  $('#box').scrollTop = 0;
  const r = $('#box').querySelector('.rd');
  let x0 = null,
    y0 = 0;
  r.addEventListener(
    'touchstart',
    ev => {
      const t = ev.touches[0];
      x0 = t.clientX;
      y0 = t.clientY;
    },
    { passive: true }
  );
  r.addEventListener(
    'touchend',
    ev => {
      if (x0 == null) return;
      const t = ev.changedTouches[0],
        dx = t.clientX - x0,
        dy = t.clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) {
        const to = dx < 0 ? nx : pv;
        if (to) readEntry(to);
      }
    },
    { passive: true }
  );
  const f = r.querySelector('.edback');
  f && f.focus({ preventScroll: true });
}
const eDayT = e => ((e.sessions || [])[0] || [])[0] ?? e.at;
const faseOn = () => !defs().entry.some(d => low(d.name) === 'fase');
function faseSel(pid, e) {
  const ps = phasesOf(proj(pid));
  if (!ps.length || !faseOn()) return '';
  const ex = (e.fields || {}).fase,
    cur = ex != null && ps.find(f => low(f.name) === low(ex)),
    auto = phaseFor(ps, dkey(eDayT(e)));
  return `<select name="fz" class="edfase" aria-label="Fase del progetto" title="Fase del progetto: automatica secondo la data, oppure scelta a mano"><option value="">${auto ? 'Fase: ' + esc(auto.name) + ' (automatica)' : 'Fase: nessuna (automatica)'}</option>${sortPhases(
    ps
  )
    .map(f => `<option value="${esc(f.name)}"${cur && cur.name === f.name ? ' selected' : ''}>${esc(f.name)}</option>`)
    .join('')}</select>`;
}
function editEntry(e, withTime, pre, ph0) {
  const isNew = !e,
    now = Date.now();
  if (isNew && pre && pre.id) {
    e = { id: pre.id, kind: 'entry', at: pre.at, sessions: [], title: '', project: '', tags: [], note: pre.note || '', fields: {} };
  } else if (isNew) {
    const t = pre ? pre.start : view !== 'tracker' || day === dkey(now) ? now : at(fromKey(day), '09:00');
    e = {
      id: newId(t),
      kind: 'entry',
      at: t,
      sessions: withTime ? [pre ? [pre.start, pre.end] : [t - H, t]] : [],
      title: '',
      project: '',
      tags: [],
      note: '',
      fields: {},
      ...(ph0 ? { tipo: 'segnaposto' } : {})
    };
  }
  const ph = isPh(e);
  const ths = [...themeIndex().values()].sort((a, b) => b.es.length - a.es.length).slice(0, 24),
    ai = ambitoInfo(e),
    run = (e.sessions || []).some(s => !s[1]);
  const tot = (e.sessions || []).reduce((x, [a, b]) => x + ((b || now) - a), 0);
  const when = (e.sessions || []).length
    ? `${esc(fday(e.sessions[0][0], { weekday: 'short', day: 'numeric', month: 'short' }))} · ${esc(spanTxt(e))}${run ? '' : ' · ' + fdur(tot)}`
    : `${esc(fday(e.at, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${hm(e.at)} · appunto senza orario`;
  modal(
    `<div class="ed">
   <div class="edtop"><button class="ghost edback" title="Salva e torna indietro (Esc)">${svgi('<path d="M15 5l-7 7 7 7"/>')}<span>Indietro</span></button>
    <span class="edkind">${ph ? 'Segnaposto' : isNew ? (withTime ? 'Tempo a posteriori' : 'Nuovo appunto') : run ? 'In corso' : 'Entry'} <span class="mute">${esc(e.id)}</span></span><span id="edsaved" class="edsaved small" aria-live="polite">${isNew ? '' : edSavedTxt(e.id)}</span>
    <span class="edsp"></span><button type="button" class="link" data-a="edcancel">Annulla le modifiche</button>${isNew ? '' : `<button type="button" class="ghost" data-a="edel" data-id="${esc(e.id)}">Elimina</button>`}</div>
   <div class="edmain">
    <input name="t" class="edtitle" value="${esc(e.title)}" placeholder="Titolo" aria-label="Titolo">
    <div class="edmeta"><input type="hidden" name="ph" id="phv" value="${ph ? 1 : ''}"><span class="edproj"${ph ? ' hidden' : ''}>${projPick(e.project)}<span id="edfase" data-t="${eDayT(e)}">${faseSel(e.project, e)}</span></span><button type="button" class="phtog${ph ? ' on' : ''}" data-a="phtog" aria-pressed="${ph}" title="Tempo non lavorativo e senza progetto: si vede nel tracker per capire i buchi, ma non conta nelle ore">Segnaposto</button><span class="phq"${ph ? '' : ' hidden'}>${['Pranzo', 'Spostamento', 'Pausa', 'Personale', 'Medico'].map(t => `<button type="button" class="tag" data-a="phq" data-t="${t}">${t}</button>`).join('')}</span><span class="mute">${when}</span>${ambChip(e)}</div>
    ${mdBar()}
    ${(() => {
      const l = nbList(e.id),
        v = l[0];
      return v && v.n !== (e.note || '') && v.n.trim() && v.n.length >= (e.note || '').length
        ? `<div class="nbdraft"><span class="small"><b>Su questo dispositivo c’è una versione degli appunti più recente</b> (${esc(fday(v.t, { day: 'numeric', month: 'short' }))}, ${hm(v.t)}) di quella salvata.</span><button type="button" class="sm" data-a="nbrest" data-id="${esc(e.id)}" data-i="0">Ripristina</button></div>`
        : '';
    })()}<textarea name="n" id="nt" class="ednote" placeholder="Scrivi qui. #tag o [[tema]] per i temi; [[ per collegare un’altra entry; - [ ] per una cosa da fare; **grassetto**, *corsivo*, elenchi con “- ”." aria-label="Appunti" data-id="${esc(e.id)}">${esc(e.note)}</textarea>
    <div id="sklist" class="sklist">${skThumbs(e.note)}</div>${isNew ? '' : citedHtml(e.id)}${isNew ? '' : `<div class="nbwrap">${nbList(e.id).some(v => v.n !== e.note) ? `<button type="button" class="link small" data-a="nbopen" data-id="${esc(e.id)}">Versioni su questo dispositivo</button>` : ''}${syncFor(e.id) ? `<button type="button" class="link small" data-a="dbhist" data-id="${esc(e.id)}">Versioni su Dropbox</button>` : ''}<div id="nbbox"></div></div>`}
    <div class="edtools"><button type="button" class="ghost sm" data-a="sk-new" data-id="${esc(e.id)}">✎ Schizzo a pennino</button><button type="button" class="ghost sm" data-a="attach" data-id="${esc(e.id)}">${svgi('<path d="M15.5 7.5l-6.8 6.8a2 2 0 0 0 2.8 2.8l7-7a4 4 0 0 0-5.6-5.6l-7 7a6 6 0 0 0 8.5 8.5l6-6"/>')} Foto o PDF</button><input type="file" id="attfile" data-id="${esc(e.id)}" accept="image/*,application/pdf" multiple hidden><button type="button" class="ghost sm" data-a="elinkins" data-id="${esc(e.id)}">↗ Collega una entry</button>
     ${
       ths.length
         ? `<span class="small mute">Temi:</span>${ths
             .slice(0, 12)
             .map(t => `<button type="button" class="tag" data-a="ins" data-l="${esc(t.l)}">${esc(t.l)}</button>`)
             .join('')}`
         : ''
     }</div>
   </div>
   <details class="edside" id="edside"><summary>Dettagli: data, tempo, tag, ambito, pianificazione</summary>
    <div class="grid2"><label>Data<input type="date" name="d" value="${dkey(e.at)}" required></label><label>Ora<input type="time" name="h" value="${hm(e.at)}" required></label></div>
    <label>Tag<input name="g" value="${esc((e.tags || []).join(', '))}" placeholder="controsoffitto, VMC"></label>
    <label>Ambito<input name="a" list="ambiti3" value="${esc(e.ambito || '')}" placeholder="automatico: ${esc(ai.a)}"></label><datalist id="ambiti3">${knownAmbiti()
      .map(a => `<option value="${esc(a)}">`)
      .join('')}</datalist>
    ${!e.ambito ? `<p class="small mute edhint">Automatico: <b>${esc(ai.a)}</b> (${esc(ai.why)}).</p>` : ''}
    <label class="swt"><input type="checkbox" id="tson" ${(e.sessions || []).length ? 'checked' : ''}> <span><b>Tempo registrato</b><br><span class="small mute">Spento: appunto senza orario. Acceso: ha inizio e fine.</span></span></label>
    <div id="sesbox"${(e.sessions || []).length ? '' : ' hidden'}><div id="seslist">${(e.sessions || []).map((s, i) => sesRow(i, s[0], s[1])).join('')}</div>
    <div class="row" style="margin-top:6px"><button type="button" class="ghost sm" data-a="sesadd">+ Sessione</button>${!isNew && !run ? `<button type="button" class="ghost sm" data-a="resume" data-id="${esc(e.id)}">▶ Riprendi ora</button>` : ''}</div></div>
    <div class="grid2"><label>Ore previste<input name="pl" inputmode="decimal" value="${e.planned ? esc(String(e.planned).replace('.', ',')) : ''}" placeholder="es. 3 o 2,5"></label><label>Pianificata fino al<input type="date" name="pu" value="${esc(e.until || '')}"></label></div>
    ${fieldsForm(defs().entry, e.fields, 'fe_')}
    ${(() => {
      const other = Object.entries(e.fields || {}).filter(
        ([k]) =>
          !defs().entry.some(d => d.name === k) &&
          !(k === 'fase' && faseOn() && phasesOf(proj(e.project)).some(f => low(f.name) === low((e.fields || {}).fase)))
      );
      return other.length
        ? `<p class="small mute edhint">Altre proprietà: ${other.map(([k, v]) => esc(k) + ': ' + esc(fstr(v))).join(' · ')}</p>`
        : '';
    })()}
    ${isNew ? '' : ctxHtml(dkey(e.at), { ...e, start: e.at })}
   </details></div>`,
    f => {
      let t0 = f.d === dkey(e.at) && f.h === hm(e.at) ? e.at : new Date(f.d + 'T' + f.h).getTime();
      if (isNaN(t0)) return 'Data o ora non valida';
      const rows = [...document.querySelectorAll('#seslist .ses')].map(r => r.dataset.i),
        ss = [];
      for (const i of rows) {
        const d = f['sd' + i],
          o = (e.sessions || [])[+i];
        let a = new Date(d + 'T' + f['ss' + i]).getTime();
        if (isNaN(a)) return 'Sessione non valida';
        let b = f['se' + i] ? new Date(d + 'T' + f['se' + i]).getTime() : null;
        if (b !== null && b <= a) b = addDays(b, 1);
        // orari non toccati: si tengono quelli originali (con i secondi), così aprire e chiudere l'editor non cambia il file e non crea conflitti
        if (o && Math.floor(a / 60000) === Math.floor(o[0] / 60000)) a = o[0];
        if (o && o[1] && b !== null && Math.floor(b / 60000) === Math.floor(o[1] / 60000)) b = o[1];
        ss.push([a, b]);
      }
      ss.sort((x, y) => x[0] - y[0]);
      // ora generale uguale (al minuto) all'inizio della prima sessione: si tiene quello esatto
      if ($('#tson').checked && ss.length && Math.floor(t0 / 60000) === Math.floor(ss[0][0] / 60000)) t0 = ss[0][0];
      // la entry può essere cambiata altrove mentre l'editor era aperto (per esempio fermata dal telefono):
      // quello che qui non hai toccato prende la versione attuale, così uno stop o un nuovo titolo arrivati nel frattempo non si annullano
      const cur0 = docs[e.id];
      if (cur0 && !isNew) {
        const same = (x, y) => JSON.stringify(x || []) === JSON.stringify(y || []);
        if ($('#tson').checked && same(ss, e.sessions)) {
          ss.length = 0;
          ss.push(...(cur0.sessions || []).map(x => [...x]));
        }
        if (t0 === e.at) t0 = cur0.at;
      }
      if (ss.slice(0, -1).some(s => !s[1])) return 'Solo l’ultima sessione può essere ancora in corso';
      const open = ss.length && !ss[ss.length - 1][1];
      const r = running(),
        isph = f.ph === '1';
      if (isph && (!$('#tson').checked || !ss.length || open))
        return 'Un segnaposto ha un inizio e una fine: indica l’orario nei dettagli.';
      if (open && r && r.id !== e.id) return 'C’è già un tempo in corso su un’altra entry: indica l’ora di fine.';
      const ph = parseFloat(String(f.pl || '').replace(',', '.'));
      const tags = f.g
        .split(/[,\n]/)
        .map(s => s.trim().replace(/^#/, ''))
        .filter(Boolean);
      if (isNew && docs[e.id]) e = { ...e, id: newId(Date.now()) }; // l'id è stato preso nel frattempo (per esempio da una entry arrivata da Dropbox)
      const cur = docs[e.id] || e;
      const ne = {
        ...cur,
        at: t0,
        title: !isNew && f.t.trim() === (e.title || '') ? cur.title : f.t.trim(),
        project: isph ? '' : !isNew && f.p === (e.project || '') ? cur.project : f.p,
        tags: !isNew && JSON.stringify(tags) === JSON.stringify(e.tags || []) ? cur.tags : tags,
        note: f.n.replace(/(\n[ \t]*-[ \t]*)+\s*$/, '').replace(/\s+$/, ''),
        sessions: $('#tson').checked ? ss : [],
        fields: readFields(defs().entry, f, 'fe_', cur.fields)
      };
      {
        // fase: tocca il campo solo se l'hai cambiata qui, o se cambiando progetto la fase scelta a mano non esiste più
        const was = (e.fields || {}).fase,
          wasPh = was != null && phasesOf(proj(e.project)).find(x => low(x.name) === low(was)),
          init = wasPh ? wasPh.name : '',
          fl = { ...(ne.fields || {}) };
        if (f.fz !== undefined && f.fz !== init) {
          if (f.fz) fl.fase = f.fz;
          else delete fl.fase;
          ne.fields = fl;
        } else if (wasPh && ne.project !== e.project && !phasesOf(proj(ne.project)).some(x => low(x.name) === low(was))) {
          delete fl.fase;
          ne.fields = fl;
        }
      }
      if (isph) ne.tipo = 'segnaposto';
      else if (ne.tipo === 'segnaposto') delete ne.tipo;
      if (f.a.trim()) ne.ambito = f.a.trim();
      else delete ne.ambito;
      if (ph > 0) ne.planned = ph;
      else delete ne.planned;
      if (ph > 0 && f.pu && f.pu > dkey(t0)) ne.until = f.pu;
      else delete ne.until;
      put(ne);
    }
  );
  $('#ov').classList.add('full');
  const sd = $('#edside');
  if (sd && window.innerWidth >= 900) sd.open = true;
  edState = { id: e.id, isNew, orig: e.note || '' };
  edSavedPaint();
  if (!isNew && !canEdit(e)) {
    const bx = $('#box'),
      t = teamOf(e.vault),
      m = t && (t.settings.members || []).find(x => x.sigla === e.author);
    bx.querySelectorAll('input,textarea,select,.ppb,.mdbar button,[data-a=sk-new],[data-a=edel],[data-a=sesadd],[data-a=resume]').forEach(
      x => {
        x.disabled = true;
      }
    );
    const back = bx.querySelector('.edback');
    back.type = 'button';
    back.dataset.a = 'close';
    bx.querySelector('.edkind').insertAdjacentHTML(
      'beforeend',
      ` <span class="tchip">sola lettura · ${esc(m ? m.name : e.author || '')}${t ? ' · ' + esc(t.name) : ''}</span>`
    );
    return;
  }
  setTimeout(() => {
    const t = e.title ? $('#nt') : $('#box [name=t]');
    if (t) {
      t.focus();
      if (t.id === 'nt') {
        t.selectionStart = t.selectionEnd = t.value.length;
        t.scrollTop = t.scrollHeight;
      }
    }
  }, 40);
}
function editPlan(date, o) {
  o = o || {};
  modal(
    `<h2>Pianifica</h2><div class="grid2"><label>Progetto${projPick(o.project || '')}</label><label>Dal<input type="date" name="d" value="${esc(date)}" required></label><label>Al (compreso)<input type="date" name="u" value="${esc(o.until || date)}"></label><label>Dalle<input type="time" name="o" value="09:00"></label><label>Ore previste in tutto<input name="h" inputmode="decimal" value="${o.until && o.until !== date ? 8 * Math.max(1, planDays({ at: fromKey(date), until: o.until }).length) : 2}" required></label></div>
   <label>Cosa<input name="t" placeholder="Es. revisione computo" value="${esc(o.title || '')}"></label>
   <p class="small mute" style="margin:0">Diventa una entry come le altre: quando la avvii, il tempo reale si registra nella stessa entry. Se dura più giorni, le ore si dividono tra i giorni feriali.</p>
   <div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
    f => {
      const h = parseFloat(String(f.h).replace(',', '.'));
      if (!(h > 0)) return 'Indica le ore previste';
      const a = at(fromKey(f.d), f.o || '09:00');
      const e = {
        id: newId(Date.now()),
        kind: 'entry',
        at: a,
        sessions: [],
        title: f.t.trim(),
        project: f.p,
        tags: [],
        note: '',
        planned: h
      };
      if (f.u && f.u > f.d) e.until = f.u;
      put(e);
    }
  );
}
/* ---------- pagina del progetto: dati, fasi (con commessa e attività del WebTS), ore per fase, ultime entry ---------- */
let pSel = (() => {
  try {
    return sessionStorage.getItem('aika-psel') || '';
  } catch (e) {
    return '';
  }
})();
function setPSel(id) {
  pSel = id || '';
  try {
    sessionStorage.setItem('aika-psel', pSel);
  } catch (e) {}
}
const fdate = k => (k ? fday(fromKey(k), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const phPeriod = f =>
  f.from && f.to ? fdate(f.from) + ' – ' + fdate(f.to) : f.from ? 'dal ' + fdate(f.from) : f.to ? 'fino al ' + fdate(f.to) : 'sempre';
function vProjPage(p) {
  const ss = segs().filter(s => s.project === p.id),
    ps = phasesOf(p),
    sorted = sortPhases(ps),
    tot = ss.reduce((a, s) => a + dur(s), 0);
  const m0 = new Date();
  m0.setDate(1);
  m0.setHours(0, 0, 0, 0);
  const month = ss.filter(s => s.start >= m0.getTime()).reduce((a, s) => a + dur(s), 0);
  const byPh = new Map();
  let none = 0;
  for (const s of ss) {
    const f = phaseOf(s.e, s.start);
    if (f) byPh.set(f, (byPh.get(f) || 0) + dur(s));
    else none += dur(s);
  }
  const today = ps.length ? phaseFor(ps, dkey(Date.now())) : null,
    recent = notes()
      .filter(e => e.project === p.id)
      .sort((a, b) => b.at - a.at)
      .slice(0, 15);
  const meta = [p.client, p.code ? 'commessa ' + p.code : '', ambitoOf({ project: p.id, tags: [] }), p.archived ? 'archiviato' : ''].filter(
    Boolean
  );
  return `<div class="pgtop"><button type="button" class="ghost sm" data-a="projback">${svgi('<path d="M15 5l-7 7 7 7"/>')} Progetti</button></div>
  <h1 class="pgtitle"><span class="sw" style="background:${esc(p.color)}"></span>${esc(p.name)}</h1>
  <p class="small mute pgmeta">${meta.map(esc).join(' · ')}</p>
  <div class="row"><button type="button" class="ghost" data-a="projedit" data-id="${esc(p.id)}">Modifica il progetto</button><button type="button" class="ghost" data-a="dfproj" data-id="${esc(p.id)}">Apri nel diario</button></div>
  <div class="pgstats"><div><b>${fdur(tot)}</b><span>in tutto</span></div><div><b>${fdur(month)}</b><span>questo mese</span></div>${ps.length ? `<div><b>${today ? esc(today.name) : '—'}</b><span>fase di oggi</span></div>` : ''}</div>
  <h2>Fasi</h2>
  <p class="small mute" style="max-width:68ch;margin-top:-4px">Ogni entry del progetto cade nella fase del suo giorno; nell’editor della entry puoi sceglierne un’altra a mano. Commessa e attività del WebTS (facoltative) portano le ore della fase nella sua riga del Report Prisma; il nome della fase finisce nella colonna Fase del Foglio ore UT.</p>
  <div class="phlist">${
    sorted
      .map(f => {
        const i = ps.indexOf(f);
        return `<div class="entry phrow${f === today ? ' now' : ''}" tabindex="0" data-a="phedit" data-id="${esc(p.id)}" data-i="${i}"><div><div class="ti">${esc(f.name)}${f === today ? ' <span class="phc">oggi</span>' : ''}</div><div class="small mute">${esc(phPeriod(f))}${f.code || f.act ? ' · WebTS: ' + esc([f.code, f.act].filter(Boolean).join(' / ')) : ''}</div></div><div class="d"><span>${fdur(byPh.get(f) || 0)}</span></div></div>`;
      })
      .join('') || '<p class="small mute">Nessuna fase: le entry del progetto vanno tutte insieme.</p>'
  }
  ${ps.length && none ? `<div class="entry phrow off"><div><div class="ti mute">Senza fase</div><div class="small mute">entry in giorni non coperti da nessuna fase</div></div><div class="d"><span>${fdur(none)}</span></div></div>` : ''}</div>
  <div class="row" style="margin-top:8px"><button type="button" data-a="phadd" data-id="${esc(p.id)}">+ Fase</button></div>
  <h2>Ultime entry</h2>
  <div class="pgrecent">${recent.map(e => `<div class="entry" tabindex="0" data-a="edit" data-id="${esc(e.id)}" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="ti">${esc(e.title || 'Senza titolo')}</div><div class="small mute">${esc(fday(e.at, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}${phChip(e) ? ' · ' + phChip(e) : ''}</div></div><div class="d"><span>${(e.sessions || []).length ? fdur(edur(e)) : 'appunto'}</span></div></div>`).join('') || '<p class="small mute">Ancora nessuna entry.</p>'}</div>`;
}
function editPhase(pid, i) {
  const p = docs[pid];
  if (!p) return;
  const ps = phasesOf(p),
    f = i != null && ps[i] ? ps[i] : { name: '', from: '', to: '', code: '', act: '' },
    isNew = !(i != null && ps[i]);
  const last = sortPhases(ps).slice(-1)[0],
    sug = [...new Set([...((sett().ut || {}).fasi || []), ...UT_FASI])];
  modal(
    `<h2>${isNew ? 'Nuova fase' : 'Fase'} · ${esc(p.name)}</h2>
   <label>Nome<input name="n" list="phnames" value="${esc(f.name)}" required placeholder="Progettazione, Cantiere…"></label><datalist id="phnames">${sug.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
   <div class="grid2"><label>Dal<input type="date" name="a" value="${esc(f.from || (isNew && last && last.to ? dkey(addDays(fromKey(last.to), 1)) : ''))}"></label><label>Al<input type="date" name="b" value="${esc(f.to)}"></label></div>
   <p class="small mute" style="margin-top:-4px">Lascia vuoto per non mettere limiti. Se due fasi si sovrappongono vale quella iniziata più di recente.</p>
   <label>Commessa WebTS<input name="c" value="${esc(f.code)}" placeholder="C26-0060 - SALESFORCE.COM ITALY…"></label>
   <label>Attività WebTS<input name="t" value="${esc(f.act)}" placeholder="C1T150 CONSTRUCTION MANAGEMENT (se vuota: il nome della fase)"></label>
   <div class="row" style="justify-content:space-between"><div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div>${isNew ? '' : `<button type="button" class="ghost" data-a="phdel" data-id="${esc(pid)}" data-i="${i}">Elimina</button>`}</div>`,
    v => {
      const n = v.n.trim();
      if (!n) return 'Serve un nome';
      if (ps.some((x, j) => j !== i && low(x.name) === low(n))) return 'C’è già una fase con questo nome';
      if (v.a && v.b && v.b < v.a) return 'La fine viene prima dell’inizio';
      const nf = { name: n, from: v.a || '', to: v.b || '', code: v.c.trim(), act: v.t.trim() },
        nps = isNew ? [...ps, nf] : ps.map((x, j) => (j === i ? nf : x));
      if (!isNew && f.name !== n)
        list('entry').forEach(e => {
          if (e.project === pid && (e.fields || {}).fase != null && low(e.fields.fase) === low(f.name))
            put({ ...e, fields: { ...e.fields, fase: n } });
        });
      put({ ...docs[pid], phases: nps });
    }
  );
}
function editProj(p) {
  modal(
    `<h2>Progetto</h2><label>Nome<input name="n" value="${esc(p.name)}" required></label><label>Commessa<input name="c" value="${esc(p.code || '')}"></label><label>Committente<input name="cl" value="${esc(p.client || '')}"></label>
   ${fieldsForm(defs().project, p.fields, 'fp_')}
   <label>Ambito<input name="s" list="ambiti4" value="${esc(p.ambito || 'lavoro')}"></label><datalist id="ambiti4">${knownAmbiti()
     .map(a => `<option value="${esc(a)}">`)
     .join('')}</datalist>
   <div class="small mute">Colore</div><div class="row">${PAL.map(c => `<label style="display:flex;align-items:center;gap:6px"><input type="radio" name="k" value="${c}" ${c === p.color ? 'checked' : ''} style="width:20px;min-height:20px"><span class="sw" style="background:${c};width:22px;height:22px"></span></label>`).join('')}</div>
   <label style="display:flex;align-items:center;gap:8px;color:var(--ink)"><input type="checkbox" name="a" ${p.archived ? 'checked' : ''} style="width:20px;min-height:20px"> Archiviato (non compare nelle nuove entry)</label>
   <div class="row" style="justify-content:space-between"><div class="row"><button>Salva</button><button type="button" class="ghost" data-a="close">Annulla</button></div><button type="button" class="ghost" data-a="projdel" data-id="${esc(p.id)}">Elimina</button></div>`,
    f => {
      if (!f.n.trim()) return 'Serve un nome';
      const clash = list('project').find(o => o.id !== p.id && low(o.name) === low(f.n));
      if (clash) return 'Esiste già un progetto con questo nome';
      put({
        ...p,
        name: f.n.trim(),
        code: f.c.trim(),
        client: f.cl.trim(),
        fields: readFields(defs().project, f, 'fp_', p.fields),
        color: f.k || p.color,
        archived: !!f.a,
        ambito: f.s.trim() || 'lavoro'
      });
    }
  );
}
function copyText(t, label) {
  const ok = () => status(label + ' copiato negli appunti.');
  const fb = () =>
    modal(
      `<h2>${esc(label)}</h2><p class="small mute">Seleziona e copia il testo.</p><pre class="copy">${esc(t)}</pre><div class="row"><button type="button" data-a="close">Chiudi</button></div>`,
      null
    );
  try {
    navigator.clipboard.writeText(t).then(ok, fb);
  } catch (e) {
    fb();
  }
}

/* ---------- render ---------- */
const V = {
  tracker: vTracker,
  planner: vPlanner,
  trackplan: vTrackPlan,
  diario: vDiario,
  equilibrio: vEquilibrio,
  report: vReport,
  progetti: vProgetti,
  impostazioni: vImpostazioni
};
function render() {
  if (!ready) {
    $('#view').innerHTML = vWelcome();
    return;
  }
  ctxBadge();
  renderNav();
  sbRun();
  const ae = document.activeElement;
  if (view === 'diario' && $('#dres') && ae && ae.id === 'dq') {
    dFill();
    return;
  }
  if (
    ae &&
    $('#view').contains(ae) &&
    ae.matches('textarea,input:not([type=date]):not([type=search]):not([type=checkbox]):not([type=radio])') &&
    ae.value
  ) {
    pend = true;
    return;
  }
  const sc = $('#tkscroll') || $('#pscroll'),
    keep = sc && { k: lastTk, t: sc.scrollTop, l: sc.scrollLeft };
  try {
    sessionStorage.setItem('aika-day', day);
  } catch (e) {}
  document.body.classList.toggle('wide', view === 'tracker' || view === 'planner' || view === 'report');
  warnBadge();
  whoBadge();
  $('#view').innerHTML = V[view]();
  if (view === 'diario') dFill();
  tick();
  hydrate();
  const ns = $('#tkscroll');
  fitTk();
  if (ns) {
    const k = tkKey();
    if (keep && keep.k === k) {
      ns.scrollTop = keep.t;
      ns.scrollLeft = keep.l;
    } else tkScrollTo(ns);
    lastTk = k;
  }
  const np = $('#pscroll');
  if (np) {
    const k = 'p:' + pz.zoom + ':' + dkey(pRange()[0]);
    if (keep && keep.k === k) {
      np.scrollTop = keep.t;
      np.scrollLeft = keep.l;
    } else pScrollTo(np);
    lastTk = k;
  }
}
let lastTk = '';
function sbRun() {
  const el = document.getElementById('sbrun');
  if (!el) return;
  const r = !aligning && running();
  if (!r) {
    if (el.innerHTML) el.innerHTML = '';
    return;
  }
  const t = clock(dur(r)),
    ti = r.title || 'Senza titolo';
  if (el.dataset.id !== r.id || !el.firstChild) {
    el.dataset.id = r.id;
    el.innerHTML = `<button type="button" data-a="edit" data-id="${esc(r.id)}" title="Apri la entry in corso"><span class="sbdot"></span><span class="sbt">${esc(ti)}</span> <b data-run>${t}</b></button>`;
  }
}
function tick() {
  sbRun();
  const r = running();
  if (!r || aligning) return;
  const s = Math.floor(dur(r) / 1000),
    el = $('#elapsed');
  if (el) el.textContent = Math.floor(s / 3600) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
  document.querySelectorAll('[data-run],[data-clock]').forEach(x => (x.textContent = clock(dur(r))));
  document.querySelectorAll('[data-base]').forEach(x => {
    const v = +x.dataset.base + dur(r);
    x.textContent = x.dataset.fmt === 'tot' ? ftot(v) : clock(v);
  });
}
setInterval(tick, 1000);
let pend = false;
document.addEventListener('focusout', () => {
  if (pend) {
    pend = false;
    setTimeout(render, 0);
  }
});
setInterval(() => {
  if (view === 'tracker' && running() && !$('#ov').classList.contains('on')) render();
}, 60000);
const ALIAS = { oggi: 'tracker', memoria: 'diario', percorsi: 'diario', lavori: 'progetti' };
const route = () => {
  let h = location.hash.slice(1);
  h = ALIAS[h] || h;
  document.body.classList.remove('navopen');
  vAnim();
  if (h.startsWith('diario-')) {
    if (openView(h.slice(7))) {
      view = 'diario';
    } else {
      view = 'diario';
      dview = '';
    }
  } else {
    if (h === 'diario' && dview) {
      dview = '';
      df = DF0();
    }
    view = V[h] ? h : 'tracker';
  }
  if (view !== 'progetti') setPSel('');
  render();
  window.scrollTo(0, 0);
};
window.addEventListener('hashchange', route);

/* ---------- eventi ---------- */
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-a]');
  if (!b) return;
  const a = b.dataset.a,
    id = b.dataset.id;
  if (b.tagName === 'A' || b.tagName === 'BUTTON') ev.preventDefault();
  const act = {
    stop: () => {
      rpop = false;
      rDraft = null;
      stopRunning();
      buzz([25, 70, 25]);
    },
    rok: () => {
      rCommit();
      rpop = false;
      render();
    },
    edit: () => {
      close();
      if (docs[id]) editEntry(docs[id]);
    },
    new: () => editEntry(null, true),
    newnote: () => editEntry(null, false),
    resume: () => {
      close();
      startTimer({ id, go: view !== 'tracker' }).then(ok => {
        if (ok && view !== 'tracker') location.hash = 'tracker';
      });
    },
    sesadd: () => {
      const l = $('#seslist'),
        i = Math.max(-1, ...[...l.querySelectorAll('.ses')].map(x => +x.dataset.i)) + 1,
        f = $('#box'),
        d = f.querySelector('[name=d]').value || day,
        n = Date.now(),
        s = d === dkey(n) ? n - H : at(fromKey(d), '09:00');
      l.insertAdjacentHTML('beforeend', sesRow(i, s, s + H));
      sesSyncAt();
    },
    sesdel: () => {
      b.closest('.ses').remove();
      sesSyncAt();
    },
    ctx: chooseCtx,
    ctxset: () => {
      close();
      setCtx(b.dataset.k);
    },
    ctxadd: () => editCtx(null),
    ctxedit: () => editCtx(b.dataset.k),
    ctxdel: () => {
      const st = sett(),
        c = { ...ctxs() };
      delete c[b.dataset.k];
      if (ctx === b.dataset.k) setCtx('completo');
      put({ ...st, contexts: c });
      close();
    },
    ruleadd: () => editRule(null),
    ruleedit: () => editRule(+b.dataset.i),
    ruledel: () => {
      const st = sett(),
        rules = [...(st.rules || [])];
      rules.splice(+b.dataset.i, 1);
      put({ ...st, rules });
      close();
    },
    edel: () => {
      del(id);
      close();
    },
    close,
    ins: () => {
      const t = $('#nt'),
        s = '[[' + b.dataset.l + ']] ',
        p = t.selectionStart ?? t.value.length;
      t.value = t.value.slice(0, p) + s + t.value.slice(p);
      t.focus();
      t.selectionStart = t.selectionEnd = p + s.length;
    },
    dprev: () => {
      day = dkey(addDays(fromKey(day), -1));
      render();
    },
    dnext: () => {
      day = dkey(addDays(fromKey(day), 1));
      render();
    },
    dtoday: () => {
      day = dkey(Date.now());
      render();
    },
    tkprev: () => {
      day = dkey(addDays(fromKey(day), tk.mode === 'week' ? -7 : -1));
      render();
    },
    tknext: () => {
      day = dkey(addDays(fromKey(day), tk.mode === 'week' ? 7 : 1));
      render();
    },
    tkpick: () => {
      const i = $('#dpick');
      try {
        i.showPicker();
      } catch (e) {
        i.focus();
        i.click();
      }
    },
    tktab: () => {
      tk.tab = b.dataset.v;
      saveTk();
      render();
    },
    tkday: () => {
      day = b.dataset.d;
      if (tk.mode === 'week') {
        tk.mode = 'day';
        tk.tab = 'cal';
        saveTk();
      }
      render();
    },
    closeday: () => closeDay(b.dataset.d),
    teamnew: createTeamDialog,
    teamopen: joinTeamDialog,
    teamjoin: () => joinTeam(b.dataset.p),
    teammembers: () => membersDialog(teamOf(b.dataset.id)),
    teamforget: () => forgetTeam(teamOf(b.dataset.id)),
    who: () => {
      who = who === 'team' ? 'io' : 'team';
      try {
        localStorage.setItem('aika-chi', who);
      } catch (e) {}
      VER++;
      whoBadge();
      render();
    },
    gowarn: () => {
      location.hash = 'impostazioni';
      setTimeout(() => {
        const e = document.querySelector('#view .echo');
        e && e.scrollIntoView({ block: 'start' });
      }, 60);
    },
    tkmodeset: () => {
      tk.mode = b.dataset.v;
      saveTk();
      render();
    },
    gcol: () => {
      const f = $('#box');
      f.querySelector('[name=c]').value = b.dataset.v || '#000000';
      if (!b.dataset.v) {
        const [by, k] = JSON.parse(f.dataset.gk);
        const st = sett(),
          c = { client: {}, ambito: {}, tag: {}, ...(st.colors || {}) },
          key = { committente: 'client', ambito: 'ambito', tag: 'tag' }[by];
        c[key] = { ...c[key] };
        delete c[key][k];
        put({ ...st, colors: c });
        close();
        return;
      }
      f.requestSubmit();
    },
    tkcol: () => editGroupColor(b.dataset.by, b.dataset.k),
    prisma: () => {
      prs = null;
      prismaOpen();
    },
    utopen: () => {
      uts = null;
      utOpen();
    },
    utcopy: () => utCopy(),
    utxlsx: () => utDownload(),
    prrow: () => {
      prRead();
      prs.cfg.rows.push({ commessa: '', attivita: '', projects: [] });
      prismaOpen();
    },
    prdel: () => {
      prRead();
      const i = +b.dataset.i;
      prs.cfg.rows.splice(i, 1);
      prs.off = new Set([...prs.off].filter(k => k !== i).map(k => (k > i ? k - 1 : k)));
      prismaOpen();
    },
    pradd: () => {
      prRead();
      const p = list('project').find(x => x.name === b.dataset.n);
      prs.cfg.rows.push({ commessa: (p && p.code) || '', attivita: '', projects: [b.dataset.n] });
      prismaOpen();
    },
    phnew: () => editEntry(null, true, null, true),
    phtog: () => {
      const on = !b.classList.contains('on');
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
      $('#phv').value = on ? '1' : '';
      const pj = $('#box .edproj'),
        q = $('#box .phq');
      if (pj) pj.hidden = on;
      if (q) q.hidden = !on;
      const k = $('#box .edkind');
      if (k && on) k.firstChild.textContent = 'Segnaposto ';
    },
    phq: () => {
      const t = $('#box [name=t]');
      if (t) {
        t.value = b.dataset.t;
        t.focus();
      }
    },
    edcancel: () => {
      const st = edState,
        tt = $('#nt');
      if (
        st &&
        tt &&
        tt.value.trim() &&
        tt.value !== st.orig &&
        !confirm(
          'Hai scritto o cambiato degli appunti. Annullando li perdi (resta solo una copia in «Versioni precedenti»). Vuoi davvero annullare?'
        )
      )
        return;
      clearTimeout(edTimer);
      if (st && st.isNew && tt) {
        nbKeep(st.id, tt.value, true);
        nbDismiss(st.id);
      }
      if (st && st.auto && !st.isNew && docs[st.id]) {
        const t = $('#nt');
        if (t) nbKeep(st.id, t.value, true);
        put({ ...docs[st.id], note: st.orig });
      }
      close();
    },
    nbrec: () => {
      const id = b.dataset.id;
      close();
      if (docs[id]) {
        editEntry(docs[id]);
        return;
      }
      nbRecover(id);
    },
    nbdis: () => {
      nbDismiss(b.dataset.id);
      const r = b.closest('.nbv');
      if (r) r.remove();
      if (!$('#box .nbv')) close();
    },
    nblist: () => nbListView(),
    nbedit: () => {
      const id = b.dataset.id;
      close();
      if (docs[id]) {
        editEntry(docs[id]);
        setTimeout(() => nbOpen(id), 50);
      }
    },
    nbopen: () => nbOpen(b.dataset.id),
    dexp: () => {
      dExp = !dExp;
      lsSet('aika-dexp', dExp ? '1' : '');
      render();
    },
    exopen: () => {
      ev.preventDefault();
      const t = b.dataset.id;
      if (!t || !docs[t]) return;
      if (coarseNarrow()) {
        readEntry(t, exIds);
        return;
      }
      exSetId(t);
      if (!$('#expane')) {
        render();
        return;
      }
      exPane();
      const pn = $('#expane');
      if (pn) pn.scrollTop = 0;
    },
    extog: () => {
      exToggle(b.dataset.k);
      exFill();
    },
    exall: () => {
      exAll.add(b.dataset.k);
      exFill();
    },
    exg: () => {
      exGroup = b.dataset.v === 'progetto' ? 'progetto' : 'data';
      lsSet('aika-exg', exGroup);
      exFill();
    },
    exclose: () => {
      exSetId('');
      render();
    },
    ribbon: () => {
      const r = !document.body.classList.contains('ribbon');
      document.body.classList.toggle('ribbon', r);
      lsSet('aika-nav', r ? 'ribbon' : 'full');
    },
    qopen: () => palOpen('q'),
    popen: () => palOpen('p'),
    palgo: () => palRun(+b.dataset.i),
    dbhist: () => dbHist(b.dataset.id),
    dbprops: () => {
      const row = b.closest('.nbv'),
        en = row && row._en,
        id = b.dataset.id,
        cur = docs[id];
      if (!en || !cur) return;
      const t = $('#nt');
      const keep = t ? t.value : cur.note;
      close();
      put({
        ...cur,
        at: en.at,
        title: en.title,
        project: en.project,
        sessions: en.sessions,
        tags: en.tags,
        ...(en.ambito ? { ambito: en.ambito } : {}),
        note: keep
      });
      editEntry(docs[id]);
      status('Titolo, progetto e orari ripristinati dalla versione su Dropbox; gli appunti sono quelli di adesso.');
    },
    dbrev: () => dbRev(b.dataset.id, b.dataset.rev, b.closest('.nbv')),
    dbrest: () => {
      const row = b.closest('.nbv'),
        t = $('#nt');
      if (!row || !t) return;
      const id = t.dataset.id;
      if (t.value.trim()) nbKeep(id, t.value, true);
      t.value = row.dataset.note || '';
      t.dispatchEvent(new Event('input', { bubbles: true }));
      $('#nbbox').innerHTML = '';
      status('Appunti ripristinati dalla versione su Dropbox.');
    },
    nbrest: () => {
      const now = ($('#nt') || {}).value || '',
        v = nbList(b.dataset.id).filter(x => x.n !== now)[+b.dataset.i],
        t = $('#nt');
      if (!v || !t) return;
      if (now.trim()) nbKeep(b.dataset.id, now, true);
      t.value = v.n;
      t.dispatchEvent(new Event('input', { bubbles: true }));
      $('#nbbox').innerHTML = '';
      status('Appunti ripristinati nell’editor: torna indietro per salvarli.');
    },
    cfopen: () => cfOpen(b.dataset.p),
    cfkeep: async () => {
      const f = $('#box'),
        p = f.dataset.cf;
      close();
      await cfDone(p, b.dataset.v === 'b' ? f.dataset.cfb || null : null);
    },
    cclean: async () => {
      const r = await vault.cleanConflicts();
      render();
      status(
        r.removed
          ? `Eliminate ${r.removed} copie uguali all’originale${r.left ? `; ne restano ${r.left} con differenze da controllare` : ''}.`
          : 'Nessuna copia è uguale all’originale: vanno controllate a mano.'
      );
    },
    ppopen: () => {
      const w = b.closest('.pp');
      if (ppCur && ppCur.wrap === w) ppClose();
      else ppOpen(w);
    },
    rpop: () => {
      if (rpop) rCommit();
      rpop = !rpop;
      render();
      if (rpop)
        setTimeout(() => {
          const i = $('#rstart');
          i && i.focus();
        }, 0);
    },
    rback: () => {
      const r = running();
      if (r) {
        const base = rDraftTime() ?? r.start;
        rDraft = null;
        setRunStart(base - +b.dataset.v * 60000);
      }
      render();
    },
    md: () => {
      const t = b.closest('form,label,div').querySelector('textarea') || $('#nt');
      if (t) mdApply(t, b.dataset.v);
    },
    skin: () => {
      setSkin(b.dataset.v);
      render();
    },
    undo: () => {
      const p = undoPrev;
      undoPrev = null;
      const el = $('#undot');
      if (el) el.hidden = true;
      clearTimeout(undoT);
      if (p && docs[p.id]) {
        put(p);
        status('Modifica annullata.');
      }
    },
    buzztest: () => {
      if (!('vibrate' in navigator)) {
        status('Questo browser non permette alle app web di far vibrare il telefono.');
        return;
      }
      let ok = false;
      try {
        ok = navigator.vibrate([60, 90, 60]);
      } catch (e) {}
      status(
        ok
          ? 'Vibrazione chiesta al telefono. Se non l’hai sentita: in Android, Impostazioni › Suoni e vibrazione › Intensità vibrazione, alza «Feedback al tocco»; e controlla che non sia attivo «Non disturbare» o il risparmio energetico.'
          : 'Il telefono ha rifiutato la vibrazione (succede finché non tocchi la pagina, o se Chrome la blocca).'
      );
    },
    tinta: () => {
      const v = b.dataset.v;
      setTinta(v !== 'none' && low(tinta) === v ? 'none' : v, true);
      render();
    },
    wprev: () => {
      wk = addDays(wk, -7);
      render();
    },
    wnext: () => {
      wk = addDays(wk, 7);
      render();
    },
    wnow: () => {
      wk = monday(Date.now());
      render();
    },
    padd: () => editPlan(b.dataset.d),
    pstart: async () => {
      if (await startTimer({ id, go: 1 })) location.hash = 'tracker';
    },
    eqprev: () => {
      shiftDay(-7);
      render();
    },
    eqnext: () => {
      shiftDay(7);
      render();
    },
    eqnow: () => {
      day = dkey(Date.now());
      render();
    },
    slotadd: () => editSlot(null),
    slotedit: () => editSlot(docs[id]),
    slotdel: () => {
      del(id);
      close();
    },
    budget: editBudget,
    preset,
    wcopy: async () => {
      const w = monday(fromKey(day)),
        prev = list('entry').filter(e => e.planned > 0 && visible(e) && e.at >= addDays(w, -7) && e.at < w);
      if (!prev.length) {
        status('Nessuna pianificazione nella settimana precedente.');
        return;
      }
      for (const e of prev) {
        put({
          id: newId(addDays(e.at, 7)),
          kind: 'entry',
          at: addDays(e.at, 7),
          sessions: [],
          title: e.title,
          project: e.project,
          tags: [...(e.tags || [])],
          note: '',
          planned: e.planned,
          ...(e.until ? { until: dkey(addDays(fromKey(e.until), 7)) } : {}),
          ...(e.ambito ? { ambito: e.ambito } : {})
        });
      }
      status(prev.length + ' pianificazioni copiate.');
    },
    pprev: () => {
      pShift(-1);
      render();
    },
    pnext: () => {
      pShift(1);
      render();
    },
    pnow: () => {
      day = dkey(Date.now());
      render();
    },
    pzoom: () => {
      pz.zoom = b.dataset.v;
      savePz();
      render();
    },
    ppick: () => {
      const i = $('#ppick');
      try {
        i.showPicker();
      } catch (e) {
        i.focus();
        i.click();
      }
    },
    theme: () => {
      close();
      df = { ...DF0(), themes: [b.dataset.k] };
      dview = '';
      dlimit = 60;
      if (view !== 'diario' || location.hash !== '#diario') location.hash = 'diario';
      else {
        render();
        window.scrollTo(0, 0);
      }
    },
    tday: () => {
      close();
      df = { ...DF0(), per: 'custom', from: b.dataset.d, to: b.dataset.d };
      dview = '';
      if (location.hash !== '#diario') location.hash = 'diario';
      else render();
    },
    dfday: () => {
      const k = b.dataset.d;
      day = k;
      if (df.per === 'custom' && df.from === k && df.to === k) setDf({ per: 'tutto', from: '', to: '' });
      else setDf({ per: 'custom', from: k, to: k });
    },
    gday: () => {
      day = b.dataset.d;
      location.hash = 'tracker';
    },
    mprev: () => {
      shiftPer('month', -1);
      dFill();
    },
    mnext: () => {
      shiftPer('month', 1);
      dFill();
    },
    dfrmp: () => setDf({ projects: df.projects.filter(x => x !== b.dataset.v) }),
    dfrmt: () => setDf({ themes: df.themes.filter(x => x !== b.dataset.v) }),
    dfrma: () => setDf({ ambito: '' }),
    dfrmf: () => setDf({ fields: df.fields.filter((_, i) => i !== +b.dataset.v) }),
    dfaddf: () => {
      close();
      setDf({ fields: [...df.fields, { k: b.dataset.k, v: b.dataset.v }] });
    },
    defadd: () => editDef(b.dataset.s, null),
    defedit: () => editDef(b.dataset.s, +b.dataset.i),
    defdel: () => {
      const ds = defs(),
        sc = b.dataset.s;
      put({ ...sett(), defs: { ...ds, [sc]: ds[sc].filter((_, i) => i !== +b.dataset.i) } });
      close();
    },
    dfrmd: () => setDf({ per: 'tutto', from: '', to: '' }),
    dfrms: () => setDf({ solo: '' }),
    dfreset: () => {
      if (dview) {
        dview = '';
        location.hash = 'diario';
      }
      setDf(DF0());
    },
    dfsave: saveView,
    dmore: () => {
      dlimit += 60;
      dFill();
    },
    dfupd: () => {
      const st = sett();
      put({ ...st, views: views().map(v => (slug(v.name) === dview ? { ...v, f: JSON.parse(JSON.stringify(df)) } : v)) });
      status('Vista aggiornata.');
    },
    dfdel: () => {
      const st = sett();
      put({ ...st, views: views().filter(v => slug(v.name) !== dview) });
      dview = '';
      location.hash = 'diario';
      status('Vista eliminata.');
    },
    dfproj: () => {
      df = { ...DF0(), projects: [id] };
      dview = '';
      location.hash = 'diario';
    },
    plp: () => {
      ev.stopPropagation();
      close();
      df = { ...DF0(), projects: [id] };
      dview = '';
      dlimit = 60;
      if (location.hash !== '#diario') location.hash = 'diario';
      else {
        render();
        window.scrollTo(0, 0);
      }
    },
    plq: () => {
      ev.stopPropagation();
      close();
      df = { ...DF0(), q: b.dataset.q };
      dview = '';
      dlimit = 60;
      if (location.hash !== '#diario') location.hash = 'diario';
      else {
        render();
        window.scrollTo(0, 0);
      }
    },
    pld: () => {
      ev.stopPropagation();
      close();
      editPlan(b.dataset.d, { project: b.dataset.p, title: b.dataset.t });
    },
    dread: () => {
      if (ev.target.closest('a,button,input,select,textarea,summary')) return;
      if (getSelection && String(getSelection()).length > 2) return;
      const box = b.closest('.dbox');
      readEntry(id, box ? [...box.querySelectorAll('[data-a=dread]')].map(x => x.dataset.id) : dIds);
    },
    rdnav: () => {
      if (id) readEntry(id);
    },
    dmode: () => {
      rdMode = b.dataset.v !== 'm';
      try {
        localStorage.setItem('aika-dmode', rdMode ? 'r' : 'm');
      } catch (e) {}
      render();
    },
    att: async () => {
      ev.preventDefault();
      ev.stopPropagation();
      const name = b.dataset.file,
        sv = [vault, ...teams.map(t => t.v)].find(v => v && v.assetPath(name));
      const u = sv && (await assetUrl(sv, name));
      if (!u) {
        status('File non trovato nel vault: ' + name);
        return;
      }
      attView(name, u);
    },
    attclose: () => {
      const o = document.getElementById('attov');
      if (o) o.remove();
    },
    elink: () => {
      ev.preventDefault();
      ev.stopPropagation();
      const t = docs[id];
      if (!t) return;
      if ($('#ov').classList.contains('reading') || (view === 'diario' && rdMode)) readEntry(id, [id]);
      else {
        close();
        editEntry(t);
      }
    },
    task: () => {
      ev.stopPropagation();
      buzz(20);
      const e = docs[id];
      if (!e || !canEdit(e)) return;
      const ls = String(e.note || '').split('\n'),
        i = +b.dataset.i;
      if (ls[i] == null) return;
      ls[i] = ls[i].replace(/^(\s*[-*+] \[)([ xX])(\])/, (_, a, c, z) => a + (c === ' ' ? 'x' : ' ') + z);
      put({ ...e, note: ls.join('\n') });
      if (rdCur === id) readEntry(id);
    },
    attach: () => {
      const f = $('#attfile');
      if (f) {
        f.dataset.id = b.dataset.id;
        f.click();
      }
    },
    elinkins: () => elinkPanel(b),
    reorg: reorganize,
    cmdcreate: cmdCreate,
    cmdrun: runCommands,
    pldel: () => {
      const rs = [...(sett().plumb || [])];
      rs.splice(+b.dataset.i, 1);
      put({ ...sett(), plumb: rs });
      render();
    },
    dumpopen: () => {
      const k = $('#dumpsel');
      if (k) dumpOpen(k.value);
    },
    dumpview: () => dumpView(b.dataset.p),
    dumpback: () => {
      if (dumpCur) dumpOpen(dumpCur.key);
    },
    dumprestore: () => dumpRestore(b.dataset.p),
    dfull: () => {
      dFull = !dFull;
      try {
        localStorage.setItem('aika-dfull', dFull ? '1' : '0');
      } catch (e) {}
      dlimit = 60;
      render();
    },
    plumb: () => {
      plumbOn = !plumbOn;
      try {
        localStorage.setItem('aika-plumb', plumbOn ? '1' : '0');
      } catch (e) {}
      VER++;
      render();
    },
    tagren: () => renameTag(b.dataset.k),
    tpprev: () => {
      shiftDay(-7);
      render();
    },
    tpnext: () => {
      shiftDay(7);
      render();
    },
    tpnow: () => {
      day = dkey(Date.now());
      render();
    },
    menu: () => document.body.classList.toggle('navopen'),
    rprev: () => {
      shiftPer(rp.per, -1);
      render();
    },
    rnext: () => {
      shiftPer(rp.per, 1);
      render();
    },
    cmd: () => copyText(reportMd(), 'Report'),
    ccsv: () => copyText(reportCsv(), 'CSV'),
    rpdf: rPdfDialog,
    dcsv: () => {
      const [a, b2] = range(),
        blob = new Blob(['\ufeff' + reportCsv()], { type: 'text/csv' }),
        l = document.createElement('a');
      l.href = URL.createObjectURL(blob);
      l.download = `Aika report ${dkey(a)}_${dkey(b2 - 1)}.csv`;
      document.body.appendChild(l);
      l.click();
      setTimeout(() => {
        URL.revokeObjectURL(l.href);
        l.remove();
      }, 2000);
    },
    rtog: () => {
      const k = b.dataset.k;
      if (ropen.has(k)) ropen.delete(k);
      else ropen.add(k);
      render();
    },
    rfil: () => rFilterDialog(b.dataset.k),
    rclear: () => {
      rfil.clients = [];
      rfil.projects = [];
      rfil.tags = [];
      rfil.ambiti = [];
      rfil.q = '';
      ropen.clear();
      render();
    },
    projedit: () => editProj(docs[id]),
    projpage: () => {
      setPSel(id);
      render();
      window.scrollTo(0, 0);
    },
    projback: () => {
      setPSel('');
      render();
    },
    phadd: () => editPhase(id, null),
    phedit: () => editPhase(id, +b.dataset.i),
    phdel: () => {
      const p = docs[id],
        i = +b.dataset.i,
        f = phasesOf(p)[i];
      if (!f) return;
      const n = list('entry').filter(e => e.project === id && (e.fields || {}).fase != null && low(e.fields.fase) === low(f.name)).length;
      if (b.dataset.sure !== '1') {
        b.dataset.sure = '1';
        b.textContent = n ? `Elimina (${n} entry scelte a mano tornano automatiche)` : 'Conferma';
        return;
      }
      list('entry').forEach(e => {
        if (e.project === id && (e.fields || {}).fase != null && low(e.fields.fase) === low(f.name)) {
          const fl = { ...e.fields };
          delete fl.fase;
          put({ ...e, fields: fl });
        }
      });
      close();
      put({ ...p, phases: phasesOf(p).filter((_, j) => j !== i) });
    },
    projdel: () => {
      const n = list('entry').filter(e => e.project === id).length;
      if (n && b.dataset.sure !== '1') {
        b.dataset.sure = '1';
        b.textContent = n + ' entry restano senza progetto: conferma';
        return;
      }
      del(id);
      close();
    },
    zip: exportZip,
    toggl: togglDialog,
    imp: importDialog,
    pick: () => pickFolder(false),
    move: () => pickFolder(true),
    rescan: async () => {
      await vault.rescan(true);
      render();
      status('File riletti.');
    },
    'sk-new': () => {
      const pv = $('#box [name=p]'),
        sv = vaultOf(homeOf({ kind: 'entry', project: pv ? pv.value : '' })) || vault;
      let n = 1;
      while (sv.assetPath(`${id} schizzo ${n}.svg`)) n++;
      openSketch({ vault: sv, baseName: `${id} schizzo ${n}`, onSaved: name => insertEmbed(name) });
    },
    'sk-edit': () => {
      const name = b.dataset.file,
        sv = [vault, ...teams.map(t => t.v)].find(v => v && v.assetPath(name));
      if (!sv) {
        status('File non trovato nel vault: ' + name);
        return;
      }
      openSketch({
        vault: sv,
        file: name,
        onSaved: n => {
          forgetAsset(n);
          document.querySelectorAll('img.sk').forEach(i => {
            if (i.dataset.file === n) {
              i.removeAttribute('src');
              delete i.dataset.l;
            }
          });
          hydrate();
        }
      });
    },
    dbxConnect: connectDropbox,
    dbxSync: () => runSync(true),
    dbxOff: disconnectDropbox,
    welcomePick: () => pickFolder(false),
    welcomeReopen: reopenFolder,
    welcomeBrowser: openBrowserStore,
    restore: () =>
      modal(
        `<h2>Importa dalla prima versione</h2><p class="small mute">Nella prima versione di Aika (la pagina su claude.ai) vai in Lavori → “Copia backup (JSON)”, poi incolla qui il testo. Ogni elemento diventa un file del vault.</p><textarea name="j" required></textarea><div class="row"><button>Importa</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
        f => {
          let arr;
          try {
            arr = JSON.parse(f.j);
          } catch (e) {
            return 'Testo non valido';
          }
          if (!Array.isArray(arr)) return 'Testo non valido';
          const n = vault.importBackup(arr);
          VER++;
          render();
          status(n + ' elementi importati e salvati come file.');
        }
      )
  };
  act[a] && act[a]();
});
document.addEventListener('mousedown', ev => {
  if (ev.target.closest('.mdbar')) ev.preventDefault();
});
document.addEventListener('pointerdown', ev => {
  if (rpop && !ev.target.closest('.tkpopw')) {
    rCommit();
    rpop = false;
    setTimeout(render, 0);
  }
});
document.addEventListener('focusout', ev => {
  const t = ev.target;
  if ((t.id === 'rstart' || t.id === 'rday') && ev.relatedTarget && !ev.relatedTarget.closest('.tkpopw')) rCommit();
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'rstart' || t.id === 'rday') rDraft = { h: $('#rstart').value, d: $('#rday').value };
});
document.addEventListener('keydown', ev => {
  const t = ev.target;
  if ((t.id === 'rstart' || t.id === 'rday') && ev.key === 'Enter') {
    ev.preventDefault();
    rDraft = { h: $('#rstart').value, d: $('#rday').value };
    rCommit();
    rpop = false;
    render();
  }
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && rpop) {
    rpop = false;
    rDraft = null;
    render();
    return;
  }
  if (rdCur && $('#ov').classList.contains('reading')) {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      close();
      return;
    }
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
      const i = rdList.indexOf(rdCur),
        to = rdList[i + (ev.key === 'ArrowRight' ? 1 : -1)];
      if (i >= 0 && to) {
        ev.preventDefault();
        readEntry(to);
      }
      return;
    }
    if (ev.key === 'e' && !ev.ctrlKey && !ev.metaKey) {
      ev.preventDefault();
      const id = rdCur;
      close();
      if (docs[id]) editEntry(docs[id]);
      return;
    }
  }
  if (ev.target.id === 'nt') {
    const t = ev.target;
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && /^[bi]$/i.test(ev.key)) {
      ev.preventDefault();
      mdApply(t, ev.key.toLowerCase());
      return;
    }
    if (ev.key === 'Enter' && !ev.shiftKey && t.selectionStart === t.selectionEnd) {
      const v = t.value,
        a = t.selectionStart,
        ls = v.lastIndexOf('\n', a - 1) + 1,
        line = v.slice(ls, a),
        m = line.match(/^(\s*)- (.*)$/);
      if (m) {
        ev.preventDefault();
        const tk = /^\[[ xX]\] ?/.test(m[2]),
          rest = tk ? m[2].replace(/^\[[ xX]\] ?/, '') : m[2];
        if (!rest.trim()) {
          t.value = v.slice(0, ls) + v.slice(a);
          t.selectionStart = t.selectionEnd = ls;
        } else {
          const ins = '\n' + m[1] + (tk ? '- [ ] ' : '- ');
          t.value = v.slice(0, a) + ins + v.slice(a);
          t.selectionStart = t.selectionEnd = a + ins.length;
        }
        return;
      }
    }
  }
  if (ev.key === 'Escape' && $('#ov').classList.contains('on')) {
    if ($('#ov').classList.contains('full') && !ppCur && !document.querySelector('.skov')) {
      ev.preventDefault();
      $('#box').requestSubmit();
    } else close();
  }
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('.entry[data-a],.rtr[data-a]')) {
    ev.preventDefault();
    ev.target.click();
  }
});
$('#ov').addEventListener('click', ev => {
  if (ev.target.id === 'ov') close();
});
document.addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target,
    o = Object.fromEntries(new FormData(f));
  // il campo da cui si è premuto Invio non deve restare attivo: finché lo è, render() non aggiorna la vista (pend)
  if (f.id !== 'box' && f.contains(document.activeElement)) document.activeElement.blur();
  if (f.id === 'box') {
    if (!onSub) {
      close();
      return;
    }
    const err = await onSub(o);
    if (typeof err === 'string' && err !== 'keep') {
      status(err);
      let m = f.querySelector('.err');
      if (!m) {
        m = document.createElement('p');
        m.className = 'err small';
        const rw = [...f.querySelectorAll(':scope > .row')].pop();
        if (rw) rw.before(m);
        else f.prepend(m);
      }
      m.textContent = err;
      m.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (err !== 'keep') close();
    return;
  }
  if (f.dataset.f === 'plrule') {
    const re = (o.re || '').trim();
    try {
      new RegExp(re, 'u');
    } catch (e) {
      status('Lo schema non è un’espressione regolare valida: ' + e.message);
      return;
    }
    if (o.act === 'link' && !/^https?:\/\//i.test((o.url || '').trim())) {
      status('Per «Apri un link» serve un indirizzo che inizia con https://');
      return;
    }
    put({
      ...sett(),
      plumb: [
        ...(sett().plumb || []),
        { name: (o.n || '').trim(), re, act: o.act === 'link' ? 'link' : 'cerca', url: o.act === 'link' ? (o.url || '').trim() : '' }
      ]
    });
    status('Regola aggiunta.');
    render();
    return;
  }
  if (f.dataset.f === 'teamkey') {
    goFull((o.k || '').trim());
    return;
  }
  if (f.dataset.f === 'start') {
    tkDraft = { t: '', p: '' };
    const ti = f.querySelector('.tkin');
    if (ti) {
      ti.value = '';
      ti.blur();
    }
    startTimer({ project: o.p, title: (o.t || '').trim() });
  }
  if (f.dataset.f === 'close') {
    const k = day,
      c = closeOf(k),
      txt = (o.c || '').trim(),
      now = Date.now();
    if (c) put({ ...c, note: txt });
    else if (txt) {
      const t = k === dkey(now) ? now : at(fromKey(k), '20:00');
      put({
        id: newId(t),
        kind: 'entry',
        at: t,
        sessions: [],
        title: 'Chiusura della giornata',
        project: '',
        tags: [],
        note: txt,
        tipo: 'chiusura'
      });
    }
  }
  if (f.dataset.f === 'padd') {
    const n = o.n.trim();
    if (list('project').some(p => low(p.name) === low(n) && (p.vault || '') === (o.v || ''))) {
      status('Esiste già un progetto con questo nome.');
      return;
    }
    put({
      id: uid('p'),
      kind: 'project',
      name: n,
      code: (o.c || '').trim(),
      ambito: (o.s || '').trim() || 'lavoro',
      color: PAL[list('project').length % PAL.length],
      ...(o.v ? { vault: o.v } : {})
    });
  }
});
let rqT = 0;
document.addEventListener('input', ev => {
  if (ev.target.id === 'rq') {
    clearTimeout(rqT);
    const v = ev.target.value;
    rqT = setTimeout(() => {
      rfil.q = v.trim();
      ropen.clear();
      const el = $('#rq'),
        pos = el && el.selectionStart;
      $('#view').innerHTML = V[view]();
      const n = $('#rq');
      if (n) {
        n.focus();
        try {
          n.setSelectionRange(pos, pos);
        } catch (e) {}
      }
    }, 250);
    return;
  }
  if (ev.target.id === 'rfq') {
    const q = low(ev.target.value);
    document.querySelectorAll('.rfi').forEach(l => (l.hidden = !!q && !l.dataset.l.includes(q)));
    return;
  }
  if (ev.target.id === 'haptic') {
    hapticOn = ev.target.checked;
    try {
      localStorage.setItem('aika-haptic', hapticOn ? '1' : '0');
    } catch (e) {}
    if (hapticOn) buzz(30);
    return;
  }
  if (ev.target.id === 'prym') {
    prRead();
    prs.off = null;
    prismaOpen();
    return;
  }
  if (['ufrom', 'uto', 'uper', 'ucli', 'uround'].includes(ev.target.id) && uts) {
    utRead();
    if (ev.target.id !== 'uround') uts.ed = {};
    utOpen();
    return;
  }
  if (ev.target.id === 'utfile' && ev.target.files[0]) {
    utLoad(ev.target.files[0]);
    return;
  }
  if (/^ur\d+on$/.test(ev.target.name || '')) {
    const tr = ev.target.closest('tr');
    if (tr) tr.classList.toggle('off', !ev.target.checked);
  }
  if (/^(inc_\d+|fon)$/.test(ev.target.name || '') && ev.target.closest('.prrow'))
    ev.target.closest('.prrow').classList.toggle('off', !ev.target.checked);
  if (ev.target.id === 'tinta') {
    setTinta(ev.target.value, false);
    document.querySelectorAll('.skins button').forEach(x => x.classList.toggle('on', x.dataset.v === skin));
  }
  if (ev.target.classList.contains('tkin')) {
    tkDraft.t = ev.target.value;
    const p = recent().get(ev.target.value);
    if (p !== undefined && (!p || docs[p])) {
      tkDraft.p = p;
      ppSet(ev.target.form.querySelector('.pp'), p);
    }
  }
  if (ev.target.id === 'dq') {
    df.q = ev.target.value;
    dlimit = 60;
    dFill();
  }
});
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.id === 'dpick' && t.value) {
    day = t.value;
    render();
  }
  if (t.id === 'tinta') {
    setTinta(t.value, true);
    render();
  }
  if (t.id === 'ppick' && t.value) {
    day = t.value;
    render();
  }
  if (t.id === 'paddp' && t.value) {
    const p = t.value;
    t.value = '';
    const ds = pRange(),
      td = dkey(Date.now());
    editPlan(ds.some(x => dkey(x) === td) ? td : dkey(ds[0]), { project: p });
  }
  if (t.id === 'rstart' || t.id === 'rday') rDraft = { h: $('#rstart').value, d: $('#rday').value };
  if (t.id === 'tkcby') {
    tk.color = t.value;
    saveTk();
    render();
  }
  if (t.id === 'sumon' || t.dataset.sumhide != null) {
    const st = sett(),
      sm = { on: false, hide: [], ...(st.summary || {}) };
    if (t.id === 'sumon') sm.on = t.checked;
    else {
      const a = t.dataset.sumhide;
      sm.hide = t.checked ? [...new Set([...sm.hide, a])] : sm.hide.filter(x => low(x) !== low(a));
    }
    put({ ...st, summary: sm });
    sumLast = '';
    scheduleSummary(true);
  }
  if (t.id === 'tkmode') {
    tk.mode = t.value;
    saveTk();
    render();
  }
  if (t.id === 'dfp' && t.value) setDf({ projects: [...df.projects, t.value] });
  if (t.id === 'dft' && t.value) setDf({ themes: [...df.themes, t.value] });
  if (t.id === 'dfa') setDf({ ambito: t.value });
  if (t.id === 'dfd') setDf({ per: t.value });
  if (t.id === 'dff') setDf({ from: t.value });
  if (t.id === 'dfu') setDf({ to: t.value });
  if (t.id === 'dfs') setDf({ solo: t.value });
  if (t.id === 'dfc' && t.value) {
    const k = t.value;
    t.value = '';
    chooseFieldValue(k);
  }
  if (t.id === 'tson') {
    const box = $('#sesbox'),
      l = $('#seslist');
    if (t.checked) {
      box.hidden = false;
      if (!l.querySelector('.ses')) {
        const f = $('#box'),
          a = new Date(f.querySelector('[name=d]').value + 'T' + f.querySelector('[name=h]').value).getTime() || Date.now(),
          n = Date.now();
        l.insertAdjacentHTML('beforeend', sesRow(0, a, Math.max(a + 60000, Math.min(a + H, n > a ? n : a + H))));
      }
    } else if (
      !l.querySelector('.ses') ||
      window.confirm('Togliere il tempo registrato da questa entry? Resta come appunto senza orario.')
    ) {
      l.innerHTML = '';
      box.hidden = true;
    } else t.checked = true;
  }
  if (t.id === 'rper') {
    if (t.value === 'custom') {
      const [a, b2] = range();
      rp.from = dkey(a);
      rp.to = dkey(b2 - 1);
    }
    rp.per = t.value;
    render();
  }
  if (t.id === 'rslice' || t.id === 'rby' || t.id === 'rsub') {
    rpx[{ rslice: 'slice', rby: 'by', rsub: 'sub' }[t.id]] = t.value;
    ropen.clear();
    saveRpx();
    render();
  }
  if (t.id === 'rproj') {
    rp.proj = t.value;
    render();
  }
  if (t.id === 'rfrom') {
    rp.from = t.value;
    if (t.value) day = t.value;
    render();
  }
  if (t.id === 'rto') {
    rp.to = t.value;
    render();
  }
});

/* ---------- schizzi nelle note ---------- */
function skThumbs(note) {
  const names = [...String(note || '').matchAll(/!\[\[([^\]\n]+?\.(?:svg|webp|png|jpe?g|gif|pdf))\]\]/gi)].map(m => m[1]);
  return names
    .map(n =>
      /\.svg$/i.test(n)
        ? `<img class="sk" data-a="sk-edit" data-file="${esc(n)}" alt="Schizzo" title="Tocca per modificare">`
        : /\.pdf$/i.test(n)
          ? `<a class="attpdf" data-a="att" data-file="${esc(n)}">${svgi('<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5v4h4M9.5 13h5M9.5 16h5"/>')}<span>${esc(n)}</span></a>`
          : `<img class="sk att" data-a="att" data-file="${esc(n)}" alt="Foto" title="Tocca per vedere">`
    )
    .join('');
}
function insertEmbed(name) {
  const t = $('#nt');
  if (!t) return;
  const s = '\n![[' + name + ']]\n',
    p = t.selectionStart ?? t.value.length;
  t.value = t.value.slice(0, p) + s + t.value.slice(p);
  const l = $('#sklist');
  if (l) l.innerHTML = skThumbs(t.value);
  if (/\.svg$/i.test(name)) status('Schizzo salvato: ricordati di salvare anche la voce.');
}
function hydrate() {
  if (!vault) return;
  document.querySelectorAll('img.sk:not([data-l])').forEach(async img => {
    img.dataset.l = '1';
    const sv = [vault, ...teams.map(t => t.v)].find(v => v && v.assetPath(img.dataset.file)) || vault,
      u = await assetUrl(sv, img.dataset.file);
    if (u) img.src = u;
    else {
      img.alt = 'Schizzo non trovato: ' + img.dataset.file;
      img.classList.add('miss');
    }
  });
}
/* scelta dell'ora sul telefono: la finestra nativa di Android taglia i pulsanti, quindi Aika usa la sua (stessa grafica dell'app) */
const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
function timeInputs() {
  if (!coarse) return;
  document.querySelectorAll('input[type=time]:not([data-tp])').forEach(i => {
    i.dataset.tp = '1';
    i.type = 'text';
    i.readOnly = true;
    i.inputMode = 'none';
    i.classList.add('tpin');
    if (!i.placeholder) i.placeholder = '--:--';
  });
}
function timePicker(inp) {
  const [h0, m0] = (inp.value || hm(Date.now())).split(':').map(Number),
    ov = document.createElement('div');
  ov.className = 'tpov';
  const col = (n, cur, step) =>
    [...Array(n)].map((_, v) => `<button type="button" data-v="${v}" class="${v === cur ? 'on' : ''}">${pad(v)}</button>`).join('');
  ov.innerHTML = `<div class="tpbox" role="dialog" aria-label="Scegli l’ora"><div class="tpcols"><div class="tpcol" data-k="h" aria-label="Ore">${col(24, h0)}</div><div class="tpsep">:</div><div class="tpcol" data-k="m" aria-label="Minuti">${col(60, m0)}</div></div>
   <div class="tpact"><button type="button" class="ghost" data-t="now">Adesso</button><span class="edsp"></span><button type="button" class="ghost" data-t="x">Annulla</button><button type="button" data-t="ok">OK</button></div></div>`;
  document.body.appendChild(ov);
  let h = h0,
    m = m0;
  ov.querySelectorAll('.tpcol').forEach(c => {
    const on = c.querySelector('.on');
    if (on) c.scrollTop = on.offsetTop - c.clientHeight / 2 + on.offsetHeight / 2;
  });
  const done = v => {
    if (v != null) {
      inp.value = v;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }
    ov.remove();
    inp.focus({ preventScroll: true });
  };
  ov.addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (ev.target === ov) return done(null);
    if (!b) return;
    if (b.dataset.v != null) {
      const c = b.closest('.tpcol');
      c.querySelectorAll('.on').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      if (c.dataset.k === 'h') h = +b.dataset.v;
      else m = +b.dataset.v;
      return;
    }
    if (b.dataset.t === 'now') return done(hm(Date.now()));
    if (b.dataset.t === 'x') return done(null);
    done(pad(h) + ':' + pad(m));
  });
}
document.addEventListener(
  'click',
  ev => {
    const i = ev.target.closest && ev.target.closest('input.tpin');
    if (i && !i.disabled) {
      ev.preventDefault();
      timePicker(i);
    }
  },
  true
);
new MutationObserver(() => {
  hydrate();
  timeInputs();
}).observe(document.body, { childList: true, subtree: true });

/* ---------- vault: apertura, esportazione, importazione ---------- */
let saved = null;
function vWelcome() {
  const fsa = 'showDirectoryPicker' in window;
  return `<section class="welcome"><h1>Aika</h1><p style="font-size:19px;max-width:40ch;margin-top:-6px">Tempo, lavori e appunti come semplici file di testo, tuoi per sempre.</p>
  <div class="wbox"><button type="button" data-a="dbxConnect">Collega Dropbox</button>${saved ? `<button type="button" data-a="welcomeReopen">Riapri la cartella «${esc(saved.name)}»</button>` : ''}
   ${fsa ? `<button type="button" class="ghost" data-a="welcomePick">Scegli una cartella</button>` : ''}
   <button type="button" class="ghost" data-a="welcomeBrowser">Usa l’archivio del browser</button></div>
  <p class="small" style="max-width:62ch"><b>Collega Dropbox</b>: il vault sta in ${DROPBOX_FOLDER} e Aika ne tiene una copia in questo dispositivo, così funziona anche senza rete e si sincronizza appena torna la connessione. Funziona in qualsiasi browser, anche su Android.</p>
  <p class="small mute" style="max-width:62ch">${fsa ? 'In alternativa, su computer: una cartella qualsiasi del disco, per esempio quella di Dropbox (' + DROPBOX_FOLDER + ') o di OneDrive. Aika ci scrive un file .md per ogni entry, più aika.md con progetti e regole.' : 'Questo browser non permette di scegliere una cartella: i file restano nell’archivio interno, da cui puoi esportarli in .zip quando vuoi.'}</p></section>`;
}
async function openRoot(root, m) {
  if (vault) await vault.flush();
  vault = new Vault(root, docs);
  vault.quickScan = m !== 'folder'; // nella copia locale scrive solo Aika: si rileggono solo i file toccati
  vault.onChange = () => {
    VER++;
    render();
  };
  vault.onNoteReplaced = (id, n) => nbKeep(id, n);
  vault.onError = e => status('Errore di scrittura dei file: ' + ((e && e.message) || e));
  vault.onProgress = (n, t) => status(`Salvo i file: ${n} di ${t}…`);
  vault.onSaved = paths => {
    const now = Date.now();
    for (const p of paths || []) {
      const m = String(p).match(/([^/]+)\.md$/);
      if (m) edSaved[m[1]] = now;
    }
    setTimeout(edSavedPaint, 0);
    scheduleSummary();
    const s = $('#status');
    if (s && /^Salvo/.test(s.textContent)) status('');
    if (sync) {
      sync.mark(paths);
      scheduleSync();
    }
  };
  status('Leggo i file…');
  try {
    await vault.load();
    VER++;
  } catch (e) {
    status('Non riesco a leggere la cartella: ' + e.message);
    ready = false;
    render();
    return;
  }
  mode = m;
  try {
    localStorage.setItem('aika-mode', m);
  } catch (e) {}
  ready = true;
  document.body.classList.add('ready');
  ctxBadge();
  warnBadge();
  whoBadge();
  setTimeout(runCommands, 1500);
  setTimeout(nbCheck, 2500);
  if (vault.converted)
    status(
      `Ho convertito ${vault.converted} file del formato precedente in entry; gli originali sono nella cartella “Archivio formato precedente”.`
    );
  else status('');
  route();
}
async function pickFolder(move) {
  let h;
  try {
    h = await window.showDirectoryPicker({ id: 'aika-vault', mode: 'readwrite' });
  } catch (e) {
    return;
  }
  if (move && vault) {
    status('Copio i file nella cartella…');
    const files = await vault.allFiles();
    await new Vault(h, {}).importFiles(files);
  }
  saved = h;
  try {
    await idbSet('aika-dir', h);
  } catch (e) {}
  await openRoot(h, 'folder');
  if (move) status('Vault spostato nella cartella «' + h.name + '».');
}
async function reopenFolder() {
  if (!saved) return;
  try {
    if ((await saved.requestPermission({ mode: 'readwrite' })) === 'granted') await openRoot(saved, 'folder');
  } catch (e) {
    status('Permesso non concesso.');
  }
}
async function openBrowserStore() {
  const r = await navigator.storage.getDirectory(),
    d = await r.getDirectoryHandle('Aika', { create: true });
  try {
    navigator.storage.persist && navigator.storage.persist();
  } catch (e) {}
  await openRoot(d, 'browser');
}
async function exportZip() {
  status('Preparo lo zip…');
  const files = await vault.allFiles(),
    o = {};
  for (const f of files) o['Aika/' + f.path] = f.data;
  const blob = new Blob([zipSync(o, { level: 6 })], { type: 'application/zip' }),
    a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Aika ${dkey(Date.now())}.zip`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 3000);
  status(`Esportati ${files.length} file (${Math.max(1, Math.round(blob.size / 1024))} KB).`);
}
function importDialog() {
  modal(
    `<h2>Importa vault</h2><p class="small mute">I file con lo stesso nome vengono sovrascritti, gli altri restano. Le cartelle nascoste (come .obsidian) si ignorano.</p>
  <label>Da un file .zip<input type="file" id="impzip" accept=".zip,application/zip"></label><label>Da una cartella<input type="file" id="impdir" webkitdirectory multiple></label>
  <div class="row"><button type="button" class="ghost" data-a="close">Chiudi</button></div>`,
    null
  );
}
const stripTop = l => {
  const f = l.map(x => x.path.split('/')[0]);
  return l.every(x => x.path.includes('/')) && f.every(x => x === f[0]) ? l.map(x => ({ ...x, path: x.path.slice(f[0].length + 1) })) : l;
};
async function doImport(list) {
  close();
  status('Importo ' + list.length + ' file…');
  await vault.importFiles(stripTop(list));
  VER++;
  render();
  status(list.length + ' file importati.');
}
document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.id === 'tglf' && t.files.length) {
    togglFiles([...t.files]);
    return;
  }
  if (t.id === 'impzip' && t.files[0]) {
    const z = unzipSync(new Uint8Array(await t.files[0].arrayBuffer()));
    doImport(
      Object.entries(z)
        .filter(([p]) => !p.endsWith('/'))
        .map(([path, data]) => ({ path, data }))
    );
  }
  if (t.id === 'impdir' && t.files.length) {
    const l = [];
    for (const f of t.files) l.push({ path: f.webkitRelativePath || f.name, data: new Uint8Array(await f.arrayBuffer()) });
    doImport(l);
  }
});

/* ---------- Dropbox ---------- */
const APP_KEY = import.meta.env.VITE_DROPBOX_APP_KEY || DROPBOX_APP_KEY;
const redirectUri = () => location.origin + '/';
let auth = null,
  sync = null,
  syncTimer = null;
const appKey = () => {
  try {
    return localStorage.getItem('aika-dropbox-key') || APP_KEY;
  } catch (e) {
    return APP_KEY;
  }
};
const dbxAuth = () => auth || (auth = new DropboxAuth(appKey()));
function connectDropbox() {
  if (!appKey())
    return modal(
      `<h2>Collega Dropbox</h2><p class="small mute">Serve la App key dell’app Aika creata nel pannello sviluppatori di Dropbox (non è una password).</p><label>App key<input name="k" required autocomplete="off"></label><div class="row"><button>Continua</button><button type="button" class="ghost" data-a="close">Annulla</button></div>`,
      f => {
        try {
          localStorage.setItem('aika-dropbox-key', f.k.trim());
        } catch (e) {}
        auth = null;
        setTimeout(connectDropbox, 0);
      }
    );
  dbxAuth().begin(redirectUri());
}
async function openDropbox() {
  const r = await navigator.storage.getDirectory(),
    root = await r.getDirectoryHandle('Aika-Dropbox', { create: true });
  try {
    navigator.storage.persist && navigator.storage.persist();
  } catch (e) {}
  let base = '';
  if (dbxFull()) {
    try {
      const a0 = dropboxApi(dbxAuth());
      base = await findPersonalBase(a0);
      me = await a0.me();
      try {
        localStorage.setItem('aika-me', JSON.stringify(me));
      } catch (e) {}
    } catch (e) {
      try {
        me = JSON.parse(localStorage.getItem('aika-me') || 'null');
      } catch (x) {}
      base = dbxBase() || base;
      if (e.auth) status(e.message);
    }
  }
  sync = new DropboxSync(root, dropboxApi(dbxAuth(), base));
  sync.quickScan = true;
  sync.tag = appKey() + '|' + low(base);
  sync.onStatus = badge;
  sync.onHot = async () => {
    if (aligning) {
      if (vault) await vault.rescan();
      endAlign();
    }
  };
  sync.derived = k => k === SUMMARY;
  sync.equiv = (p, a, b) => {
    if (!/\.md$/i.test(p)) return false;
    const d = new TextDecoder();
    return normMd(d.decode(a)) === normMd(d.decode(b));
  };
  sync.merge = (p, base, mine, theirs) => (/\.md$/i.test(p) ? mergeMd(base, mine, theirs) : null);
  sync.onChunk = () => {
    if (vault) return vault.rescan();
  };
  let empty = true;
  for await (const [n] of root.entries())
    if (!n.startsWith('.')) {
      empty = false;
      break;
    }
  if (empty) {
    // dispositivo nuovo: si apre appena arrivano la configurazione e le entry più recenti; il resto continua sotto
    status('Scarico da Dropbox la configurazione e le entry più recenti…');
    const first = new Promise(ok => {
      sync.onChunk = () => ok();
    });
    const all = sync.sync();
    await Promise.race([first, all]);
    sync.onChunk = () => {
      if (vault) return vault.rescan();
    };
    await openRoot(root, 'dropbox');
    all.then(ch => {
      if (ch && vault) vault.rescan();
    });
    openSavedTeams();
    watchAll();
    return;
  }
  beginAlign();
  await openRoot(root, 'dropbox');
  await openSavedTeams();
  runSync().finally(() => endAlign(sync && sync.status !== 'ok' && sync.status !== 'sync' ? 'errore' : ''));
  watchAll();
}
async function openSavedTeams() {
  if (!dbxFull()) return;
  for (const c of savedTeams()) {
    try {
      await openTeam(c);
    } catch (e) {
      console.warn('team', e);
    }
  }
  whoBadge();
}
/* ---------- ALLINEAMENTO ALL'APERTURA: finché Dropbox non ha detto cosa è cambiato sugli altri dispositivi, Aika non mostra dati forse vecchi come se fossero attuali ---------- */
let aligning = 0,
  alignTO = 0,
  hiddenAt = 0,
  lastSyncOk = 0;
function beginAlign() {
  if (!sync || navigator.onLine === false) return;
  aligning = Date.now();
  document.body.classList.add('aligning');
  alignBar();
  clearTimeout(alignTO);
  alignTO = setTimeout(() => endAlign('tempo'), 15000);
  if (ready) render();
}
function endAlign(why) {
  if (!aligning) return;
  aligning = 0;
  clearTimeout(alignTO);
  document.body.classList.remove('aligning');
  alignBar();
  if (why === 'tempo') status('Dropbox risponde lentamente: quello che vedi potrebbe non essere ancora aggiornato.');
  else if (why === 'errore') status('Non riesco a raggiungere Dropbox: quello che vedi è l’ultima versione su questo dispositivo.');
  if (ready) render();
}
function alignBar() {
  let b = document.getElementById('alignbar');
  if (!aligning) {
    if (b) b.remove();
    return;
  }
  if (!b) {
    b = document.createElement('div');
    b.id = 'alignbar';
    b.setAttribute('role', 'status');
    b.innerHTML =
      '<span class="spin"></span><span><b>Allineo con gli altri dispositivi…</b> un attimo: controllo su Dropbox cosa è cambiato.</span>';
    document.body.appendChild(b);
  }
}
async function runSync(manual, urgent) {
  if (!sync || (reorgBusy && !manual)) return;
  clearTimeout(syncTimer);
  if (vault) await vault.flush();
  const changed = await sync.sync(urgent);
  if (changed && vault) {
    await vault.rescan();
    runCommands();
  }
  for (const t of teams) {
    await t.v.flush();
    try {
      if (await t.sync.sync(urgent)) await t.v.rescan();
    } catch (e) {
      console.warn(e);
    }
  }
  if (sync.status === 'ok') lastSyncOk = Date.now();
  if (manual) status(sync.status === 'ok' ? 'Sincronizzato con Dropbox.' : sync.error || '');
  // l'avviso «Dropbox risponde lentamente…» non serve più quando il giro è finito bene
  if (sync.status === 'ok' && /^Dropbox risponde lentamente|^Non riesco a raggiungere Dropbox/.test($('#status').textContent)) status('');
  if (view === 'impostazioni' && !$('#ov').classList.contains('on')) render();
}
// start, stop e pause partono subito (syncNow); le altre modifiche aspettano un attimo per caricarne più insieme
let syncNow = 0;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync(false, true), Date.now() < syncNow ? 0 : 1200);
}
function timerChanged() {
  if (!sync) return;
  syncNow = Date.now() + 3000;
  if (vault) vault.flush();
  for (const t of teams) t.v.flush();
}
const allSyncs = () => [sync, ...teams.map(t => t.sync)].filter(Boolean);
// modifiche fatte qui e non ancora su Dropbox (anche quelle non ancora scritte su disco)
const unsynced = () =>
  allSyncs().reduce((n, s) => n + s.unsynced, 0) + (vault && vault.unsaved ? 1 : 0) + teams.filter(t => t.v.unsaved).length;
function watchAll() {
  if (document.hidden && coarse) return;
  for (const s of allSyncs()) s.watch(() => runSync(false, true));
}
// l'app si chiude o va in background: si scrive su disco e si carica subito ciò che manca (richieste che sopravvivono alla chiusura)
async function pushOut() {
  if (!sync) return;
  try {
    if (vault) await vault.flush();
    for (const t of teams) await t.v.flush();
    await Promise.all(allSyncs().map(s => s.quickPush()));
    badge();
  } catch (e) {
    console.warn('invio rapido', e);
  }
}
function dbxLine() {
  if (!sync) return '';
  const s = sync,
    smp =
      s.status === 'sync' && s.sample
        ? `<br><span class="small mute" style="overflow-wrap:anywhere">${Object.entries(s.sample)
            .map(
              ([t, l]) =>
                `${{ down: 'da scaricare', up: 'da caricare', conflict: 'da confrontare', delremote: 'da cancellare su Dropbox', dellocal: 'da cancellare qui' }[t] || t}: ${l.map(esc).join(', ')}`
            )
            .join(' · ')}</span>`
        : '';
  return (
    (s.status === 'ok'
      ? `Ultima sincronizzazione: ${hm(s.last)}.`
      : s.status === 'offline'
        ? `Senza rete: ${s.pending || 'le'} modifiche in attesa, partiranno appena torna la connessione.`
        : s.status === 'auth'
          ? 'Accesso scaduto: ricollega Dropbox.'
          : s.status === 'error'
            ? 'Errore: ' + esc(s.error)
            : s.total
              ? `Sincronizzazione in corso: ${s.done} file su ${s.total}${s.counts ? ` (restano ${[s.counts.down && s.counts.down + ' da scaricare', s.counts.up && s.counts.up + ' da caricare', s.counts.conflict && s.counts.conflict + ' da confrontare', s.counts.del && s.counts.del + ' da cancellare'].filter(Boolean).join(', ') || 'pochi'})` : ''}. Puoi continuare a usare Aika; se chiudi l’app riprende da dove era rimasta, ma va avanti solo mentre è aperta.`
              : 'Sincronizzazione in corso…') + smp
  );
}
let syncSince = 0,
  unSince = 0,
  dotT = 0;
function badge() {
  edSavedPaint();
  const all = [sync, ...teams.map(t => t.sync)].filter(Boolean);
  if (!all.length) return;
  const run = all.filter(x => x.status === 'sync'),
    err = all.find(x => x.status === 'error'),
    au = all.find(x => x.status === 'auth'),
    off = all.filter(x => x.status === 'offline');
  const s = au
    ? { status: 'auth', error: au.error }
    : run.length
      ? { status: 'sync', done: run.reduce((a, x) => a + (x.done || 0), 0), total: run.reduce((a, x) => a + (x.total || 0), 0) }
      : err
        ? { status: 'error', error: err.error }
        : off.length
          ? { status: 'offline', pending: off.reduce((a, x) => a + (x.pending || 0), 0) }
          : { status: 'ok', last: Math.min(...all.map(x => x.last || Date.now())) };
  // stato di Dropbox come una lucina: verde tutto salvato, gialla in corso o modifiche da caricare, rossa offline o errore.
  // Un giro breve (meno di 1,5 s) non la fa cambiare: niente lampeggio continuo tra spunta e freccia.
  const un = unsynced(),
    now = Date.now();
  if (s.status === 'sync') {
    if (!syncSince) syncSince = now;
  } else syncSince = 0;
  const busy =
    (s.status === 'sync' && (now - syncSince > 1500 || s.total > 30)) ||
    (s.status === 'ok' && un && now - (unSince || (unSince = now)) > 1500);
  if (!un) unSince = 0;
  if (s.status === 'sync' && !busy) {
    clearTimeout(dotT);
    dotT = setTimeout(badge, 1600);
  }
  if (s.status === 'ok' && un && !busy) {
    clearTimeout(dotT);
    dotT = setTimeout(badge, 1600);
  }
  const lv = s.status === 'error' || s.status === 'auth' || s.status === 'offline' ? 'red' : busy ? 'amber' : 'green';
  const tip =
    s.status === 'auth'
      ? 'Dropbox: ricollega l’account'
      : s.status === 'error'
        ? 'Dropbox: errore di sincronizzazione' + (s.error ? ' (' + s.error + ')' : '') + '. Tocca per riprovare'
        : s.status === 'offline'
          ? `Offline${s.pending || un ? ': ' + (s.pending || un) + ' modifiche in attesa' : ''}`
          : busy
            ? s.status === 'sync'
              ? s.total
                ? `Sincronizzo con Dropbox: ${s.done} di ${s.total}`
                : 'Sincronizzo con Dropbox…'
              : `${un} ${un === 1 ? 'modifica' : 'modifiche'} da caricare su Dropbox`
            : `Tutto su Dropbox · ultimo controllo alle ${hm(s.last || Date.now())}. Tocca per sincronizzare ora`;
  document.querySelectorAll('.syncb').forEach(b => {
    b.hidden = false;
    const lab = b.closest('.sbar')
      ? lv === 'green'
        ? 'Dropbox'
        : lv === 'amber'
          ? s.status === 'sync' && s.total
            ? `${s.done}/${s.total}`
            : 'Salvo…'
          : s.status === 'offline'
            ? 'Offline'
            : 'Errore'
      : '';
    b.innerHTML = `<span class="sdot ${lv}"></span>${lab ? `<span>${esc(lab)}</span>` : ''}`;
    b.className = 'syncb dotb ' + lv;
    b.title = tip;
    b.setAttribute('aria-label', tip);
    b.dataset.a = s.status === 'auth' ? 'dbxConnect' : 'dbxSync';
  });
  syncNote(s, unsynced());
}
/* avviso chiaro in basso: modifiche di questo dispositivo non ancora su Dropbox (non chiudere), salvate, offline, aggiornamento lungo in corso */
let snShown = 0,
  snTimer = 0,
  snHide = 0,
  snWas = false;
function syncNote(s, un) {
  let n = document.getElementById('syncnote');
  if (!n) {
    n = document.createElement('div');
    n.id = 'syncnote';
    n.hidden = true;
    n.setAttribute('role', 'status');
    n.setAttribute('aria-live', 'polite');
    n.dataset.a = 'dbxSync';
    document.body.appendChild(n);
  }
  const show = (cls, html) => {
      clearTimeout(snHide);
      n.className = cls;
      n.innerHTML = html;
      n.hidden = false;
    },
    hide = () => {
      n.hidden = true;
      n.className = '';
    };
  const p = k => (k === 1 ? '1 modifica' : k + ' modifiche');
  if (un && (s.status === 'offline' || !navigator.onLine)) {
    snWas = true;
    return show(
      'warn',
      `<b>Offline</b> · ${p(un)} su questo dispositivo: partiranno quando torna la rete. Non disinstallare né cancellare i dati del browser.`
    );
  }
  if (un && (s.status === 'error' || s.status === 'auth')) {
    snWas = true;
    return show(
      'err',
      `<b>${p(un)} non ${un === 1 ? 'caricata' : 'caricate'}</b> su Dropbox. ${s.status === 'auth' ? 'Ricollega Dropbox.' : 'Tocca qui per riprovare.'}`
    );
  }
  if (un) {
    if (!snShown) snShown = Date.now();
    clearTimeout(snTimer);
    if (Date.now() - snShown > 1200 || snWas) {
      snWas = true;
      return show('busy', `<span class="spin"></span><span><b>Salvo ${p(un)} su Dropbox…</b> Aspetta prima di chiudere Aika.</span>`);
    }
    snTimer = setTimeout(badge, 1300);
    return;
  }
  snShown = 0;
  clearTimeout(snTimer);
  if (snWas) {
    snWas = false;
    show('ok', '✓ Tutto salvato su Dropbox: puoi chiudere.');
    snHide = setTimeout(hide, 2500);
    return;
  }
  if (s.status === 'sync' && s.total > 30) {
    return show(
      'info',
      `<span class="spin"></span><span>Aggiorno da Dropbox: ${s.done} di ${s.total}. Puoi usare Aika; tienila aperta finché non ha finito.</span>`
    );
  }
  if (n.className === 'info') hide();
}
async function disconnectDropbox() {
  if (!window.confirm('Scollegare Dropbox? I file restano su Dropbox; la copia su questo dispositivo viene tolta.')) return;
  await runSync();
  await dbxAuth().revoke();
  try {
    localStorage.removeItem('aika-mode');
    const r = await navigator.storage.getDirectory();
    await r.removeEntry('Aika-Dropbox', { recursive: true });
    for (const t of teams) await r.removeEntry('Aika-team-' + t.id, { recursive: true }).catch(() => {});
    localStorage.removeItem('aika-teams');
  } catch (e) {}
  location.reload();
}
window.addEventListener('online', () => {
  if (sync) runSync();
});
setInterval(() => {
  if (sync && !document.hidden && navigator.onLine !== false) runSync();
}, 30000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) setTimeout(runCommands, 1500);
});
// sul computer la pagina resta viva anche ridotta a icona: l'ascolto di Dropbox continua e al ritorno non serve riallinearsi.
// Sul telefono il browser congela la pagina: al ritorno ci si riallinea se nel frattempo non si è sentito Dropbox
document.addEventListener('visibilitychange', () => {
  if (!sync) return;
  if (document.hidden) {
    hiddenAt = Date.now();
    if (coarse) allSyncs().forEach(s => s.unwatch());
    if (sync.running) sync.saveState();
    pushOut();
  } else {
    if (hiddenAt && Date.now() - hiddenAt > 20000 && Date.now() - Math.max(lastSyncOk, sync.lastHeard || 0) > 150000) beginAlign();
    hiddenAt = 0;
    runSync().finally(() => endAlign(sync && sync.status !== 'ok' && sync.status !== 'sync' ? 'errore' : ''));
    watchAll();
  }
});
window.addEventListener('pagehide', () => {
  if (!sync) return;
  if (sync.running) sync.saveState();
  pushOut();
});
// sul computer: chiudendo la scheda con modifiche non ancora caricate il browser chiede conferma (intanto si prova a caricarle)
window.addEventListener('beforeunload', ev => {
  const t = $('#nt');
  if (t && t.dataset.id) {
    nbKeep(t.dataset.id, t.value, true);
    if (edState && !edState.isNew) edAuto();
    const d = docs[t.dataset.id];
    if (t.value.trim() && (!d || t.value !== (d.note || ''))) {
      ev.preventDefault();
      ev.returnValue = '';
      return;
    }
  }
  if (!sync || !unsynced()) return;
  pushOut();
  ev.preventDefault();
  ev.returnValue = '';
});

/* ---------- avvio ---------- */
document.addEventListener('visibilitychange', () => {
  if (!vault) return;
  if (document.hidden) {
    edAuto();
    const t = $('#nt');
    if (t && t.dataset.id) nbKeep(t.dataset.id, t.value, true);
    vault.flush();
  } else vault.rescan();
});
window.addEventListener('focus', () => {
  if (vault && !$('#ov').classList.contains('on')) vault.rescan();
});
setInterval(() => {
  if (vault && mode === 'folder' && !document.hidden && !$('#ov').classList.contains('on')) vault.rescan();
}, 15000);
window.addEventListener('pagehide', () => {
  if (vault) vault.flush();
});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
(async () => {
  let m = null;
  try {
    m = localStorage.getItem('aika-mode');
  } catch (e) {}
  try {
    saved = (await idbGet('aika-dir')) || null;
  } catch (e) {}
  const qs = new URLSearchParams(location.search);
  if (qs.get('code') || qs.get('error')) {
    history.replaceState(null, '', location.pathname + location.hash);
    if (qs.get('code')) {
      try {
        await dbxAuth().finish(qs.get('code'), redirectUri(), qs.get('state'));
        await openDropbox();
        return;
      } catch (e) {
        status(e.message);
      }
    } else status('Collegamento a Dropbox annullato.');
  }
  try {
    if (m === 'dropbox' && dbxAuth().connected) {
      await openDropbox();
      return;
    }
    if (m === 'folder' && saved && (await saved.queryPermission({ mode: 'readwrite' })) === 'granted') {
      await openRoot(saved, 'folder');
      return;
    }
    if (m === 'browser') {
      await openBrowserStore();
      return;
    }
  } catch (e) {
    console.warn(e);
  }
  status('');
  render();
})();
