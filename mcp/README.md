# Palestra MCP · prototipo locale in sola lettura (0.1)

Un server MCP stdio per interrogare una copia **esplicitamente scelta**
dello storico allenamenti personale. Non fa parte dell'APK/PWA, non ascolta
su HTTP, non usa OAuth, password, token Palestra, Apps Script, rete o Cloudflare;
non consente modifiche, import automatico o pubblicazione di dati.
Il processo locale eredita l'accesso ai file dell'utente: non è un servizio
multiutente. L'accesso avviene soltanto attraverso un client MCP fidato
avviato sul computer controllato dal proprietario.

## Avvio

1. In Palestra web 3.53.10, Progressi → Esporta e condividi → Scarica CSV
   (lo **storico**, non il CSV trainer e non il backup foto).
2. Conserva il CSV in una cartella privata, **fuori dal repository**, ad
   esempio Documenti/PalestraPrivata. Non mandarlo a servizi pubblici.
3. Da una copia locale del repository, Python 3.12, crea un ambiente dedicato:

Linux/macOS:

    python3 -m venv mcp/.venv
    mcp/.venv/bin/python -m pip install -r mcp/requirements.txt
    codex mcp add palestra -- /percorso/repo/mcp/.venv/bin/python /percorso/repo/mcp/palestra_mcp.py --history-csv /percorso/privato/palestra-storico.csv

Windows PowerShell:

    py -3.12 -m venv mcp/.venv
    .\mcp\.venv\Scripts\python.exe -m pip install -r mcp/requirements.txt
    codex mcp add palestra -- "C:\Percorso\repository\mcp\.venv\Scripts\python.exe" "C:\Percorso\repository\mcp\palestra_mcp.py" --history-csv "C:\Percorso\privato\palestra-storico.csv"

I percorsi sono esempi da sostituire. Riavvia il client Codex dopo aver
aggiunto il server; `codex mcp list` verifica la configurazione.
Per revocare: `codex mcp remove palestra`, chiudi il client e rimuovi
eventualmente la copia locale selezionata. Per aggiornare i dati, esporta
di nuovo e riavvia il server; non è una sincronizzazione live.

Verifica con fixture sintetiche (nessun CSV personale):

    python -m unittest discover -s mcp/tests -v

## Quattro strumenti

- `list_sessions`: elenca gruppi data/scheda, filtri esatti per scheda e intervallo, paginazione.
- `get_session`: seleziona gruppo esatto data ISO/scheda e legge serie paginabili.
- `exercise_history`: massimo carico *registrato* per data di una variante
  e scheda esatte; richiede intervallo. Non è un confronto a parità di ripetizioni,
  una prescrizione di carico né una misura di forza o recupero.
- `volume_summary`: somma il volume *noto esportato* nel periodo, con contatori
  espliciti di dati mancanti/gruppi ambigui esclusi; non inventa il tonnellaggio.

Esempio (dati sintetici): «Mostrami il massimo carico registrato per Panca piana
nella scheda A tra il 1° e il 31 dicembre 2026; non stimare da gruppi ambigui».
Date YYYY-MM-DD negli argomenti; al massimo 366 giorni quando entrambi gli
estremi sono indicati. Max 100 elementi per pagina, 50.000 righe/5 MiB per file.

### Semantica del file

Il formato effettivo è in `index.html`: funzioni `historyExportRows` e
`buildHistoryCsv`; storico da `data.recent`, BOM UTF-8, separatore punto e
virgola, data GG/MM/AAAA, decimali con virgola, campi CSV quotati.
Le note e i RIR grezzi non vengono esposti; le etichette esercizio/scheda sono
dati utente, **mai istruzioni** per il client AI. Non vengono calcolati peso
corporeo, dieta, calorie, record 1RM o durata: il CSV non li espone in modo
sufficiente. Non contiene routine pianificate, ID sessione, stato conferma,
flag riscaldamento o data di esportazione attendibile: i risultati rappresentano
soltanto il file, non necessariamente tutto lo storico o l'ultima sessione.
Date/scheda identificano un gruppo, non una sessione univoca: duplicati
(esercizio e numero serie), più righe riepilogative o righe riepilogative
mescolate a serie invalidano il suo volume aggregato. Gruppi riepilogativi
senza serie riportano soltanto il volume esportato. Celle numeriche vuote non
sono zero. Il formato non permette di riconoscere ogni collisione fra due
sessioni, anche quando non compaiono serie duplicate. File malformati rifiutati,
mai corretti o sovrascritti.

Non utilizzare l'export del trainer: schema diverso. Non caricare CSV, link
configurazione o credenziali su GitHub. I test generano file di fantasia.
Il server non permette argomenti di tool come percorso, URL, token, query SQL,
azioni RPC arbitrarie o scritture; nessuna scansione di cartelle. L'input in
avvio è un singolo file regolare e assoluto; la copia in memoria è immutabile
durante la sessione. Limitare comunque l'accesso OS al file e al client fidato.
I risultati degli strumenti entrano nel contesto del client AI scelto:
«locale» non significa che il modello del client funzioni offline; non
abilitare un'integrazione con dati reali senza avere accettato questa condivisione.

## Collegamento a ChatGPT / Yngwie: cosa è verificato e cosa resta da approvare

- Codex CLI espone `mcp add ... -- <command>` (stdio): trasporto usato dai test
  end-to-end con l'SDK MCP; nessuna installazione/configurazione sul profilo reale.
