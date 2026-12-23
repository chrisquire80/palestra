# Profilo allenamento Implementation Plan

> **For agentic workers:** Use executing-plans, tests first.

**Goal:** local guided profile, contextual suggestions and equipment prioritization.
**Architecture:** pure JS module with whitelisted preferences; main view uses existing data and actions; CSS theme tokens.
**Tech stack:** HTML/CSS/JS, Node, Chromium synthetic fixtures.
**Spec:** docs/superpowers/specs/2026-12-23-profilo-coach.md

## Constraints
No external services, changes to workout or history, forced onboarding, new health data, predictions or dependencies. Use actual CI and branch-only release.

## Review focus
Malformed storage; empty history; missing recovery; equipment unknown; cancel/edit/reset; no analytics profile content; 320px/Xl keyboard and durable local preference.

- [ ] Unit tests for normalization, storage failure, coach frequency and ordering; run red.
- [ ] Create assets/training-profile.js pure functions (normalize, load, save, orderAlternatives, coachSummary).
- [ ] Write browser regression against four steps, cancellation, reload and existing editor; run red.
- [ ] Add profile card in settings, opt-in entry via Oggi, render summary, alternate equipment label; preserve current action boundaries and focus.
- [ ] Add CSS, asset precache, versions and changelog, register test workflow.
- [ ] Run unit and browser suite; inspect screenshots for responsive/accessibility; push exact branch and verify CI; await release approval.
