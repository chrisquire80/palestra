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

Fino alla 1.0.30 niente barra di progresso. `Notification.ProgressStyle` è API 36; il progresso è un intero che l’app deve riscrivere, il sistema non lo fa avanzare. `setProgress` del Builder è lo stesso scatto fisso. Una barra ferma tra un ±15s e l’altro sarebbe sbagliata. Il cronometro scorre da solo. Dalla 1.0.31 la barra c’è e viene riscritta ogni secondo (vedi sotto).

## Titolo e grafica del conto alla rovescia (1.0.30)

Sul blocco schermo (Pixel, Android 16) il titolo «Recupero · Lat pulldown · serie …» veniva tagliato in coda e la serie non si leggeva. Il titolo ora è l’esercizio e la serie compatta: «Lat pulldown · 3/4». «serie 3 di 4» e «serie 3» diventano «3/4» e «3». Se il nome è lungo si accorcia il nome («Rematore con manub… · 2/5»), non il conteggio: i puntini li mette l’app, non il sistema, così « · N/M» resta dentro i circa 26 caratteri visibili. Senza esercizio il titolo resta «Recupero» (la prova da 20 secondi mostra «Prova»).

«Recupero» sta nell’intestazione (`setSubText`), non nel titolo. La seconda riga non cambia: «Fine alle HH:mm · kg × reps · RIR». I tasti restano −15s, +15s, Ferma. Il cronometro di sistema resta (`setUsesChronometer` + `setChronometerCountDown`). «Serie fatta» resta l’altra notifica.

Grafica, dentro i vincoli della promozione: icona di stato monocromatica (un cronometro, solo bianco) tinta col gesso `#D4F05A` (`setColor`). `setColorized` no: una notifica colorata non passa `hasPromotableCharacteristics`, tranne CallStyle, e il conto sparirebbe dal blocco schermo. Niente icona grande: sulla card promossa l’icona c’è già nell’intestazione e una large icon accorcia proprio il titolo. Stile standard, niente RemoteViews. Dalla 1.0.31 il subText non c’è più e la barra c’è: vedi sotto.

La PWA (v3.36.0) manda già l’etichetta «Lat pulldown · 3/4». Un’etichetta vecchia («Recupero · … · serie 3 di 4») viene comunque compattata qui. La stessa forma, accorciata, sta sulla pillola dell’isola e nel widget, così anche lì il conteggio non cade in coda.

## Serie visibile e barra colorata (1.0.31)

Sul blocco schermo (Pixel 11 Pro, Android 16, app 1.0.30) la card promossa metteva sulla stessa riga il titolo, il subText e il cronometro: `French press (a 2… • Recupero • 01:10`. Il titolo veniva tagliato a circa 17 caratteri e « · 3/4», che l’app teneva in coda a una stringa da 26, finiva fuori. Sotto restava `Fine alle 22:10 · 14 kg × 12`.

Dalla 1.0.31 «Recupero» non sta più nell’intestazione (`setSubText` tolto): la riga è titolo e cronometro. Il limite del titolo scende a 18 caratteri, che è quello che entra una volta liberato «Recupero», con un po’ di margine rispetto ai 17 visti in foto. Se il nome non entra, prima cade la parentesi (`French press (a 2 mani)` → `French press`) e solo dopo si accorcia il nome. Il risultato è `French press · 3/4`: il conteggio sta dentro i 18 caratteri, i puntini li mette l’app sul nome. La seconda riga non cambia. I tasti restano −15s, +15s, Ferma. «Serie fatta» resta l’altra notifica. Sull’isola e nel widget, se c’è spazio, la parentesi resta.

Il colore non è `setColorized`: su Android 16, con il flag `uiRichOngoing` (è il percorso del Pixel, perché la 1.0.30 senza colore è promossa), `hasPromotableCharacteristics` chiede insieme la richiesta di promozione, ongoing, un titolo, uno stile fra standard, BigTextStyle, CallStyle, ProgressStyle e MetricStyle, niente sommario di gruppo, niente RemoteViews e `setColorized` falso. Una notifica colorizzata non passa. `ProgressStyle` invece è ammesso.

Su API 36 la notifica usa `ProgressStyle`: il progresso è il tempo già passato sul totale, il segmento è gesso `#D4F05A`, gli ultimi 10 secondi sono `#FF9C94` (lo stesso rosso dell’isola), con un pallino scuro sul punto. Il sistema non fa avanzare la barra, quindi finché il processo è vivo la stessa notifica viene riscritta ogni secondo (`setOnlyAlertOnce`, stesso id, cronometro di sistema invariato: `setUsesChronometer` + `setChronometerCountDown`). ±15s aggiorna subito fine e totale: +15s allunga `totalSec` se il recupero supera la durata originale, −15s fa avanzare la frazione. Sotto API 36 la notifica resta quella standard, senza barra. `compileSdk` è 36. `targetSdk` resta 34: la barra non richiede di alzarlo, e il target 36 accenderebbe il back predittivo (`onBackPressed` non viene più chiamato), l’edge-to-edge obbligatorio e l’orientamento libero sugli schermi con lato corto da 600 dp in su.

