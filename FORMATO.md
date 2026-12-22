# Il formato del vault di Aika

Il vault è una **cartella di file di testo** ed è la fonte di verità. Aika li legge e li scrive, ma si possono aprire e modificare anche con Obsidian, con un editor qualsiasi o con uno script.

```
Aika/
├── 261202-083541.md                 una entry
├── 261202-083541 schizzo 1.svg      uno schizzo della entry (accanto, stesso prefisso)
├── 261202-101500.md
├── …
└── aika.md                          configurazione: progetti, regole, contesti, fasce, budget
```

Con **cartelle per anno e mese** (`cartelle: anno-mese` in `aika.md`, da Impostazioni → «Organizza in cartelle per anno e mese») entry e allegati stanno in `AAAA/AAAA-MM`; nella cartella principale restano `aika.md`, `comandi.md` e il riepilogo:

```
Aika/
├── 2026/
│   ├── 2026-11/
│   │   └── 261130-090000.md
│   └── 2026-12/
│       ├── 261202-083541.md
│       ├── 261202-083541 schizzo 1.svg
│       └── 261202-083541 foto 1.jpg
└── aika.md
```

Il nome del file resta l'identità della entry, qualunque sia la cartella: Aika legge le entry sia nella cartella principale sia in `AAAA/AAAA-MM` (un vault può essere anche misto, per esempio durante lo spostamento), e Obsidian trova `![[nome]]` e `[[nome]]` in qualsiasi cartella. Lo spostamento si fa sul server di Dropbox, senza ricaricare i file; gli altri dispositivi spostano i propri file senza riscaricarli.

Il mattone di base è la **entry**: un appunto iniziato in un certo giorno e ora. Tutte le viste (tempo, diario, agenda, appunti di un progetto, percorsi per tema) sono modi diversi di leggere le stesse entry. Le sottocartelle previste sono solo quelle per anno e mese (vedi sopra); un'eventuale divisione per progetto si farà in esportazione.

Le note libere nella cartella (file con altri nomi) e le cartelle che iniziano con un punto (`.obsidian`, `.git`) vengono ignorate. Le "copie in conflitto" create da Dropbox o da altri servizi di sincronizzazione non vengono lette come dati: Aika le elenca in Progetti → Vault.

## Entry: `AAMMGG-HHMMSS.md`

Il nome del file è la data e l'ora di creazione ed è l'identità della entry: non cambia se cambiano titolo, progetto o orari. Due entry create nello stesso secondo diventano `…-2`, `…-3`.

```markdown
---
inizio: 2026-12-02T08:35:41
sessioni:
  - [2026-12-02T08:35:41, 2026-12-02T10:10:03]
  - [2026-12-02T14:00:00, 2026-12-02T15:12:40]
durata: 2h47
titolo: Verifica esecutivi controsoffitti
progetto: Uffici Corso Venezia
tag: [controsoffitto, VMC, sopralluogo]
ambito: lavoro
pianificata: 3h
---
Interferenza tra pendinatura del controsoffitto e canali VMC al piano 2.

![[261202-083541 schizzo 1.svg]]
```

Tutti i campi sono facoltativi.

