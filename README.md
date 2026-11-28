# Aika

Time tracker, planner e diario di bordo in un'unica app. Ogni voce è un momento di lavoro con orari, appunti e schizzi a pennino; con `[[temi]]` e `#tag` gli appunti diventano percorsi che attraversano i lavori.

**I dati sono file di testo.** Aika lavora su una cartella (il vault) di file Markdown e SVG: puoi aprirla con Obsidian, sincronizzarla con OneDrive o Dropbox, versionarla con Git, o smettere di usare Aika senza perdere niente. Il formato è descritto in [FORMATO.md](FORMATO.md).

## Cosa fa

- **Oggi**: timer, voci manuali, appunti, chiusura della giornata.
- **Planner**: ore pianificate per lavoro, giorno per giorno, contro quelle effettive.
- **Memoria**: calendario del tempo vissuto, "un mese fa" e "un anno fa", contesto di ogni momento.
- **Percorsi**: i temi `[[…]]` e `#…` attraverso tutti i lavori, in ordine di tempo.
- **Equilibrio**: lavoro e vita personale, fasce protette, budget delle ore stile YNAB, segnali settimanali.
- **Report**: ore per lavoro, pianificato contro effettivo, sintesi degli appunti (copiabili in testo o CSV).
- **Schizzi a pennino**: S Pen o Surface Pen con pressione, il dito sposta e ingrandisce il foglio; salvati come SVG leggeri, anche sopra una foto.

## Dove vivono i file

Al primo avvio Aika chiede dove tenere il vault:

- **Una cartella** (consigliato): per esempio `Dropbox/Aika`. Funziona con Chrome e Edge su Windows. Aika rilegge da sola i file modificati fuori (Obsidian, sincronizzazione) quando torni sulla finestra e ogni 15 secondi.
- **L'archivio del browser**: se il browser non permette di scegliere una cartella. Si esporta e si importa in .zip, e si può spostare in una cartella in qualsiasi momento (Lavori → Vault).

Su Android, Chrome ha iniziato da poco a permettere la scelta di una cartella. Anche quando c'è, la cartella deve essere tenuta sincronizzata da un'app (per esempio FolderSync o Syncthing), perché le app OneDrive e Dropbox per Android non sincronizzano le cartelle in automatico (per Dropbox: Dropsync). Le copie in conflitto create da Dropbox vengono ignorate e segnalate in Lavori → Vault.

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

## Importare i dati dalla prima versione

Nella prima versione (la pagina su claude.ai): Lavori → *Copia backup (JSON)*. In Aika: Lavori → *Importa dalla prima versione*, incolla, fatto: ogni elemento diventa un file.
