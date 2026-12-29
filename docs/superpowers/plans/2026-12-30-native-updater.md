# Piano aggiornamenti Android
- [ ] RED/GREEN catalogo e politica: tag, asset esatti, digest, dimensioni, sidecar, redirect, throttle e notifiche. Test JUnit con org.json reale.
- [ ] Integrazione UpdateChecker: catalogo fresco con rete limitata, cache validata, esiti espliciti e notifica deduplicata; UpdateWorker unico e annullabile.
- [ ] UpdateInstaller: byte e SHA verificati, versionName/codice/pacchetto/firma esatti e staging; UpdateActivity dal tap nativo/bridge senza toccare HTML; toggle e permesso espliciti.
- [ ] Verifica suite, Android CI su branch/PR draft senza pubblicazione né firma del candidato; controllare diff e limiti del test su device reale.