| campo | significato |
|---|---|
| `inizio` | il momento della entry (data e ora). Se manca vale il nome del file. Per una pianificazione è il giorno previsto. |
| `sessioni` | il tempo registrato: una riga `[inizio, fine]` per ogni sessione. Pausa e ripresa aggiungono una sessione. Una sessione in corso ha solo l'inizio: `[2026-12-02T14:00:00]`. |
| `durata` | totale delle sessioni, solo per chi legge: Aika lo ricalcola. |
| `titolo` | titolo della entry. |
| `progetto` | nome del progetto (vedi `aika.md`). Se il progetto non esiste ancora, viene creato. |
| `tag` | lista di tag. Anche `#tag` e `[[tema]]` scritti nel testo diventano temi dei Percorsi. |
| `ambito` | classificazione (lavoro, privato, attivismo politico…). Se manca la decidono le regole. |
| `pianificata` | ore previste: `3h`, `2h30`, `90m` o un numero. Una entry con `pianificata` compare nell'agenda; avviandola dal Planner, il tempo reale si registra nella stessa entry. |
| `fino` | facoltativo, con `pianificata`: ultimo giorno (compreso) di una pianificazione che dura più giorni, come `2026-12-10`. Le ore previste si dividono in parti uguali tra i giorni feriali dell'intervallo (tra tutti i giorni, se cade solo nel fine settimana). |
| `tipo` | `chiusura` per la chiusura della giornata; `segnaposto` per un blocco di tempo non lavorativo e senza progetto (pranzo, spostamento…): si vede nel tracker per capire i buchi della giornata, ma non conta in totali, report, diario e riepiloghi. |
| `fase` | facoltativo: fase del progetto scelta a mano; senza, la fase si ricava dalla data (vedi `fasi:` dei progetti in `aika.md`) e non si scrive nel file. |
| *altri campi* | campi personalizzati, per esempio `fase: cantiere` o `urgente: true` (vedi `campi:` in `aika.md`). Anche le proprietà aggiunte da altri programmi (per esempio `stato` o `aliases`) vengono lette come campi e conservate. |

Il **testo sotto il frontmatter** è Markdown: Aika mostra `**grassetto**`, `*corsivo*`, `~~barrato~~` ed elenchi con `- `, oltre a `[[temi]]`, `#tag` e `![[schizzi]]`. Tutto il resto resta testo semplice, leggibile così com'è (e in Obsidian).

Una entry **senza `sessioni`** (e senza `pianificata`) è un **appunto senza orario**: resta ancorata al momento in cui è nata (`inizio`), e nelle viste del tempo compare come un cerchiolino a quell'ora invece che come un blocco. Dall'app si trasforma in una entry con tempo accendendo "Tempo registrato".

Per scrivere a mano una entry con una sola sessione basta anche `inizio` + `fine`.

## Configurazione: `aika.md`

```markdown
---
tipo: configurazione
progetti:
  - nome: Uffici Corso Venezia
    commessa: 24-118
    committente: Goldman Sachs
    città: Milano          # campo personalizzato dei progetti
    colore: "#2f6fde"
    fasi:                  # facoltative: una entry del progetto cade nella fase del suo giorno
      - nome: Progettazione
        al: 2026-03-31     # dal/al facoltativi (inclusi); se due fasi si sovrappongono vale quella iniziata dopo
        commessa: C26-0060 - SALESFORCE.COM ITALY   # commessa e attività del WebTS (facoltative): Report Prisma
        attivita: C1T150 PROGETTAZIONE
      - nome: Cantiere
        dal: 2026-04-01
  - nome: Casa nuova
    ambito: privato
  - nome: Ullarc
campi:                     # campi personalizzati
  progetti:
    - nome: città
  entry:
    - nome: fase
      tipo: scelta          # testo, numero, data, scelta, sì/no
      opzioni: [rilievo, progetto, cantiere]
regole:
  - se:
      progetto: Ullarc
    allora:
      ambito: attivismo politico
  - se:
      tag: famiglia
    allora:
      ambito: privato
  - se:
      campo: progetto.committente   # campo della entry (es. fase) o del suo progetto
      valore: Goldman Sachs
    allora:
      ambito: riservato
contesti:
  completo: {}
  lavoro:
    nascondi: [privato, attivismo politico]
  ufficio:              # contesto che include solo ciò che elenchi; liste assenti = tutto
    nascondi: [privato]
    vault: [personale, Ufficio tecnico]   # «personale» e i nomi dei vault di team
    committenti: [Il Prisma]
    progetti: [Salesforce, Organizzazione]
budget:
  tetto_lavoro: 35
  ore_sveglie_giorno: 17
obiettivi:
  - progetto: Casa nuova
    ore: 10
    tipo: minimo        # oppure: tetto
viste:                  # viste salvate del Diario (compaiono nel menu)
  - nome: Corso Venezia · controsoffitto
    filtri:
      progetti: [Uffici Corso Venezia]
      temi: [controsoffitto]
      periodo: mese     # tutto, settimana, mese, anno, custom (con dal/al)
      solo: senza       # senza (appunti senza orario), appunti, tempo, pianificate, chiusure
      campi:
        fase: cantiere
fasce_protette:
  - nome: Sera
    giorni: [lun, mar, mer, gio, ven, dom]
    dalle: 19:30
    alle: 06:00         # prima dell'inizio: la fascia passa la mezzanotte
  - nome: Weekend
    giorni: [sab, dom]
    tutto_il_giorno: true
---
# Configurazione di Aika

Note libere: Aika non tocca questo testo.
```