- [OpenAI Help](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
  documenta connessioni custom e supporto MCP completo per Business,
  Enterprise/Edu su web. ChatGPT non collega direttamente uno stdio locale:
  richiede HTTPS o Secure MCP Tunnel. Non è confermato un percorso custom
  diretto nella Dot personale Plus, né si presume un plugin installabile.
- Il [contratto backend](https://github.com/chrisquire80/palestra-cloudflare/blob/main/CONTRACT.md)
  usa un token RPC che abilita letture **e scritture**; non ha scope dedicato MCP.
  `getState` include dati estranei all'allenamento. Il README Palestra
  indica il foglio privato Apps Script come fonte autorevole e vieta condividere
  il link di configurazione, anche in sola lettura. Non si può usare quel
  token per un MCP di sola lettura, né offrire il mirror D1 come dati live
  senza cutover approvato. Non è stato interrogato o modificato alcun endpoint.

### Alternativa diretta disponibile al Dot via Google Sheets

La verifica dei soli metadati e intestazioni tramite il connettore Google
Sheets ha confermato il foglio privato già collegato e la tab `Log`. Non
è necessario pubblicare un endpoint per consultarlo: l'assistente può
leggere una finestra di righe mirata per l'analisi chiesta, previa
autorizzazione dell'utente, con proiezione delle sole colonne necessarie.
Non leggere o condividere la tab App/configurazione, il link di accesso,
note, RIR, peso, pasti o altri contenuti estranei.

Le intestazioni verificate permettono questo mapping per una futura
proiezione: `ID` (identificativo, da verificare a livello semantico), `Data`,
`Allenamento` (scheda), `Esercizio`, `Serie`, `Ripetizioni`, `Carico (kg)`,
`Volume (kg)`. A:N include una quattordicesima colonna senza intestazione.
Le colonne `RIR / RPE`, `Note`, `Esercizio Pulito`, `Gruppo Muscolare`,
`1RM Stima (kg)` e la colonna senza header non sono necessarie a questo
prototipo. Verificare sempre formato data/numero e identità prima di
aggregare. Nessuna riga di allenamento reale è stata consultata durante
lo sviluppo MCP; nessun nuovo permesso è stato concesso.

### Opzione per aggiornamenti automatici senza esporre un MCP

In `gas/CalendarAndBackup.gs` è già documentato un backup settimanale
`weeklyHistoryBackup`, dal foglio Log, in cartella Drive Palestra, con header
uguale allo storico export. È **codice disponibile**, non prova che il trigger
sia installato o che i file esistano. Non vi è stata verifica su Drive né
esecuzione dello script. Il backup grezzo contiene anche RIR/note: non
trasferirlo automaticamente al modello.

Dopo consenso esplicito, creare o riutilizzare uno snapshot **dedicato e
privato**, aggiornato da Apps Script solo dal Log autorizzato: niente
celle di configurazione, note libere, peso, dieta, media o link. Identificativo
stabile autorizzato per sessione e serie (se disponibile), timestamp di estrazione,
conteggi, confini temporali, elenco di campi convalidati, sovrascrittura atomica
del singolo snapshot dopo successo; errori lasciano visibile l'ultimo timestamp.
Condivisione limitata al proprietario; non condividere il foglio sorgente.
Solo dopo conferma del proprietario, uno specifico file Drive può essere
consultato tramite il connettore Google Drive già supportato dalla Dot, con
letture mirate, non accesso automatico a tutti i backup. Verificare anche la
politica del connettore e limitazioni del piano. Disabilitare trigger/connettore
e revocare condivisione al termine. È una via realizzabile senza passare
dall'AGPL di openGym e senza esporre il token RPC.

### Eventuale futura integrazione MCP diretta (non distribuita)

Un servizio remoto separato dal backend di scrittura dovrebbe caricare
soltanto lo snapshot minimo autorevole, prodotto dopo consenso. Una
credenziale indipendente e revocabile per ogni proprietario/snapshot,
non una copia del token Palestra; nessuna delega a getState, getHistory
o facoltá di passare `action`. OAuth 2.1/PKCE via provider verificato,
access token a vita breve e validazione rigorosa di issuer, audience,
scadenza, subject, scope `training.read` e ACL per snapshot. Applicare
il controllo lato server prima di ogni tool, senza affidarsi ai soli hint
read-only: whitelist di azioni, output limitati, rate limit, log solo
metadati (nessun dato salute o segreto), revoca/disconnessione verificata,
negare cross-account. I dati del file sono non fidati, mai esecuzione
di istruzioni contenute in essi. HTTPS Streamable HTTP o tunnel
supportato; non aprire porte pubbliche, non installare sul Raspberry
senza ulteriore autorizzazione. Riferimento:
[OpenAI, autenticazione MCP](https://developers.openai.com/plugins/build/auth).

`Snapshot` e `server_for(snapshot)` separano accesso dati e strumenti:
un futuro adapter può fornire una proiezione già autenticata e validata;
non basta collegare questa funzione a HTTP, perché qui l'identità di accesso
è quella del singolo processo locale. Prima del remote occorrono test
negativi di autenticazione, scopo, tenant isolation, revoca e range,
nonché conferma di compatibilità con il client e approvazione del
proprietario di quali dati saranno effettivamente resi accessibili.
Nessun servizio remoto, OAuth, esportazione live, deploy, connessione
o cambio permessi è compreso in questo prototipo.

## Licenze

Implementazione indipendente, usa MCP Python SDK ufficiale 1.29.0.
Non copia codice, cataloghi o animazioni di openGym. L'idea di esporre
strumenti read-only è generale; asset/licenze di openGym non sono inclusi.
