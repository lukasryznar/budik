# Budík – poznámky pro Claude

Webová aplikace (PWA) pro starý iPhone 14 Pro, který slouží jako budík na koleji v Bergenu. Uživatel píše česky a UI je česky.

## Vydání nové verze
1. Zvyš `APP_VERSION` v `app.js` a stejné číslo dej do `version.json`. Bez toho telefon nenabídne „Aktualizovat“.
2. Commit a `git push` do `main`. GitHub Pages nasadí změnu zhruba do minuty.

## Testování
- Python z Terminálu nemá přístup ke složce na Ploše (macOS TCC). Soubory zkopíruj do scratchpadu a servíruj odtamtud (`.claude/launch.json`, server „budik“).
- Zkontroluj na velikosti iPhonu, 393×852 na výšku i 852×393 na šířku.

## Omezení iOS Safari
- Zvuk jde odemknout jen gestem uživatele, proto existují úvodní obrazovka „Spustit“ a `unlock()`.
- `navigator.audioSession.type = 'playback'` zajistí, že zvuk hraje i při tichém režimu.
- Budík funguje jen s otevřenou aplikací na obrazovce. Displej drží zapnutý Wake Lock.
- Data jsou v localStorage (klíče `settings`, `lessons`, `sleep`, `state`, `weather`). Neměň jejich tvar bez migrace, jinak uživatel přijde o statistiky.
