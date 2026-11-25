# Task: Clarify attendance rules in Help

- Owner / branch / worktree: coordinator / `main` / `/home/docleary/dev/lunch-roller`.
- Goal and current behaviour: clarify when a participant may honestly claim to have followed the wheel and receive an attendance reward. The app accepts a self-check-in after the draw and until midnight; it does not inspect meal timing, source, or size.
- Owned files or directories: `apps/web/app/rules-help.tsx`, `apps/web/app/rules-help.css`, `tests/e2e/rules-help.spec.ts`, and this task brief.
- Dependencies and contracts (link version/commit): no shared contract changes. Use the existing draw timezone and attendance behaviour as shipped; policy windows are team rules, not new server validation.
- Explicit exclusions: update only the Help panel as the product surface. No standalone rules document, database, API, identity, reward, migration, preference, or check-in enforcement changes. Do not change venue eligibility or token economy behaviour.
- Acceptance criteria: Help states the normal local lunch period, same-day/after-result requirement, qualifying meeting and health/religious exceptions, selected-place food requirement, that any kind of food may qualify if it makes up at least 50% of the lunch, aggregation across sittings, biscuit-plus-later-salad example, one-reward rule, and the difference between policy timing and technical check-in availability. Use British English and comic legal language. Present key figures in responsive cards, separate the example, and disclose exceptions with a keyboard-accessible details element. Playwright checks key boundaries and disclosure keyboard access.
- Checks and required fixtures: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, web build, and the affected `rules-help` Playwright test against a disposable `TEST_DATABASE_URL`.
- Migration/environment effects: no migration. Browser verification requires the configured disposable test database and browser dependencies.

## Handoff

- Result and behaviour changed: clarified attendance eligibility in the Help panel as an honour-system rule. No app enforcement was added.
- Files touched / commit if available: `apps/web/app/rules-help.tsx`, `apps/web/app/rules-help.css`, `tests/e2e/rules-help.spec.ts`, and this brief; no commit.
- Checks executed and outcomes: `pnpm format:check` passed; `pnpm lint` exited 0 with 484 warnings; `pnpm typecheck` passed; `pnpm test` passed (72 tests). The web build with `--webpack` failed under Node 22 with `Could not parse output from TypeScript's --showConfig`; the full `pnpm build` produced no further output and was stopped after about two minutes. E2E remains unverified because Node 24 is required and `TEST_DATABASE_URL` is unset.
- Known issues or blockers: the draft selects concrete policy thresholds (30-minute conflict test, 50% food share, and 16:00 exception deadline) for the workplace to review. Browser verification needs Node 24 and an explicitly disposable `TEST_DATABASE_URL`.
- Integration order and follow-up work: none; no migration or shared contract integration required.
