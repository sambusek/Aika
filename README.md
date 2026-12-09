# Aika

Time tracker, planner e diario di bordo in un'unica app. Il mattone di base è la **entry**: un appunto nato in un certo giorno e ora, che può avere sessioni di tempo (con pause e riprese), ore pianificate, progetto, tag, ambito e schizzi a pennino. Tempo, diario, agenda, appunti di progetto e percorsi per tema sono modi diversi di leggere le stesse entry.

**I dati sono file di testo.** Aika lavora su una cartella (il vault): un file `AAMMGG-HHMMSS.md` per ogni entry, nella cartella principale o in cartelle per anno e mese (`2026/2026-12`), più `aika.md` con progetti, regole e contesti. Si può aprire con Obsidian, sincronizzarla con OneDrive o Dropbox, versionarla con Git, o smettere di usare Aika senza perdere niente. Il formato è descritto in [FORMATO.md](FORMATO.md).

## Cosa fa

Un menu laterale (a sinistra; su telefono si apre con ☰) porta alle viste:

- **Tracker**: impostato come Toggl Track. In alto il campo «Su cosa stai lavorando?» con progetto e pulsante play. Sotto, il calendario della settimana o del giorno: blocchi colorati per progetto, totali per giorno e per settimana, striscia dei progetti, appunti senza orario come piccoli post-it. Col mouse si trascinano i blocchi (anche su un altro giorno), se ne allunga la fine e se ne disegnano di nuovi; col dito si tiene premuto un attimo. C'è anche la vista a elenco, e la chiusura della giornata.
- **Tempo in corso**: toccando il cronometro si sposta indietro l'inizio, anche mentre il tempo scorre (ora e giorno, o −5/15/30 min/1 h).
- **Scelta del progetto con ricerca**: si scrivono una o più parole del nome, del committente o della commessa; in cima i progetti usati di recente; se non esiste, si crea al volo.
- **Editor della entry a tutto schermo**, pensato per scrivere: titolo grande, progetto e orario in una riga, poi il testo che occupa la pagina. Data, tempo, tag, ambito, pianificazione e campi stanno in un pannello «Dettagli» a lato (sul telefono, chiuso in alto). «Indietro» o Esc salvano; «Annulla le modifiche» chiude senza salvare.
- **Appunti formattati** in Markdown minimo: **grassetto**, *corsivo*, ~~barrato~~ ed elenchi a trattini (pulsanti G, C, S ed elenco; Ctrl+B, Ctrl+I; Invio continua l'elenco).
- **Colore dei blocchi** nel Tracker per progetto, committente, ambito o tag (menu accanto al periodo); la striscia sopra il calendario diventa la legenda con le ore, e toccandola si sceglie il colore (salvato in `aika.md`).
- **Periodo condiviso**: spostandosi su una data in una vista (Tracker, Planner, Track & Plan, Equilibrio, Report, calendario del Diario) anche le altre si aprono lì, ciascuna con la sua scala (giorno, settimana, mese, anno).
- **Riepilogo per Claude**: un CSV con tutte le voci (`aika-riepilogo.csv`), aggiornato da Aika, che Claude legge da Dropbox per report su misura; si possono escludere ambiti.
- **Vault di team** (Dropbox con accesso completo): oltre al vault personale, uno o più vault condivisi con i colleghi; progetti di team, sigla dell'autore su ogni entry, ruoli amministratore / membro / lettore, interruttore «Io / Team» per vedere solo le proprie voci o quelle di tutti, report per persona.
- **Aspetto**: automatico, chiaro, pastello o scuro; per il pastello si sceglie la tinta (otto proposte o un colore qualsiasi). Si imposta in Impostazioni e vale per il singolo dispositivo.
- **Planner**: timeline come Toggl Plan, con una riga per progetto e una barra per ogni pianificazione, anche su più giorni (`fino:`). Ha quattro livelli di zoom (Settimana, Mese, 3 mesi, Anno). Le barre si trascinano per spostarle, si allungano dal bordo destro, e se ne disegnano di nuove trascinando su una riga; la parte più scura di ogni barra è il tempo già registrato.
- **Track & Plan**: la settimana ora per ora, con il pianificato (riquadri tratteggiati) sopra il registrato (barre piene).
- **Diario**: tutte le entry, raggruppate per giorno, con filtri per testo, progetto, tag o tema, ambito, periodo e tipo; a lato il percorso del tema scelto, il calendario e "un mese fa / un anno fa". I filtri si salvano come **viste**, che compaiono nel menu.
- **Equilibrio**: lavoro e resto della vita, fasce protette, budget delle ore stile YNAB, segnali settimanali.
- **Report** come il riepilogo di Toggl: periodo (settimana, mese, anno, intervallo), filtri per committente, progetto, tag, ambito e testo; ore totali, previste e media giornaliera; grafico della durata per giorno (o settimana/mese) con le previste a contorno; ciambella della distribuzione per progetto, committente, ambito, tag o descrizione; tabella di dettaglio a due livelli (per esempio progetto → descrizione); sintesi degli appunti; copia testo, copia o scarica CSV, **esporta in PDF** (titolo, sottotitolo, grafici, dettaglio completo, elenco delle voci e sintesi degli appunti a scelta; impaginato A4 chiaro qualunque sia l'aspetto).
- **Progetti e tag**: progetti, tag (con rinomina), ambiti con regole automatiche, contesti di visualizzazione.
- **Schizzi a pennino** in ogni entry: S Pen o Surface Pen con pressione, salvati come SVG leggeri.

Un **contesto** come "lavoro" nasconde all'istante gli ambiti privati da tutte le viste, utile quando si condivide lo schermo.

## Dove vivono i file

Al primo avvio Aika chiede dove tenere il vault:

- **Collega Dropbox** (consigliato): il vault sta in `Dropbox/Apps/aikatime`. Funziona in qualsiasi browser, anche su Android (Brave compreso). Aika tiene una copia del vault nel dispositivo, quindi in cantiere si lavora anche senza rete: le modifiche partono appena torna la connessione (l'etichetta accanto al nome mostra lo stato, per esempio *Offline · 3 in attesa*). Sul computer la cartella `Dropbox\Apps\Aika` resta una cartella normale, apribile con Obsidian.
- **Una cartella** del computer (Chrome e Edge): Aika lavora direttamente nei file e rilegge da sola quelli modificati fuori.
- **L'archivio del browser**: solo su questo dispositivo, con esportazione e importazione in .zip.

Quando lo stesso file cambia su due dispositivi prima di sincronizzarsi, Aika tiene entrambe le versioni: quella del dispositivo diventa una *copia in conflitto*, segnalata in Progetti → Vault.

### Configurare l'app Dropbox (una volta sola)

1. <https://www.dropbox.com/developers/apps> → *Create app* → *Scoped access* → *App folder* → nome `aikatime`.
2. Scheda *Permissions*: spunta `files.metadata.read`, `files.content.read`, `files.content.write` → *Submit*.
3. Scheda *Settings*: in *OAuth 2 → Redirect URIs* aggiungi `https://aika.mauro-sullam.workers.dev/` (e `http://localhost:5173/` per lo sviluppo). In *Allow public clients (Implicit Grant & PKCE)* lascia *Allow*.
4. Copia la *App key* in `src/config.js` (oppure inseriscila in Aika la prima volta che premi *Collega Dropbox*).

L'accesso usa OAuth con PKCE: nessun server e nessun segreto; il token resta nel browser.

## Sviluppo

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # test del formato dei file e degli schizzi
npm run build    # sito statico in dist/
```

Vite, JavaScript senza framework. Dipendenze: `yaml` (frontmatter), `perfect-freehand` (tratto a pennino), `fflate` (zip), `idb-keyval` (ricorda la cartella scelta).

## Pubblicazione su Cloudflare

1. Cloudflare → Compute → Workers & Pages → Create application → **Connect GitHub** → `sambusek/aika`.
2. Build command: `npm run build`. Deploy command: `npx wrangler deploy` (legge `wrangler.jsonc`, che pubblica la cartella `dist/`).
3. Ogni push su `main` pubblica una nuova versione.

Una volta aperta, si installa come app: Chrome/Edge → menu → *Installa Aika* (su Android: *Aggiungi a schermata Home*). Da installata, Chrome ricorda il permesso sulla cartella.

## Importare da Toggl Track

Impostazioni → *Importa da Toggl (CSV)*: si scelgono uno o più export "Detailed" di Toggl (Reports → Detailed → Export → CSV). Ogni riga diventa una entry con una sessione (campo `fonte: toggl`); il committente diventa il committente del progetto e per ogni committente si può indicare l'ambito. Le righe già importate vengono saltate, quindi si può ripetere l'importazione con export più recenti. Righe con durata nulla o oltre 12 ore ricevono il tag `da-verificare`.

## Importare i dati dalla prima versione

Nella prima versione (la pagina su claude.ai): Lavori → *Copia backup (JSON)*. In Aika: Progetti → *Importa dalla prima versione*, incolla, fatto: ogni elemento diventa un file.