Se il processo muore, gli aggiornamenti della barra si fermano. Il cronometro di sistema continua e l’allarme di fine parte lo stesso. Ferma e la fine del recupero spengono il tick prima di togliere la notifica: un aggiornamento già preparato non la rimette. Riaprire l’app, o un ±15s, fa ripartire il tick se il recupero è ancora acceso.

## Sonno su più settimane (1.0.7)

Il ponte resta `version()` 5. In più la lettura del sonno copre circa otto settimane e la risposta include `sleep.nights` (data e minuti). La PWA v3.16.0 le mette accanto a calorie e volume. Senza questa versione l’app ha solo la notte appena letta.

## Bilancio calorie (1.0.32)

Il ponte è `version()` 16. La PWA v3.44.0 legge i campi nuovi solo se ci sono; con l’app precedente il bilancio del giorno usa comunque gli allenamenti registrati e, se c’è, il totale calorie di oggi.

- **Lettura in più**, solo lettura: calorie attive (`ActiveCaloriesBurned`) e metabolismo basale (`BasalMetabolicRate`), insieme alle calorie totali già lette. Nessuna scrittura nuova. Nel manifesto ci sono `READ_ACTIVE_CALORIES_BURNED` e `READ_BASAL_METABOLIC_RATE`.
- La risposta di `healthRead` include `energyDays`: per ogni giorno degli ultimi 21, calorie totali del watch (senza quelle scritte da Palestra), metabolismo basale e intervalli di calorie attive. Così il bilancio non somma due volte la stessa sessione.
- In Impostazioni, «Aggiorna i permessi» chiede anche queste letture. Senza permesso il bilancio resta la stima dagli allenamenti.

## Bilancio sul widget (1.0.33)

La PWA v3.46.0 manda in `setCoach` anche `soFar`: riposo dell’intera giornata, attività già registrata (allenamenti e watch, già al netto dei doppioni), piano, scarto del giorno e, se ogni pasto ha orario e kcal, gli orari. Il widget ricalcola la quota all’ora di Roma a ogni aggiornamento (quando l’app scrive lo snapshot, al refresh di Health Connect, e circa ogni 30 minuti con l’aggiornamento di sistema del widget, senza un allarme in più). Se i pasti non hanno orario, il piano è proporzionale ai minuti trascorsi. Lo sgarro o il pasto saltato conta per intero. Un tocco sul widget apre il bilancio in Peso e dieta.

## Widget che non si taglia (1.0.34)

Alla dimensione di partenza (circa 2 celle, come sul Pixel) il sottotitolo sta su una riga e restano intestazione, titolo, «Bilancio oggi» e il livello. La barra della settimana e la riga streak/XP compaiono solo se il launcher dà più altezza (`onAppWidgetOptionsChanged`), così una riga visibile non finisce a metà. Il bilancio è `Bilancio oggi +15 kcal · 00:46`.

## Recupero che non taglia il livello (1.0.35)

La 1.0.34 misurava il widget fermo. In recupero, sotto il bilancio, c’erano ancora il cronometro a 28sp e, sotto, la riga −15s / +15s / Stop. Sulle 2 celle della home (Pixel, circa 188 dp, lo stesso posto in cui a riposo il livello si leggeva intero) quella coppia spingeva «Livello …» e il contatore `1/3` oltre il bordo arrotondato: restava solo la parte alta delle lettere. La barra, se il launcher la accendeva, finiva ancora più sotto.

Dalla 1.0.35 cronometro e tasti stanno sulla stessa riga. Il cronometro resta a 28sp, i tasti sono gli stessi. A circa 188 dp entrano livello, contatore e barra; streak e XP compaiono solo se il widget è più alto, come a riposo, con 28 dp in più perché la riga di recupero occupa il margine che prima era vuoto. Non si toglie nulla: a riposo il layout non cambia.

## Build
```
export JAVA_HOME=<JDK 17> ANDROID_HOME=<SDK con platform 34 + build-tools 34.0.0>
export PALESTRA_SIGNING_PROPS=/percorso/fuori/dal/repo/keystore.properties   # storeFile, storePassword, keyAlias, keyPassword
./gradlew assembleRelease        # app/build/outputs/apk/release/app-release.apk
```
Il keystore non è nel repo (`.gitignore`). Senza `PALESTRA_SIGNING_PROPS` l'APK release non è firmato.
