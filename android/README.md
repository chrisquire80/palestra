# Palestra per Android

Wrapper nativo leggero (WebView) della PWA <https://chrisquire80.github.io/palestra/> con un vero **countdown sul blocco schermo**
che non tocca la musica (nessun audio silenzioso, nessuna Media Session).

## Cosa fa
- Carica la PWA in una WebView; i link esterni (Telegram, Fogli Google, YouTube…) si aprono fuori dall'app. Il tasto Indietro torna
  prima alle schermate interne della PWA, poi mette l'app in background.
- Ponte JS `window.PalestraNative` (solo orari di fine, etichetta, suono, colori del tema – nessun token):
  `startRest(endAtMs, totalSec, label, mode, vol)`, `adjustRest(...)`, `stopRest()`, `getRest()`, `playSound(kind, vol)`, `setTheme(bg, dark)`.
- Notifica **ongoing** con cronometro a ritroso (`setUsesChronometer` + `setChronometerCountDown` + `setWhen(endAt)`), visibilità pubblica
  (si vede a schermo bloccato), canale a bassa importanza (nessun suono) e azioni −15s / +15s / Ferma.
- A fine recupero `AlarmManager.setExactAndAllowWhileIdle` (ripiego `setAlarmClock`) → notifica ad alta priorità con vibrazione e suono
  «tapping» (le WAV generate dalla PWA, `res/raw`). Il suono usa `USAGE_NOTIFICATION` e l'audio focus `GAIN_TRANSIENT_MAY_DUCK` solo per
  la durata del suono, poi `abandonAudioFocusRequest`: Spotify torna a volume pieno.
- Lo stato (`SharedPreferences`) sopravvive alla morte del processo; la PWA lo riallinea quando torna in primo piano.

## Configurazione del token (dalla 1.0.1)
Al primo avvio la PWA (v3.12.1+) mostra una schermata di benvenuto con tre passi: **Apri il foglio** (scheda App) → copia la cella con il
link → **Incolla dagli appunti**. In alternativa c'è il campo «incolla il link a mano». Funzionano anche **Condividi → Palestra** e l'apertura
del link `https://chrisquire80.github.io/palestra/#t=…` (se arriva mentre l'app è già aperta, la PWA ascolta `hashchange`).
- `PalestraNative.readClipboard()` legge gli appunti **solo su tocco esplicito** e restituisce il testo solo se è un link di configurazione
  o un codice; altro contenuto non arriva mai alla pagina (`@nomatch`). Il token non viene mai registrato nei log.
- Android 12+ apre i link `https` non verificati nel browser: per un App Link verificato servirebbe `/.well-known/assetlinks.json` sulla
  radice di `chrisquire80.github.io` (repo utente dedicato). Non è necessario con il flusso sopra.

## Build
```
export JAVA_HOME=<JDK 17> ANDROID_HOME=<SDK con platform 34 + build-tools 34.0.0>
export PALESTRA_SIGNING_PROPS=/percorso/fuori/dal/repo/keystore.properties   # storeFile, storePassword, keyAlias, keyPassword
./gradlew assembleRelease        # app/build/outputs/apk/release/app-release.apk
```
Il keystore non è nel repo (`.gitignore`). Senza `PALESTRA_SIGNING_PROPS` l'APK release non è firmato.
