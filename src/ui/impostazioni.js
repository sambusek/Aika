// Aika — vista Impostazioni: vault, cartelle, appunti locali, archivio, comandi, collegamenti nel testo, team,
// riepilogo per Claude, aspetto e contesto. Le funzioni e le variabili che vivono ancora in main.js arrivano da
// initImpostazioni(deps) (le variabili che cambiano come getter, lette a ogni disegno).
import { esc, low, hm, fday, fromKey } from '../util.js';
import { vault, mode, ctx, sett, list } from './state.js';
import { DROPBOX_FOLDER } from '../config.js';

let _D = {};
export function initImpostazioni(deps) {
  _D = deps;
}

function nbSection() {
  const { nbAll } = _D;
  const all = nbAll(),
    n = Object.keys(all).length;
  if (!n) return '';
  return `<h2>Appunti su questo dispositivo</h2><p class="small" style="max-width:68ch">Aika tiene qui una copia delle ultime versioni degli appunti di ${n} ${n === 1 ? 'entry' : 'entry'} (anche bozze mai salvate), per recuperarli se qualcosa va storto. Restano solo su questo dispositivo.</p><div class="row"><button type="button" class="ghost" data-a="nblist">Vedi gli appunti tenuti</button></div>`;
}

function cmdSection() {
  const { CMDF } = _D;
  return `<h2>File di comando</h2><p class="small mute" style="max-width:68ch;margin-top:0">Puoi dare ordini ad Aika scrivendo nel file <code>${CMDF}</code> del vault, da Obsidian, da un altro editor o chiedendolo a Claude (tramite Dropbox). Ogni riga <code>- [ ] avvia Salesforce: riunione</code>, <code>- [ ] ferma</code> o <code>- [ ] nota testo</code> viene eseguita alla prima apertura o sincronizzazione e poi spuntata con l'ora. Attenzione: chiunque possa scrivere nella cartella del vault può usare questi comandi.</p>
  <div class="row"><button type="button" class="ghost" data-a="cmdcreate">Crea comandi.md</button><button type="button" class="ghost" data-a="cmdrun">Esegui adesso</button></div>`;
}

function folderSection() {
  if (!vault) return '';
  const n = vault.planMoves().length,
    on = vault.folders;
  return `<h2>Cartelle per anno e mese</h2><p class="small mute" style="max-width:68ch;margin-top:0">${on ? `Il vault è organizzato in cartelle per anno e mese (per esempio <code>2026/2026-12</code>): le entry nuove e i loro allegati vanno lì. ${n ? `Restano ${n} file nella cartella principale da spostare.` : ''}` : `Ora entry, foto e schizzi stanno tutti nella cartella principale (${list('entry').length} entry). Con le cartelle per anno e mese (per esempio <code>2026/2026-12</code>) Dropbox e Obsidian restano ordinati e veloci da sfogliare. Gli spostamenti si fanno direttamente su Dropbox, senza ricaricare i file; gli altri dispositivi si adeguano da soli.`}</p>
  ${!on || n ? `<div class="row"><button type="button" class="ghost" data-a="reorg">${on ? 'Sposta i file rimasti' : 'Organizza in cartelle per anno e mese'}</button></div>` : ''}`;
}

function plumbSection() {
  const rs = sett().plumb || [];
  return `<h2>Collegamenti nel testo</h2><p class="small mute" style="max-width:68ch;margin-top:0">Con «Collegamenti» acceso nel Diario, Aika riconosce già progetti, @persone, date, codici come A-301, link e percorsi Dropbox. Qui aggiungi regole tue: uno <b>schema</b> (espressione regolare) e cosa fare con il testo trovato. Esempi: <code>[A-Z]{2}-\\d{3}</code> per i codici delle tavole; <code>C(\\d{2}-\\d{3})</code> con link <code>https://…/commesse/$1</code>.</p>
  ${rs.map((r, i) => `<div class="drow"><div><b>${esc(r.name || 'Regola ' + (i + 1))}</b><div class="small mute"><code>${esc(r.re)}</code> → ${r.act === 'link' ? 'apre ' + esc(r.url) : 'cerca nel diario'}${r.bad ? ' · <b>schema non valido, regola spenta</b>' : ''}</div></div><span class="edsp"></span><button type="button" class="ghost sm" data-a="pldel" data-i="${i}">Togli</button></div>`).join('')}
  <form data-f="plrule" class="plform"><input name="n" placeholder="Nome (es. Tavole)" aria-label="Nome della regola"><input name="re" required placeholder="Schema, es. [A-Z]-\\d{3}" aria-label="Schema"><select name="act" aria-label="Azione"><option value="cerca">Cerca nel diario</option><option value="link">Apri un link</option></select><input name="url" placeholder="Link con $0 o $1 (solo per «Apri un link»)" aria-label="Link"><button type="submit">Aggiungi regola</button></form>`;
}

function dumpSection() {
  const { sync } = _D;
  if (!sync) return '';
  const ds = sync.dumps();
  return `<h2>Archivio settimanale</h2><p class="small mute" style="max-width:68ch;margin-top:0">Ogni settimana Aika mette su Dropbox una fotografia del vault (cartella nascosta <code>.aika-dump</code>). Puoi vedere com'era il vault in quella settimana, ritrovare entry cancellate o versioni precedenti e ripristinarle.</p>
  ${ds.length ? `<div class="row"><select id="dumpsel" aria-label="Settimana" style="width:auto">${ds.map(d => `<option value="${esc(d.key)}">settimana del ${esc(fday(fromKey(d.date), { day: 'numeric', month: 'long', year: 'numeric' }))}</option>`).join('')}</select><button type="button" class="ghost" data-a="dumpopen">Apri</button></div>` : '<p class="small">La prima fotografia arriva appena questo dispositivo è allineato con Dropbox.</p>'}`;
}

function teamSection() {
  const { sync, dbxFull, teamKey, me, dbxBase, teams, ROLE_L } = _D;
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

export function vImpostazioni() {
  const { SUMMARY, knownAmbiti, SKINS, skin, TINTE, tinta, tinted, hapticOn } = _D;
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

function dbxLine() {
  const { sync } = _D;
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
