# Guida esercizi: piano implementazione

**Goal:** guida offline con illustrazioni vettoriali animate, mappa muscolare, tecnica e pulsante dalla modalità Focus.
**Architecture:** modulo UMD `assets/exercise-guide.js` con catalogo esplicito, renderer SVG e controller play/pause/scrub; `assets/exercise-guide.css` per layout e accessibilità. Riutilizzare la vista `howto` e mantenere il contesto Focus al ritorno. Nessuna modifica a salvataggi, timer, adattamenti di scheda o backend.
**Stack:** Vanilla JS, SVG, CSS, test Node e browser Puppeteer.
**Spec:** docs/superpowers/specs/2026-12-28-exercise-guide.md

- [x] RED test su 16 varianti, alias espliciti, nomi sconosciuti, pose finite, contenuti e scappatoie HTML. GREEN catalogo + renderer.
- [x] RED test browser su apertura in scheda/Focus, controlli manuali, ritorno, riduzione movimento, offline, foto e dati di serie conservati. GREEN controller e integrazione.
- [x] Verifica visiva 320/390 px e temi; nessuna animazione in background; nessun invio al backend per la guida.
- [x] Allineare versione web 3.53.17, nuova shell cache e changelog; APK nativo non modificato (serve l'app web) finché non autorizzato il rilascio Android.
- [ ] Suite, CI PR bozza, report e screenshot. Non pubblicare su main.
