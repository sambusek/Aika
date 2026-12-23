// Aika — editor delle entry (titolo, progetto e fase, sessioni, tag, campi, appunti con barra di formattazione,
// schizzi e allegati, autosalvataggio) e finestra di pianificazione (editPlan).
// Ciò che vive ancora in main.js arriva da initEditor(deps), letto in cima a ogni funzione con const { … } = _D.
import { esc, low, hm, fday, fromKey, dkey, addDays, fdur, H, at } from '../util.js';
import { $, docs, view, day, setv, proj } from './state.js';

let _D = {};
export function initEditor(deps) {
  _D = deps;
}

const eDayT = e => ((e.sessions || [])[0] || [])[0] ?? e.at;
const faseOn = () => !_D.defs().entry.some(d => low(d.name) === 'fase');
export function faseSel(pid, e) {
  const { phaseFor, phasesOf, sortPhases } = _D;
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
export function editEntry(e, withTime, pre, ph0) {
  const {
    ambChip,
    ambitoInfo,
    canEdit,
    citedHtml,
    ctxHtml,
    defs,
    edSavedPaint,
    edSavedTxt,
    fieldsForm,
    fstr,
    isPh,
    knownAmbiti,
    mdBar,
    modal,
    nbList,
    newId,
    phasesOf,
    projPick,
    put,
    readFields,
    running,
    sesRow,
    skThumbs,
    spanTxt,
    svgi,
    syncFor,
    teamOf,
    themeIndex
  } = _D;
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
  setv('edState', { id: e.id, isNew, orig: e.note || '' });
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
export function editPlan(date, o) {
  const { modal, newId, planDays, projPick, put } = _D;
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
