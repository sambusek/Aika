# Il formato del vault di Aika

Il vault è una cartella di file di testo. È la fonte di verità: Aika li legge e li scrive, ma puoi aprirli e modificarli anche con Obsidian, con un editor qualsiasi o con uno script. Le proprietà stanno nel frontmatter YAML, come le proprietà di Obsidian.

```
Aika/
├── Impostazioni.md               budget delle ore, obiettivi, fasce protette
├── Lavori/
│   └── Uffici Corso Venezia.md   un file per lavoro (il nome del file è il nome del lavoro)
├── Voci/
│   └── 2026/11/
│       └── 2026-11-24 0900 Verifica esecutivi.md
├── Diario/
│   └── 2026-11-24.md             chiusura della giornata (compatibile con le note giornaliere)
├── Planner/
│   └── Settimana 2026-11-23.md   pianificazioni della settimana (dal lunedì)
└── Schizzi/
    └── 2026/11/
        ├── Schizzo 2026-11-24 0900 k3f.svg
        └── Schizzo 2026-11-24 0900 k3f sfondo.webp
```

I file "copia in conflitto" creati da Dropbox (o da altri servizi di sincronizzazione) non vengono letti come dati: Aika li elenca in Lavori → Vault, così puoi confrontarli e tenere la versione giusta.

Le cartelle che iniziano con un punto (`.obsidian`, `.git`, `.trash`) e le note che non appartengono a nessuna di queste categorie vengono ignorate: puoi tenere nel vault anche note tue.

## Voce

```markdown
---
tipo: voce
id: e_mx0nriqmdci7f
lavoro: "[[Uffici Corso Venezia]]"
inizio: 2026-11-24T09:00:00
fine: 2026-11-24T11:30:00
durata: 2h30
---
# Verifica esecutivi controsoffitti

Interferenza tra pendinatura del [[controsoffitto]] e canali [[VMC]] al piano 2. #sopralluogo

![[Schizzo 2026-11-24 0900 k3f.svg]]
```

- `inizio` e `fine` sono date e ore locali. Una voce col timer acceso ha `in_corso: true` e nessuna `fine`.
- `durata` è solo per chi legge: Aika la ricalcola.
- `pianificazione` (facoltativa) è l'id della pianificazione da cui è partito il timer.
- La prima riga `# …` è il titolo; il resto è l'appunto. `[[tema]]` e `#tag` creano i Percorsi.
- Il nome del file segue data, ora e titolo: se cambi il titolo in Aika, il file si rinomina.
- Proprietà aggiunte da te (per esempio `tags`) vengono conservate.

## Lavoro

```markdown
---
tipo: lavoro
id: p_mx0nq1a8k2l0c
commessa: 24-118
colore: "#2f6fde"
sfera: lavoro        # oppure: personale
archiviato: true     # solo se archiviato
---
Qui puoi scrivere quello che vuoi sul cantiere: Aika non tocca il testo.
```

## Giornata (Diario)

```markdown
---
tipo: giornata
data: 2026-11-24
chiusa_alle: "19:05"
---
Domani riprendo il nodo [[VMC]] con l'impiantista.
```

## Planner

```markdown
---
tipo: planner
settimana: 2026-11-23
voci:
  - id: pl_mx0n…
    data: 2026-11-24
    lavoro: "[[Uffici Corso Venezia]]"
    ore: 3
    cosa: Esecutivi
---
# Settimana del 23 novembre 2026
…
```

Aika legge solo il frontmatter; il testo sotto è un'agenda leggibile che viene rigenerata.

## Impostazioni

```markdown
---
tipo: impostazioni
budget:
  tetto_lavoro: 35
  ore_sveglie_giorno: 17
obiettivi:
  - lavoro: "[[Casa nuova]]"
    ore: 10
    tipo: minimo      # oppure: tetto
fasce_protette:
  - nome: Sera
    giorni: [lun, mar, mer, gio, ven, dom]
    dalle: 19:30
    alle: 06:00       # prima dell'inizio: la fascia passa la mezzanotte
  - nome: Weekend
    giorni: [sab, dom]
    tutto_il_giorno: true
---
# Impostazioni di Aika

Le tue note sulle regole che hai scelto: Aika non tocca questo testo.
```

## Schizzi

SVG standard, leggibili da qualsiasi programma. Ogni tratto è un `<path>` col contorno già calcolato (lo spessore variabile della pressione è nella forma), semplificato e con coordinate intere o a un decimale.

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1200" width="1600" height="1200" data-aika="1">
<rect width="1600" height="1200" fill="#fff"/>
<image href="Schizzo … sfondo.webp" width="1600" height="1200"/>
<path fill="#111111" d="M182 233l3 -1 4 2 …z"/>
<path fill="#ffd43b" fill-opacity="0.4" d="…z"/>
</svg>
```

- Uno schizzo fitto pesa qualche decina di KB.
- L'immagine di sfondo, se c'è, è un file a parte compresso (WebP, lato lungo 1600 px): l'originale non viene copiato. Obsidian mostra lo schizzo ma non lo sfondo, perché non carica immagini collegate dentro un SVG.
