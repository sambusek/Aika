// Aika — palette dei comandi (Ctrl+P), cambio rapido tra le entry (Ctrl+O) e scorciatoie da tastiera dell'Esplora.
// Ciò che vive ancora in main.js arriva da initPalette(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, low, fday, dkey } from '../util.js';
import { $, docs, ready, view, setv, proj, exId, pal, dExp, lsSet } from './state.js';

let _D = {};
export function initPalette(deps) {
  _D = deps;
}

/* ---------- palette dei comandi (Ctrl+P) e cambio rapido tra le entry (Ctrl+O) ---------- */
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
  const { close } = _D;
  close();
  location.hash = '#' + v;
};
function palCommands() {
  const { close, closeDay, dFull, editEntry, NAV, plumbOn, render, running, setSkin, SKINS, slug, sync, views } = _D;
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
      setv('dExp', !dExp);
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
  const { close, coarseNarrow, exSetId, notes, readEntry, render } = _D;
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
export function palOpen(kind) {
  const { modal, svgi } = _D;
  setv('pal', { kind, items: [], sel: 0 });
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
export function palRun(i) {
  const x = pal && pal.items[i];
  if (!x) return;
  setv('pal', null);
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
    const { close, editEntry, exIds, exPane, exSetId, render } = _D;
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
        setv('pal', null);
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