### Ambito di una entry

In ordine, vince il primo che c'è:

1. il campo `ambito` scritto nella entry;
2. la prima regola che vale (per progetto, per tag o per valore di un campo);
3. l'`ambito` del progetto;
4. `lavoro`.

Le regole si applicano a ogni lettura e non vengono scritte nelle entry, quindi una regola nuova vale anche per il passato. Nel budget delle ore conta come lavoro ciò che ha ambito `lavoro`.

### Contesti

Un contesto nasconde alcuni ambiti da tutte le viste, report compresi, per esempio quando si condivide lo schermo. Il contesto attivo si sceglie dall'app e vale solo su quel dispositivo. Nascondere non protegge i file: restano leggibili nel vault.

## Schizzi

Sono SVG standard, salvati nella radice accanto alla entry con lo stesso prefisso (`261202-083541 schizzo 1.svg`) e richiamati nel testo con `![[…]]`. Ogni tratto è un `<path>` con il contorno già calcolato: lo spessore variabile della pressione è nella forma. Il contorno è semplificato e le coordinate sono intere o a un decimale.

L'eventuale immagine di sfondo è un file a parte compresso (WebP, lato lungo 1600 px). Obsidian mostra lo schizzo ma non lo sfondo.

## Formato precedente

I vault del formato precedente (cartelle `Voci/`, `Lavori/`, `Diario/`, `Planner/` e `Impostazioni.md`) vengono convertiti in automatico all'apertura:

- le voci diventano entry;
- le pianificazioni diventano entry con `pianificata`, unite alla entry del tempo reale se erano state avviate dal Planner;
- le chiusure della giornata diventano entry con `tipo: chiusura`;
- lavori e impostazioni passano in `aika.md`, e la "sfera personale" diventa ambito `privato`.

Gli originali vengono spostati, non cancellati, nella cartella `Archivio formato precedente/`.

## Colori per committente, ambito e tag (`colori:` in aika.md)

Nel Tracker i blocchi si possono colorare per progetto (vale `colore` del progetto), per committente, per ambito o per il primo tag. I colori scelti per committenti, ambiti e tag stanno in `aika.md`; chi non ha un colore ne riceve uno automatico, sempre lo stesso per lo stesso nome.

```yaml
colori:
  committenti:
    Il Prisma: "#7048e8"
  ambiti:
    privato: "#f08c00"
  tag:
    VMC: "#2b8a3e"
```

## Riepilogo per Claude (`riepilogo_claude:` in aika.md e `aika-riepilogo.csv`)

Se attivato, Aika tiene nel vault `aika-riepilogo.csv`: una riga per ogni sessione di tempo (e una per gli appunti senza orario e le pianificazioni) con `entry, data, inizio, fine, ore, previste, fino, progetto, committente, ambito, tag, titolo, tipo, appunti`. È un file ricavato: si rigenera dopo le modifiche, non va modificato a mano, e se due dispositivi lo scrivono insieme vince l'ultimo (nessuna copia in conflitto). Gli ambiti elencati in `escludi` non ci finiscono.

```yaml
riepilogo_claude:
  attivo: true
  escludi: [privato]
```

## Report Prisma (`report_prisma:` in aika.md)

Le fasi di un progetto con una `commessa` diventano da sole righe del Report Prisma (commessa e attività della fase, o il nome della fase se l’attività manca), se nessuna riga scritta a mano le prende già: in una riga si possono indicare anche `Progetto › Fase`, e un progetto indicato da solo prende le ore delle sue fasi che non stanno in altre righe. Nel Foglio ore UT la colonna Fase prende il nome della fase del progetto.

