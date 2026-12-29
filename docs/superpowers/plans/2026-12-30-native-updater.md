# Piano aggiornamenti Android
- [x] RED/GREEN catalogo e politica: tag, asset esatti, digest, dimensioni, sidecar, redirect, throttle e notifiche. Test JUnit con org.json reale.
- [x] Integrazione UpdateChecker: catalogo fresco con rete limitata, cache validata, esiti espliciti e notifica deduplicata; UpdateWorker unico e annullabile.
- [x] UpdateInstaller: byte e SHA verificati, versionName/codice/pacchetto/firma esatti e staging; UpdateActivity dal tap nativo/bridge senza toccare HTML; toggle e permesso espliciti.
- [ ] Verifica suite, Android CI su branch/PR draft senza pubblicazione né firma del candidato; controllare diff e limiti del test su device reale.

Test locali: 11/11 JUnit (catalogo, priorità release stabili, metadata reali 1.0.62, sidecar, digest/byte, redirect, throttle, notifiche, identità, verifica finale file canonico/fuori cache/symlink/manomesso). CI iniziale ha rilevato dipendenza Java ListenableFuture mancante: aggiunta esplicita, CI finale da verificare.
