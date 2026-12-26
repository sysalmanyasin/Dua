# AGICO Claims redesign Implementation Plan

**Goal:** the screens say first which claims need chasing.
**Architecture:** pure helpers in `domain/claims.js`, drawn by the four existing pages; no database, API or export change.
**Spec:** `docs/superpowers/specs/2026-12-25-agico-claims-redesign-design.md`

**Constraints:** shared `hero()`, tokens only, `.tabs-seg` for switches, ₨ on screen, sentence case, no sideways scroll at 390px.
**Review focus:** phone width; a filter handed from Overview to Claims applies once only; zero items to act on; no e-mails yet; editing hidden without `agico.edit`.

- [ ] Task 1: `needsAction(claims, emails)`, `portalSummary(claims)`, `reasons(claim)`, `importAge(emails, now)` in `domain/claims.js`; tests in `agico-claims-screens.test.js`.
- [ ] Task 2: screens (`ui/common.js`, `dashboard.js`, `claims.js`, `review.js`, `mail.js`, `css/agico-claims.css`); update screen tests.
- [ ] Task 3: docs, `npm run verify`, phone and desktop screenshots, pull request.
