# Aika — note per lo sviluppo

- App di Mauro: time tracker + planner + diario di bordo; interfaccia in italiano.
- Principio guida: **i file del vault sono la fonte di verità**: cartella piatta, una entry per file `AAMMGG-HHMMSS.md` (frontmatter YAML) + `aika.md` di configurazione + schizzi SVG. Ogni modifica al formato va riportata in `FORMATO.md` e nei test, e deve restare leggibile da Obsidian.
- `src/format.js`: lettura e scrittura di entry e configurazione. `src/legacy.js`: conversione dal formato precedente.
- `src/vault.js`: lettura/scrittura dei file, rilettura delle modifiche esterne, import/export. Nessun DOM qui: è testato in Node con un finto filesystem (`test/fakefs.js`).
- `src/main.js`: interfaccia. `put(o)` / `del(id)` aggiornano `docs` e segnano i file da riscrivere. Le viste leggono le entry tramite `notes()` (una per entry), `segs()` (una per sessione di tempo) e `plans()` (entry con ore pianificate), tutte filtrate dal contesto attivo. Viste: tracker (calendario stile Toggl: `vTracker`, stato `tk` in localStorage, trascinamento con pointer events), planner, trackplan, diario (filtri `df`, viste salvate in `settings.views` → `viste:` in aika.md), equilibrio, report, progetti, impostazioni; menu laterale in `renderNav()` con icone SVG a fil di ferro (`IC`).
- `src/sketch.js`: editor a pennino; i tratti si salvano come contorni semplificati (`simplify` + `toPathD`). Tenere gli schizzi leggeri.
- `src/dropbox.js`: accesso OAuth PKCE e sincronizzazione tra la copia locale (OPFS) e Dropbox/Apps/aikatime basata su `content_hash`; testata con un Dropbox finto (`test/dropbox.test.js`). I conflitti non si risolvono mai in silenzio: si crea una copia.
- `src/toggl.js`: lettura degli export CSV di Toggl; `Vault.importToggl` crea le entry senza doppioni. Con migliaia di entry: `memo()` in main.js (invalidato da `VER`), cache `.aika-cache.json` e indice dei progetti in vault.js.
- Prima di ogni commit: `npm test` e `npm run build`.
- Aspetto per dispositivo (`aika-skin` in localStorage → `data-theme` su `<html>`: light, dark, pastello; la tinta del pastello in `aika-tinta` → variabile `--tint`, da cui derivano gli altri colori). I colori passano solo da variabili CSS (`--bg`, `--ink`, `--tbmix`…): niente colori fissi nelle viste.
