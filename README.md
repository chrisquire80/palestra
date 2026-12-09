# Palestra

App per registrare gli allenamenti di Christian nel foglio Google.

Apri lapp dal telefono usando il link nella scheda **App** del foglio. Da lì puoi aggiungerla alla schermata Home (su Android, in Chrome: Installa app).

Il foglio resta lunica fonte dei dati. Non mettere il link di configurazione in un messaggio o in un file pubblico.

## Sicurezza

L'endpoint Apps Script e il link al foglio presenti nel codice non sono credenziali: senza il token l'endpoint rifiuta ogni azione, e il foglio è privato. La credenziale è il link di configurazione nella scheda **App** (contiene il token): chi lo ha può leggere e scrivere i dati tramite l'app. Per questo il foglio non va condiviso con nessuno, nemmeno in sola lettura: chi può leggerlo può copiare quel link. Se il link di configurazione finisce in un posto pubblico, va cambiato il token lato Apps Script e riconfigurati i telefoni.

## Cosa fa

- Registra esercizi, serie, ripetizioni e carichi di ogni sessione
- Tiene lo storico per seguire le progressioni di carico nel tempo
- PWA installabile, pensata per luso in palestra dal telefono
