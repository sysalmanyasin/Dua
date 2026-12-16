# Tools redesign: plan (15 Dec 2026)

Spec: `docs/superpowers/specs/2026-12-15-tools-redesign-design.md` (approved). Branch `redesign/tools`. Each task: failing test, then code, `npm run verify`, commit, push, remote HEAD check. Stub data only; no live service is contacted.

- [ ] **T1 Guards and the restore-test rule.** `tests/unit/tools-look.test.js` (tokens, scoping, CSP, 44 px, wrapping); `drillStatus` failed-drill test in `tools.test.js`; then `css/tools.css` rewrite base and `domain/tools.js`.
- [ ] **T2 Verdict and register.** `ui/overview.js` (pure), `tests/unit/tools-overview.test.js`.
- [ ] **T3 to T5 Backups, feed, alerts.** `ui/page.js`, `tests/unit/tools-page.test.js`: slots redrawn separately so typed text and open folds survive; acknowledge feedback on the row; history fold; hidden-failed note.
- [ ] **T6, T7 Menu editor and password.** Closed folds, unsaved marker, 44 px, phone rows, focus after delete, password marks.
- [ ] **T8 CSS cleanup.** Move the two alert rules out of `components.css`; `sw.js` regenerated.
- [ ] **T9 Verification.** 390 and 1280 px, light and dark, normal and stress data; overflow and target detectors proven with an injected defect; keyboard `:focus-visible` by real Tab; fresh read-only review; docs.

## Review focus
1 A backup failure cannot look healthy. 2 An upload is never called a verified restore. 3 An overdue, missing or failed restore test is unmistakable. 4 Feed freshness is clear. 5 Alert states read without colour. 6 Acknowledge still works. 7 Older alerts stay reachable. 8 Long messages never overflow the page. 9 The menu editor grants nothing. 10 A failed save keeps the edits. 11 Password validation and server messages intact. 12 Everything keyboard reachable. 13 Light and dark. 14 Phone and desktop. 15 Nothing removed.
