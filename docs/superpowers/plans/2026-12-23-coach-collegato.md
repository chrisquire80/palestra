# Coach collegato Implementation Plan
> **For agentic workers:** execute test-first inline.
**Goal:** correlare preferenze e dati di allenamento già disponibili.
**Architecture:** modello puro in training-profile.js, rendering in index.html, stile esistente.
**Tech Stack:** vanilla JS, Puppeteer.
**Spec:** docs/superpowers/specs/2026-12-23-coach-collegato-design.md
## Global constraints
Niente scritture salvo modifica profilo esistente. No dati reali. Confronti storici distinti da piano e stime.
## Tasks
- [ ] Unit test: weeklyContext su date valide, future/queued/partial, giorni duplicati, mismatch frequenza, calendario senza giorni, pesate ambigue, obiettivi e dati mancanti.
- [ ] Implementare weeklyContext(profile, {today,recent,trainingDays,groups,charts,weights}) con risultati immutabili.
- [ ] E2E rosso: Oggi, editor, progressi, diario, peso, calendario, reset profilo; verificare nessuna modifica a data/workouts/promemoria.
- [ ] Renderizzare schede concise e link alle viste già esistenti, invalidare cache viste al salvataggio/cancellazione profilo.
- [ ] Incrementare web 3.53.13, Android 1.0.59 code60; changelog. Eseguire CI Web completa, PR CI Web/Android.