Il pulsante «Report Prisma» nel Report scarica un foglio Excel del mese nello stile del WebTS: una riga per commessa, sotto le sue attività, una colonna per giorno, il totale per riga e per giorno. Ogni riga dice in quale commessa e attività confluiscono le ore di uno o più progetti di Aika (per nome). Le righe con lo stesso testo di `commessa` stanno nello stesso gruppo. Una riga può avere anche solo `progetti`: l'attività diventa il nome dei progetti. Il `completamento` (facoltativo) aggiunge una riga che porta ogni giorno feriale, e ogni giorno con ore, a `ore_giorno`. `arrotonda`: `ora` (predefinito), `mezz` o `no`.

```yaml
report_prisma:
  persona: SULLAM MAURO
  righe:
    - commessa: C26-0060 - SALESFORCE.COM ITALY S.R.L.
      attivita: C1T150 CONSTRUCTION MANAGEMENT
      progetti: [Salesforce]
  completamento:
    commessa: A$$_0002 - Assenze
    attivita: Z99 A completamento TS
    ore_giorno: 12
```

## Foglio ore UT (`report_ut:` in aika.md)

Il pulsante «Foglio ore UT» nel Report propone le righe da aggiungere al foglio ore dell’ufficio tecnico (colonne Persona, Mese, Giorno, Progetto, Ore, Fase, Attività, Specifiche): una riga per giorno, progetto e titolo della entry, solo per i progetti del `committente` indicato. `persona` è anche il nome del foglio nel file Excel. `progetti` abbina un progetto di Aika (`nome`) al progetto, alla fase e all’attività del foglio; Aika lo aggiorna con le scelte fatte. `commesse`, `fasi` e `attivita` sono gli elenchi letti dal foglio COMM del file.

```yaml
report_ut:
  persona: MS
  progetti:
    - nome: Organizzazione
      ut: Interna il Prisma
      fase: Gestione interna
  commesse: [Salesforce, Interna il Prisma, Marsh]
  fasi: [Gara, Preconstruction services, Gestione interna]
  attivita: [Riunione, Analisi documenti, Disegno]
```

## Vault di team

Un vault di team è una normale cartella di vault (stesso formato) condivisa su Dropbox con i colleghi. Aika può tenerne aperti più d'uno insieme al vault personale.

- Il suo `aika.md` ha in più il nome del team e i membri, ognuno riconosciuto dall'email del suo account Dropbox:

```yaml
team: Ufficio tecnico
membri:
  - nome: Mauro Sullam
    sigla: ms
    email: mauro@example.com
    ruolo: amministratore   # amministratore | membro | lettore
```

- Le entry hanno la sigla dell'autore nel nome del file (`261204-093000-ms.md`, così due persone non scrivono mai lo stesso file) e la proprietà `autore: ms`.
- Le entry di un progetto di team stanno nel vault del team; quelle dei progetti personali nel vault personale. Se una entry cambia progetto passando da un vault all'altro, Aika sposta il file (e i suoi schizzi).
- Ruoli: l'amministratore modifica tutto (entry dei colleghi, progetti, membri); il membro registra e modifica solo le proprie entry; il lettore vede soltanto. I ruoli valgono in Aika: per impedire davvero le modifiche a un lettore, gli si condivide la cartella su Dropbox in sola lettura.

## Note sulla sincronizzazione tra dispositivi

Copie in conflitto: in Impostazioni «Confronta» mette fianco a fianco l'originale e la copia (solo le proprietà diverse e le righe del testo cambiate). Per ogni differenza si sceglie l'originale, la copia o, per sessioni, tag e testo, tutte e due; Aika riscrive l'originale (con `durata` ricalcolata) ed elimina la copia.

