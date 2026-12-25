// Aika — azioni: ascoltatori di clic, tasti, moduli e campi dell'interfaccia, con la mappa delle azioni dei pulsanti (data-a).
// Ciò che vive ancora in main.js arriva da initAzioni(deps), letto in cima a ogni ascoltatore con const { … } = _D.
import { low, fromKey, dkey, addDays, monday, H, PAL, at, uid } from '../util.js';
import {
  $,
  docs,
  vault,
  view,
  day,
  wk,
  ctx,
  who,
  bump,
  setv,
  list,
  status,
  sett,
  DF0,
  df,
  dview,
  dlimit,
  dIds,
  edState,
  rpop,
  tkDraft,
  prs,
  uts,
  rdMode,
  rdCur,
  dExp,
  lsSet,
  hapticOn,
  dFull,
  plumbOn,
  exGroup,
  undoPrev
} from './state.js';

let _D = {};
export function initAzioni(deps) {
  _D = deps;
}

/* ---------- eventi ---------- */
document.addEventListener('click', ev => {
  const {
    assetUrl,
    attView,
    buzz,
    canEdit,
    cfDone,
    cfOpen,
    chooseCtx,
    close,
    closeDay,
    cmdCreate,
    coarseNarrow,
    connectDropbox,
    copyText,
    createTeamDialog,
    ctxs,
    dbHist,
    dbRev,
    defs,
    del,
    dFill,
    disconnectDropbox,
    dumpCur,
    dumpOpen,
    dumpRestore,
    dumpView,
    editBudget,
    editCtx,
    editDef,
    editEntry,
    editGroupColor,
    editPhase,
    editPlan,
    editProj,
    editRule,
    editSlot,
    edTimer,
    elinkPanel,
    exAll,
    exFill,
    exIds,
    exPane,
    exportZip,
    exSetId,
    exToggle,
    forgetAsset,
    forgetTeam,
    homeOf,
    hydrate,
    importDialog,
    insertEmbed,
    joinTeam,
    joinTeamDialog,
    mdApply,
    membersDialog,
    modal,
    nbDismiss,
    nbKeep,
    nbList,
    nbListView,
    nbOpen,
    nbRecover,
    newId,
    openBrowserStore,
    openSketch,
    palOpen,
    palRun,
    phasesOf,
    pickFolder,
    ppClose,
    ppCur,
    ppOpen,
    preset,
    prismaOpen,
    prRead,
    pShift,
    put,
    pz,
    range,
    rCommit,
    rDraftTime,
    readEntry,
    renameTag,
    render,
    reopenFolder,
    reorganize,
    reportCsv,
    reportMd,
    rfil,
    rFilterDialog,
    ropen,
    rp,
    rPdfDialog,
    runCommands,
    running,
    runSync,
    savePz,
    saveTk,
    saveView,
    sesRow,
    sesSyncAt,
    setCtx,
    setDf,
    setPSel,
    setRunStart,
    setSkin,
    setTinta,
    shiftDay,
    shiftPer,
    slug,
    startTimer,
    stopRunning,
    teamOf,
    teams,
    tinta,
    tk,
    togglDialog,
    undoT,
    utCopy,
    utDownload,
    utOpen,
    vaultOf,
    views,
    visible,
    whoBadge
  } = _D;
  const b = ev.target.closest('[data-a]');
  if (!b) return;
  const a = b.dataset.a,
    id = b.dataset.id;
  if (b.tagName === 'A' || b.tagName === 'BUTTON') ev.preventDefault();
  const act = {
    stop: () => {
      setv('rpop', false);
      setv('rDraft', null);
      stopRunning();
      buzz([25, 70, 25]);
    },
    rok: () => {
      rCommit();
      setv('rpop', false);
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
      setv('day', dkey(addDays(fromKey(day), -1)));
      render();
    },
    dnext: () => {
      setv('day', dkey(addDays(fromKey(day), 1)));
      render();
    },
    dtoday: () => {
      setv('day', dkey(Date.now()));
      render();
    },
    tkprev: () => {
      setv('day', dkey(addDays(fromKey(day), tk.mode === 'week' ? -7 : -1)));
      render();
    },
    tknext: () => {
      setv('day', dkey(addDays(fromKey(day), tk.mode === 'week' ? 7 : 1)));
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
      setv('day', b.dataset.d);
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
      setv('who', who === 'team' ? 'io' : 'team');
      try {
        localStorage.setItem('aika-chi', who);
      } catch (e) {}
      bump();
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
      setv('prs', null);
      prismaOpen();
    },
    utopen: () => {
      setv('uts', null);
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
      setv('dExp', !dExp);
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
      setv('exGroup', b.dataset.v === 'progetto' ? 'progetto' : 'data');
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
      setv('rpop', !rpop);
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
        setv('rDraft', null);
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
      setv('undoPrev', null);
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
      setv('wk', addDays(wk, -7));
      render();
    },
    wnext: () => {
      setv('wk', addDays(wk, 7));
      render();
    },
    wnow: () => {
      setv('wk', monday(Date.now()));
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
      setv('day', dkey(Date.now()));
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
      setv('day', dkey(Date.now()));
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
      setv('df', { ...DF0(), themes: [b.dataset.k] });
      setv('dview', '');
      setv('dlimit', 60);
      if (view !== 'diario' || location.hash !== '#diario') location.hash = 'diario';
      else {
        render();
        window.scrollTo(0, 0);
      }
    },
    tday: () => {
      close();
      setv('df', { ...DF0(), per: 'custom', from: b.dataset.d, to: b.dataset.d });
      setv('dview', '');
      if (location.hash !== '#diario') location.hash = 'diario';
      else render();
    },
    dfday: () => {
      const k = b.dataset.d;
      setv('day', k);
      if (df.per === 'custom' && df.from === k && df.to === k) setDf({ per: 'tutto', from: '', to: '' });
      else setDf({ per: 'custom', from: k, to: k });
    },
    gday: () => {
      setv('day', b.dataset.d);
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
        setv('dview', '');
        location.hash = 'diario';
      }
      setDf(DF0());
    },
    dfsave: saveView,
    dmore: () => {
      setv('dlimit', dlimit + 60);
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
      setv('dview', '');
      location.hash = 'diario';
      status('Vista eliminata.');
    },
    dfproj: () => {
      setv('df', { ...DF0(), projects: [id] });
      setv('dview', '');
      location.hash = 'diario';
    },
    plp: () => {
      ev.stopPropagation();
      close();
      setv('df', { ...DF0(), projects: [id] });
      setv('dview', '');
      setv('dlimit', 60);
      if (location.hash !== '#diario') location.hash = 'diario';
      else {
        render();
        window.scrollTo(0, 0);
      }
    },
    plq: () => {
      ev.stopPropagation();
      close();
      setv('df', { ...DF0(), q: b.dataset.q });
      setv('dview', '');
      setv('dlimit', 60);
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
      setv('rdMode', b.dataset.v !== 'm');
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
      setv('dFull', !dFull);
      try {
        localStorage.setItem('aika-dfull', dFull ? '1' : '0');
      } catch (e) {}
      setv('dlimit', 60);
      render();
    },
    plumb: () => {
      setv('plumbOn', !plumbOn);
      try {
        localStorage.setItem('aika-plumb', plumbOn ? '1' : '0');
      } catch (e) {}
      bump();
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
      setv('day', dkey(Date.now()));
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
          bump();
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
  const { rCommit, render } = _D;
  if (rpop && !ev.target.closest('.tkpopw')) {
    rCommit();
    setv('rpop', false);
    setTimeout(render, 0);
  }
});
document.addEventListener('focusout', ev => {
  const { rCommit } = _D;
  const t = ev.target;
  if ((t.id === 'rstart' || t.id === 'rday') && ev.relatedTarget && !ev.relatedTarget.closest('.tkpopw')) rCommit();
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'rstart' || t.id === 'rday') setv('rDraft', { h: $('#rstart').value, d: $('#rday').value });
});
document.addEventListener('keydown', ev => {
  const { rCommit, render } = _D;
  const t = ev.target;
  if ((t.id === 'rstart' || t.id === 'rday') && ev.key === 'Enter') {
    ev.preventDefault();
    setv('rDraft', { h: $('#rstart').value, d: $('#rday').value });
    rCommit();
    setv('rpop', false);
    render();
  }
});
document.addEventListener('keydown', ev => {
  const { close, editEntry, mdApply, ppCur, rdList, readEntry, render } = _D;
  if (ev.key === 'Escape' && rpop) {
    setv('rpop', false);
    setv('rDraft', null);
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
  const { close } = _D;
  if (ev.target.id === 'ov') close();
});
document.addEventListener('submit', async ev => {
  const { close, closeOf, goFull, newId, onSub, put, render, startTimer } = _D;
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
    setv('tkDraft', { t: '', p: '' });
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
  const { V, buzz, dFill, ppSet, prRead, prismaOpen, recent, rfil, ropen, setTinta, skin, utLoad, utOpen, utRead } = _D;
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
    setv('hapticOn', ev.target.checked);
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
    setv('dlimit', 60);
    dFill();
  }
});
document.addEventListener('change', ev => {
  const {
    chooseFieldValue,
    editPlan,
    pRange,
    put,
    range,
    render,
    ropen,
    rp,
    rpx,
    saveRpx,
    saveTk,
    scheduleSummary,
    sesRow,
    setDf,
    setTinta,
    tk
  } = _D;
  const t = ev.target;
  if (t.id === 'dpick' && t.value) {
    setv('day', t.value);
    render();
  }
  if (t.id === 'tinta') {
    setTinta(t.value, true);
    render();
  }
  if (t.id === 'ppick' && t.value) {
    setv('day', t.value);
    render();
  }
  if (t.id === 'paddp' && t.value) {
    const p = t.value;
    t.value = '';
    const ds = pRange(),
      td = dkey(Date.now());
    editPlan(ds.some(x => dkey(x) === td) ? td : dkey(ds[0]), { project: p });
  }
  if (t.id === 'rstart' || t.id === 'rday') setv('rDraft', { h: $('#rstart').value, d: $('#rday').value });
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
    setv('sumLast', '');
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
    if (t.value) setv('day', t.value);
    render();
  }
  if (t.id === 'rto') {
    rp.to = t.value;
    render();
  }
});
