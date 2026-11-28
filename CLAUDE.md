# Aika — note per lo sviluppo

- App di Mauro: time tracker + planner + diario di bordo; interfaccia in italiano.
- Principio guida: **i file del vault sono la fonte di verità** (Markdown con frontmatter YAML + SVG). Ogni modifica al formato va riportata in `FORMATO.md` e nei test, e deve restare leggibile da Obsidian.
- `src/vault.js`: lettura/scrittura dei file, rilettura delle modifiche esterne, import/export. Nessun DOM qui: è testato in Node con un finto filesystem (`test/fakefs.js`).
- `src/main.js`: interfaccia (port della prima versione su claude.ai). `put(o)` / `del(id)` aggiornano `docs` e segnano i file da riscrivere.
- `src/sketch.js`: editor a pennino; i tratti si salvano come contorni semplificati (`simplify` + `toPathD`). Tenere gli schizzi leggeri.
- `src/dropbox.js`: accesso OAuth PKCE e sincronizzazione tra la copia locale (OPFS) e Dropbox/Apps/aikatime basata su `content_hash`; testata con un Dropbox finto (`test/dropbox.test.js`). I conflitti non si risolvono mai in silenzio: si crea una copia.
- Prima di ogni commit: `npm test` e `npm run build`.