Aprire il vault non riscrive `aika.md`: se una entry cita un progetto che in `aika.md` non c'è (per esempio perché la configurazione non è ancora arrivata da Dropbox), Aika lo usa in memoria e lo scrive in `aika.md` solo quando modifichi la configurazione. Così due dispositivi non si contendono lo stesso file.

## Pacco per i dispositivi nuovi (`.aika-pacco.zip`)

File ricavato, nascosto (comincia con un punto, quindi Obsidian e Aika non lo trattano come nota): un archivio zip con tutte le entry e `aika.md`, rifatto al massimo una volta alla settimana da un dispositivo allineato. Un dispositivo nuovo lo scarica con una sola richiesta invece di migliaia; ogni file preso dal pacco viene controllato con il `content_hash` di Dropbox e quelli cambiati dopo si scaricano uno per uno. Si può cancellare in qualsiasi momento: Aika lo rifà.

## Archivio settimanale (`.aika-dump/AAAA-MM-GG.zip`)

Una fotografia del vault per settimana, datata al lunedì, fatta da un dispositivo allineato con Dropbox. È uno zip con tutte le entry e `aika.md` com'erano in quel momento. La cartella è nascosta (comincia con un punto): Aika non la sincronizza sui dispositivi e Obsidian non la mostra. In Impostazioni → Archivio settimanale si confronta una fotografia con il vault di oggi (entry cancellate o cambiate) e si ripristina una entry. Le fotografie si possono cancellare a mano da Dropbox senza conseguenze.

## Regole del plumber (`plumber:` in `aika.md`)

Regole aggiunte da te per i «Collegamenti nel testo» del Diario. Ogni regola ha uno `schema` (espressione regolare, sintassi JavaScript) e un'`azione`: `cerca` (mostra tutte le entry che contengono il testo trovato) oppure `link` (apre l'indirizzo in `link`, dove `$0` è il testo trovato e `$1`, `$2`… i gruppi tra parentesi). Una regola con uno schema non valido resta nel file ma non si usa.

```yaml
plumber:
  - nome: Tavole
    schema: '[A-Z]{2}-\d{3}'
    azione: cerca
  - nome: Commesse
    schema: 'C(\d{2}-\d{3})'
    azione: link
    link: https://gestionale.example/commesse/$1
```

## File di comando (`comandi.md`)

Un file Markdown nella cartella principale del vault con cui si danno ordini ad Aika (da Obsidian, da un altro editor o da Claude via Dropbox). Ogni riga `- [ ] …` viene eseguita alla prima apertura o sincronizzazione e poi spuntata con l'esito e l'ora:

```markdown
- [ ] avvia Salesforce: revisione PCSA     → avvia il tempo (progetto per nome, codice o inizio del nome)
- [ ] ferma                                → ferma il tempo in corso
- [ ] nota chiamare il fabbro              → appunto senza orario
- [ ] nota Casa Galvalade: chiamare il fabbro
```

diventa `- [x] avvia Salesforce: revisione PCSA — avviato su Salesforce (08/12, 12:23)`. Le righe già spuntate e il resto del file non si toccano. Aika non tratta `comandi.md` come una entry.

## Allegati, collegamenti tra entry e cose da fare (negli appunti)

Tutto resta Markdown compatibile con Obsidian:

- **Foto e PDF**: si salvano nella cartella principale del vault con il nome della entry (`261208-133000 foto 1.jpg`, `261208-133000 tavola.pdf`) e si incorporano con `![[nome]]`. Le foto vengono ridotte a 2000 px sul lato lungo (JPEG). La fotografia settimanale (`.aika-dump`) contiene solo testi e schizzi.
- **Collegamenti tra entry**: `[[AAMMGG-HHMMSS|titolo]]` (il nome del file della entry, con un'etichetta facoltativa). In Aika diventa un collegamento; la entry citata mostra «Citata in» con chi la richiama. `[[testo]]` che non è il nome di una entry resta un tema, come prima.
- **Cose da fare**: righe `- [ ] …` (da fare) e `- [x] …` (fatto). In Aika diventano caselle che si spuntano anche dalla lettura; nel Diario il filtro «Con cose da fare» mostra le entry con caselle ancora aperte.
