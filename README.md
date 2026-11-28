# ⏰ Budík

Chytrý budík a ranní přehled pro starý iPhone. Telefon stojí na koleji v nabíječce a je pořád zapnutý.

**Co umí**
- hodiny, v noci tlumené do červené
- budík **klasický** (pevný čas a dny) nebo **chytrý** (podle první výuky minus čas na přípravu)
- svítání na displeji před budíkem, zvuk postupně zesiluje, odložení o 9 min
- večer tlačítko **Dobrou noc**: navrhne čas budíku, který jde posunout nebo vypnout
- ráno tlačítko **Dobré ráno**: ukáže, jak dlouho jsi spal, počasí a dnešní výuku
- počasí z modelu MET Norway (přes Open-Meteo): teplota, jestli prší nebo sněží a kdy to přestane, graf na 24 h, vítr, srážky, světlo
- od 16:00 předpověď na večer a noc, od 20:00 i na zítřek (časy jde změnit)
- rozvrh výuky a upozornění X minut předem
- statistika spánku (7 a 30 dní), záznamy jdou opravit
- funguje i offline; data jsou jen v telefonu (localStorage), záloha přes Nastavení

## Instalace na iPhone

1. V Safari otevři adresu aplikace (GitHub Pages).
2. Zvol **Sdílet → Přidat na plochu**.
3. Spusť aplikaci z plochy a klepni na **Spustit**.
4. V iPhonu nastav:
   - **Nastavení → Displej a jas → Uzamčení obrazovky → Nikdy**
   - **Nastavení → Zpřístupnění → Asistovaný přístup → zapnout**. V aplikaci pak třikrát zmáčkni boční tlačítko a zvol Spustit.
   - hlasitost nahoru

## Aktualizace

Když vyjde nová verze, nahoře se objeví **„Aktualizovat“**. Po aktualizaci znovu klepni na **Spustit**, aby se odemkl zvuk.

## Soubory

| soubor | co dělá |
|---|---|
| `index.html` | struktura obrazovek |
| `style.css` | vzhled |
| `app.js` | logika: budík, počasí, rozvrh, statistika, nastavení |
| `day.js` | denní obrazovka: ikony počasí, graf na 24 h, dlaždice, výuka |
| `sw.js` | offline režim |
| `version.json` | číslo verze pro „Aktualizovat“ |
