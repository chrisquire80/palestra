# Palestra — stabilizzazione e roadmap

## 3.47.0 PWA / 1.0.36 Android (proposta)

- Backend invariato: App Script / Google Sheets. Nessun deploy o cutover Cloudflare.
- La UI non riscrive più la coda durante il rendering. Gli invii riconciliano le revisioni e salvano/eliminano singole operazioni in IndexedDB; un journal locale protegge le scritture in attesa.
- Le conferme duplicate rifiutate restano in attesa, senza ripresentarsi automaticamente.
- Bozze indicizzate per data con migrazione dal formato precedente; riconciliazione serie tramite identità e non posizione; conferma esplicita per serie non segnate.
- Timeout RPC, pulizia cache limitata a Palestra, verifica pacchetto/versione/certificato APK prima dell'installazione e redirect GAS consentiti solo ai relativi host.
- Dashboard Oggi, navigazione Progressi, heatmap 28 giorni e volume per gruppo muscolare; Focus con progresso e controlli più grandi. Dati derivati esclusivamente dallo storico disponibile.
- Test di regressione browser per operazione concorrente e riavvio, identificativi serie e bozze indipendenti; test del modello dashboard. Verifiche native dopo CI e su dispositivo prima del rilascio.

## 3.47.1 — coordinamento invii (proposta)

- Web Locks serializza gli invii fra contesti della stessa origine e partizione di archiviazione; ogni invio rilegge IndexedDB prima di elaborare la coda. La fase di idratazione non riscrive l'intero snapshot su disco.
- Test browser con due schede: dopo il completamento del primo invio, il secondo contesto rilegge la coda e non ripete la richiesta.
- Limiti: browser senza Web Locks mantengono il comportamento precedente; il journal localStorage di emergenza resta condiviso e va ulteriormente protetto contro concorrenza/arresti. Non è un lock tra dispositivi o un sostituto dell'idempotenza lato server. WorkManager e gestione conflitti ancora da realizzare.

## 3.48.0 PWA / 1.0.37 Android (proposta)

- Bilancio calorico: calorie attive e totali distinte, deduplicazione intervalli, riposo proporzionato alla copertura, piano alimentare distinto da pasti confermati e consumo fino all’ora corrente. I valori restano stime, non misure esatte; il totale del periodo confronta giorni omogenei.
- Widget: pasti confermati e consumo corrente, senza classificare un saldo parziale come successo o fallimento.
- Progressi: calendario annuale basato sui dati disponibili, mappa muscolare distinta da una misura di recupero fisiologico e confronto mensile esplicitamente parziale.
- Nessuna modifica al backend, al dominio o a Cloudflare. Restano da validare il contratto lato server, il comportamento reale del dispositivo, la migrazione graduale Room/WorkManager/Compose e la gestione delle credenziali.

## 3.48.0 asset hotfix r1 / 1.0.38 Android (proposta)

- Durata ricostruita dalle serie concluse, ripetizioni, recuperi e cardio quando il cronometro non è plausibile; separazione delle stime di forza, circuito e cardio.
- Riconciliazione con Health Connect per tipologia compatibile e orari attendibili. Attività generiche senza dati calorici non ricevono un MET arbitrario. Se il cronometro non è affidabile, evitare di esportare un orario inventato in Health Connect. Durate delle singole fasi non misurate; sovrapposizioni senza orari possono produrre sottostima.
- Test di regressione con sessione sintetica completa e durata errata di un minuto. Nessun dato personale nel repository. Backend invariato. Il file HTML e la sua versione restano invariati; il service worker usa una revisione distinta della cache.

## Passi successivi, senza cambio di backend

1. Eseguire CI, verificare notifiche, widget, cronometro, migrazione bozze reali e aggiornamento APK sul Pixel. Testare più finestre e condizioni di arresto del processo.
2. Evolvere la coda con lock tra contesti, gestione esplicita dei conflitti, revisioni server e sincronizzazione WorkManager; non cancellare bozze non confermate.
3. Separare i moduli JS rimanenti e ridurre dipendenze globali; accesso e protezione credenziali per origine, scadenza/revoca, CSP verificata. Non cambiare token o dominio automaticamente.
4. Estendere Progressi con mappa anatomica, calendario annuale e report comparativi; verificare editor schede, sostituzioni esercizi, cicli e diario. Conservare il modello dati corrente fino a contratto backend e test compatibili.
5. Introdurre Jetpack Compose gradualmente, iniziando da Focus/allenamento e usando il bridge esistente; Room per le bozze e WorkManager per la sincronizzazione. Verificare su copia dei dati, con possibilità di tornare alla UI WebView. Non è una riscrittura completata da questa versione.
6. Cloudflare: nessun passaggio preventivo. Quando autorizzato, colmare le incompatibilità tra client PWA/nativo e il Worker (sessioni parziali, intake, Telegram, calendario, storico, idempotenza), verificare backup e riconciliazione prima del cutover.

La stima di recupero/calorie è informativa, non un giudizio clinico; distinguere stime, rilevazioni e valori non disponibili.
