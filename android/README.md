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

## Countdown sul blocco schermo (1.0.2)
- Canale `palestra_rest_count_v2` con importanza DEFAULT (muto, senza vibrazione): il v1 era LOW e molti telefoni nascondono le
  notifiche «silenziose» dal blocco schermo. L'importanza di un canale non si cambia dopo la creazione: il vecchio canale viene eliminato.
- Android 16 (QPR1+): la notifica chiede il trattamento «aggiornamento in tempo reale» (`android.requestPromotedOngoing`, permesso
  `POST_PROMOTED_NOTIFICATIONS`): in evidenza sul blocco schermo e chip con il cronometro nella barra di stato.
- Ponte: `notifStatus()` (notifiche attive, canale, blocco schermo, aggiornamenti in tempo reale), `fixNotifications()`, `testCountdown()`.
  La PWA (v3.12.2) mostra un avviso se il telefono nasconde il countdown e in Impostazioni c'è «Prova sul blocco schermo (20 s)».

## Configurazione del token (dalla 1.0.1)
Al primo avvio la PWA (v3.12.1+) mostra una schermata di benvenuto con tre passi: **Apri il foglio** (scheda App) → copia la cella con il
link → **Incolla dagli appunti**. In alternativa c'è il campo «incolla il link a mano». Funzionano anche **Condividi → Palestra** e l'apertura
del link `https://chrisquire80.github.io/palestra/#t=…` (se arriva mentre l'app è già aperta, la PWA ascolta `hashchange`).
- `PalestraNative.readClipboard()` legge gli appunti **solo su tocco esplicito** e restituisce il testo solo se è un link di configurazione
  o un codice; altro contenuto non arriva mai alla pagina (`@nomatch`). Il token non viene mai registrato nei log.
- Android 12+ apre i link `https` non verificati nel browser: per un App Link verificato servirebbe `/.well-known/assetlinks.json` sulla
  radice di `chrisquire80.github.io` (repo utente dedicato). Non è necessario con il flusso sopra.

## Widget, serie dal blocco schermo, recupero veloce, promemoria, Health Connect (1.0.3)

Il ponte è `version()` 3. Senza questi metodi (app più vecchia) la PWA non li chiama.

- **Widget** «Palestra»: scheda di oggi o recupero (giorni dall’ultima sessione, oppure il conto alla rovescia se il timer è acceso), streak settimanale e livello (nome e XP, calcolati dal Log nella PWA). Si aggiorna quando apri l’app. Tieni premuta la Home → Widget → Palestra. Dalla 1.0.10 il cronometro usa `elapsedRealtime`, non l’ora di parete: mostra mm:ss (h:mm:ss solo oltre l’ora) e a fine recupero torna alla scheda di oggi.
- **Serie fatta** dopo «Fatto» in scheda. Invia `saveSession` allo stesso deployment GAS (token, `requestId`). Un secondo tocco, o un tocco mentre la richiesta è in corso, non parte. Se la rete fallisce si riprova con lo stesso `requestId`. `dryRun` c’è nel costruttore del corpo ma il tasto non lo manda. Dalla 1.0.3 alla 1.0.7 il tasto era una RemoteViews nel corpo del conto alla rovescia; dalla 1.0.8 è una notifica a parte (vedi sotto), perché quella vista toglieva il cronometro dal blocco schermo.
- **Recupero veloce**: riquadro impostazioni rapide «Recupero» e scorciatoia sull’icona «Avvia recupero». Usano la durata e il suono scelti in app. Se un recupero è già in corso non lo azzerano.
- **Promemoria**: gli orari di Allenamento e Pesata già presenti in Impostazioni diventano allarmi `AlarmManager` (anche a app chiusa, e dopo un riavvio). Il banner «riposo troppo lungo» resta in app, non ha un orario. Su Samsung/Xiaomi il risparmio batteria può ritardarli: in Impostazioni c’è «Batteria».
- **Health Connect**: passi di oggi, ultimo peso, frequenza cardiaca più recente; la sessione completata è un allenamento di forza (stesso id per data e scheda, così una seconda scrittura non crea un doppione). Se Health Connect non c’è, la scheda dice solo che non è disponibile.

Il token del foglio resta nelle preferenze private dell’app solo finché una serie è armata o in invio, e non viene scritto nei log.

## Storico, stampa e Amazfit (1.0.5)

Il ponte è `version()` 4. La PWA v3.14.0 usa questi metodi solo se ci sono; con l’app 1.0.4 il resto continua e il download del file può non partire nella WebView.

- **Stampa**: `printPage()` apre il dialogo di stampa di Android sulla pagina del riepilogo. `window.print()` nella WebView non fa nulla.
- **File**: `exportFile(nome, mime, base64, "save"|"share")` scrive il CSV o il PDF in Download (Android 10+) oppure apre il menu di condivisione. Il contenuto non viene scritto nei log. Sotto Android 10 il salvataggio passa dal menu di condivisione.
- **Health Connect**: oltre a passi, peso e frequenza più recente, legge gli allenamenti degli ultimi 21 giorni (quelli scritti da Zepp o da altre app) e la frequenza dentro ogni allenamento. Non c’è un collegamento diretto con l’Amazfit: se Zepp non ha scritto i dati, non compaiono. Il permesso nuovo è la lettura degli allenamenti; «Aggiorna i permessi» lo chiede insieme agli altri.

## Sonno e sessione in corso (1.0.6)

Il ponte è `version()` 5. La PWA v3.15.0 usa sonno e notifica di sessione solo se il ponte è almeno 5; con l’app 1.0.5 il resto continua.

- **Sonno**: stessa richiesta permessi di prima (su Android 14+ `Activity.requestPermissions`, sotto l’intent `androidx.health.ACTION_REQUEST_PERMISSIONS`). In più legge sonno, frequenza a riposo e variabilità, se Health Connect li ha. Il confronto è con le notti recenti della stessa persona. Se Zepp non ha scritto il sonno, la scheda lo dice e non inventa numeri.
- **Sessione**: notifica ongoing con esercizio e serie (`Panca piana, serie 3 di 4`). Durante il recupero non c’è: in evidenza resta il conto alla rovescia con −15s, +15s e Ferma. Il tocco apre la scheda. Si chiude al salvataggio, a sessione finita, o dopo 6 ore senza aggiornamenti. «Serie fatta» non è questa notifica.

## Conto alla rovescia sul blocco schermo (1.0.8)

Dalla 1.0.3, con una serie armata, il conto alla rovescia usava `setCustomContentView` (RemoteViews) e `DecoratedCustomViewStyle` per disegnare «Serie fatta» nel corpo senza togliere −15s / +15s / Ferma. Android promuove sul blocco schermo (e nel chip della barra di stato) solo una notifica ongoing senza RemoteViews — né content, né big, né heads-up — e con stile standard, BigTextStyle, CallStyle, ProgressStyle o MetricStyle. Quella coppia fallisce entrambi i controlli, quindi dopo «Fatto» la notifica restava una ongoing normale e su Android 16 finiva nella tendina. Senza serie armata (prova da 20 secondi, recupero veloce) la notifica era ancora quella della 1.0.2 e il blocco schermo c’era. La notifica di sessione della 1.0.6 non è la causa: durante il recupero non viene pubblicata.

Il conto alla rovescia è di nuovo sempre lo stile standard, con il cronometro di sistema (`setUsesChronometer` + `setChronometerCountDown`) e solo −15s, +15s, Ferma, e chiede la promozione anche quando la serie è armata. Un quarto tasto sulla stessa notifica non viene disegnato (massimo tre) e un’azione contestuale non compare proprio quando la notifica è promossa. «Serie fatta» è una notifica a parte, importanza DEFAULT, visibilità pubblica, senza promozione e senza RemoteViews: il chip del cronometro resta al recupero. Il tocco è lo stesso `saveSession` (token, `requestId`, niente doppioni). ±15s aggiorna solo il cronometro, così se chiudi «Serie fatta» non torna da sola. Si chiude a fine recupero, con Ferma, o dopo tre ore se il processo muore.

## Dettaglio e tocco (1.0.9)

La seconda riga del conto alla rovescia resta «Fine alle HH:mm». Se la serie armata ha kg, ripetizioni o RIR, si aggiungono sulla stessa riga (`60 kg × 8 · RIR 2`). Senza quei valori la riga non cambia. Il cronometro di sistema resta in cima.

«Serie fatta» si registra anche toccando la notifica, non solo il tasto che compare espandendola. Il testo lo dice («Tocca per registrare»). A serie già registrata il tocco apre l’app e non scrive. Il tasto «Serie fatta» resta, sullo stesso invio. Nessuna promozione: il chip resta al cronometro.

Niente barra di progresso. `Notification.ProgressStyle` è API 36; il progresso è un intero che l’app deve riscrivere, il sistema non lo fa avanzare. `setProgress` del Builder è lo stesso scatto fisso. Una barra ferma tra un ±15s e l’altro sarebbe sbagliata. Il cronometro scorre da solo.

## Titolo e grafica del conto alla rovescia (1.0.30)

Sul blocco schermo (Pixel, Android 16) il titolo «Recupero · Lat pulldown · serie …» veniva tagliato in coda e la serie non si leggeva. Il titolo ora è l’esercizio e la serie compatta: «Lat pulldown · 3/4». «serie 3 di 4» e «serie 3» diventano «3/4» e «3». Se il nome è lungo si accorcia il nome («Rematore con manub… · 2/5»), non il conteggio: i puntini li mette l’app, non il sistema, così « · N/M» resta dentro i circa 26 caratteri visibili. Senza esercizio il titolo resta «Recupero» (la prova da 20 secondi mostra «Prova»).

«Recupero» sta nell’intestazione (`setSubText`), non nel titolo. La seconda riga non cambia: «Fine alle HH:mm · kg × reps · RIR». I tasti restano −15s, +15s, Ferma. Il cronometro di sistema resta (`setUsesChronometer` + `setChronometerCountDown`). «Serie fatta» resta l’altra notifica.

Grafica, dentro i vincoli della promozione: icona di stato monocromatica (un cronometro, solo bianco) tinta col gesso `#D4F05A` (`setColor`). `setColorized` no: una notifica colorata non passa `hasPromotableCharacteristics`, tranne CallStyle, e il conto sparirebbe dal blocco schermo. Niente icona grande: sulla card promossa l’icona c’è già nell’intestazione e una large icon accorcia proprio il titolo. Niente `ProgressStyle`: compileSdk è già 36, ma la barra non avanza da sola e un aggiornamento al secondo non serve; targetSdk resta 34. Stile standard, niente RemoteViews.

La PWA (v3.36.0) manda già l’etichetta «Lat pulldown · 3/4». Un’etichetta vecchia («Recupero · … · serie 3 di 4») viene comunque compattata qui. La stessa forma, accorciata, sta sulla pillola dell’isola e nel widget, così anche lì il conteggio non cade in coda.

## Sonno su più settimane (1.0.7)

Il ponte resta `version()` 5. In più la lettura del sonno copre circa otto settimane e la risposta include `sleep.nights` (data e minuti). La PWA v3.16.0 le mette accanto a calorie e volume. Senza questa versione l’app ha solo la notte appena letta.

## Build
```
export JAVA_HOME=<JDK 17> ANDROID_HOME=<SDK con platform 34 + build-tools 34.0.0>
export PALESTRA_SIGNING_PROPS=/percorso/fuori/dal/repo/keystore.properties   # storeFile, storePassword, keyAlias, keyPassword
./gradlew assembleRelease        # app/build/outputs/apk/release/app-release.apk
```
Il keystore non è nel repo (`.gitignore`). Senza `PALESTRA_SIGNING_PROPS` l'APK release non è firmato.
