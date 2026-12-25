// Aika — stato condiviso dell'interfaccia: oggetti in memoria (docs), vault aperto, vista e giorno di riferimento,
// contesto e «chi», versione dei dati (VER) con le cache che ne dipendono.
// Le variabili si leggono importandole (i binding sono vivi: un cambio si vede in tutti i moduli) e si cambiano
// solo con setv(nome, valore) e bump(); le funzioni che vivono in main.js e servono alle viste passano dal registro ui.
import { dkey, monday } from '../util.js';

export const $ = s => document.querySelector(s);

export const docs = {};
export let vault = null,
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
  wk = monday(Date.now());

// contesto attivo (namespace: cosa si vede)
export let ctx = (() => {
  try {
    return localStorage.getItem('aika-contesto') || 'completo';
  } catch (e) {
    return 'completo';
  }
})();

// chi mostrare nelle viste: solo le mie voci (personali e mie nei team) oppure tutto il team
export let who = (() => {
  try {
    return localStorage.getItem('aika-chi') || 'io';
  } catch (e) {
    return 'io';
  }
})();

// filtri del diario, vista salvata aperta e quante entry mostrare
export const DF0 = () => ({ q: '', projects: [], themes: [], ambito: '', per: 'tutto', from: '', to: '', solo: '', fields: [] });
export let df = DF0(),
  dview = '',
  dlimit = 60;
// entry mostrate nel diario (per scorrere in lettura) e entry aperta in Esplora
export let dIds = [],
  exId = (() => {
    try {
      return sessionStorage.getItem('aika-exid') || '';
    } catch (e) {
      return '';
    }
  })();

// fine dell'ultimo trascinamento nel tracker o nel planner (il clic che segue non apre la entry)
export let dragEnd = 0;

// entry aperta nell'editor: { id, isNew, orig } o null
export let edState = null;

// tracker: pannello «Recenti» aperto, orario di inizio in modifica ({ h, d } o null), titolo e progetto scritti prima di avviare
export let rpop = false,
  rDraft = null,
  tkDraft = { t: '', p: '' };

// pannelli Report Prisma (mese, configurazione in modifica, righe escluse) e Foglio ore UT (periodo, file letto, modifiche)
export let prs = null,
  uts = null;

// lettura del diario: modalità Lettura/Modifica (aika-dmode) ed entry aperta in sola lettura
export let rdMode = (() => {
    try {
      return localStorage.getItem('aika-dmode') !== 'm';
    } catch (e) {
      return true;
    }
  })(),
  rdCur = null;

// palette aperta: {kind, items, sel}
export let pal = null;

// localStorage senza errori (navigazione privata, spazio pieno)
export const lsGet = (k, d) => {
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

// Esplora aperto nel diario (aika-dexp)
export let dExp = lsGet('aika-dexp', '') === '1';

// preferenze di questo dispositivo: vibrazione (aika-haptic), «Solo con testo» nel diario (aika-dfull), collegamenti nel testo (aika-plumb), raggruppamento dell'Esplora (aika-exg)
export let hapticOn = (() => {
  try {
    return localStorage.getItem('aika-haptic') !== '0';
  } catch (e) {
    return true;
  }
})();
export let dFull = (() => {
  try {
    return localStorage.getItem('aika-dfull') === '1';
  } catch (e) {
    return false;
  }
})();
export let plumbOn = (() => {
  try {
    return localStorage.getItem('aika-plumb') === '1';
  } catch (e) {
    return false;
  }
})();
export let exGroup = lsGet('aika-exg', 'data');

// ultimo riepilogo per Claude scritto; stato da rimettere con «Annulla» dopo uno spostamento
export let sumLast = '',
  undoPrev = null;

// versione dei dati: ogni modifica a docs fa bump(), le cache (list, memo) si rifanno alla versione nuova
export let VER = 0;
export const bump = () => VER++;
export function setv(k, v) {
  switch (k) {
    case 'vault':
      vault = v;
      break;
    case 'mode':
      mode = v;
      break;
    case 'ready':
      ready = v;
      break;
    case 'view':
      view = v;
      break;
    case 'day':
      day = v;
      break;
    case 'wk':
      wk = v;
      break;
    case 'ctx':
      ctx = v;
      break;
    case 'who':
      who = v;
      break;
    case 'df':
      df = v;
      break;
    case 'dview':
      dview = v;
      break;
    case 'dlimit':
      dlimit = v;
      break;
    case 'dIds':
      dIds = v;
      break;
    case 'exId':
      exId = v;
      break;
    case 'dragEnd':
      dragEnd = v;
      break;
    case 'edState':
      edState = v;
      break;
    case 'rpop':
      rpop = v;
      break;
    case 'rDraft':
      rDraft = v;
      break;
    case 'tkDraft':
      tkDraft = v;
      break;
    case 'prs':
      prs = v;
      break;
    case 'uts':
      uts = v;
      break;
    case 'rdMode':
      rdMode = v;
      break;
    case 'rdCur':
      rdCur = v;
      break;
    case 'pal':
      pal = v;
      break;
    case 'dExp':
      dExp = v;
      break;
    case 'hapticOn':
      hapticOn = v;
      break;
    case 'dFull':
      dFull = v;
      break;
    case 'plumbOn':
      plumbOn = v;
      break;
    case 'exGroup':
      exGroup = v;
      break;
    case 'sumLast':
      sumLast = v;
      break;
    case 'undoPrev':
      undoPrev = v;
      break;
    default:
      throw new Error('setv: stato sconosciuto ' + k);
  }
  return v;
}
// registro delle funzioni di main.js che servono anche ai moduli delle viste (render, put, del…)
export const ui = {};

// elenchi per tipo, ricalcolati solo quando cambiano i dati (VER): prima ogni chiamata scorreva tutte le migliaia di oggetti
const LC = new Map();
let LCV = -1;
export const list = k => {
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
export const status = t => {
  $('#status').textContent = t;
};
export const sett = () => {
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

export const NOP = { id: '', name: 'Senza progetto', color: '#8a8a84' };
export const proj = id => (docs[id] && docs[id].kind === 'project' ? docs[id] : NOP);
export const memo = f => {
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
