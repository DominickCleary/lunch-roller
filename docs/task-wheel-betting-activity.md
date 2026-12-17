# Lunch wheel, betting and activity

- **Owner and base** — Coordinator on main at `94bbd7d`. The betting, activity and wheel design lanes each have a separate linked worktree.
- **Goal** — Start the visible wheel at the scheduled instant, make bets and token movements easy to follow, and let people read and share the draw result.
- **Owned files** — The coordinator owns scheduling, animation timing, winner sharing, shared contracts, persistence, migrations, documentation and integration. The betting lane owns the member betting and wallet UI and its tests. The activity lane owns Activity reads, reporting components and tests. The coordinator implements slice presentation and colour controls. The wheel lane owns the wheel browser specs. Edits to the main page are scoped to each lane’s components.
- **Contracts** — Keep server selection, draw snapshots, betting cutoffs, ledger amounts and member/admin authorization authoritative. Store an optional six-digit hex wheel colour per restaurant. Null selects the automatic palette. Carry the colour into new draw snapshots. New animation plans share a schedule-aligned opening. Existing plans retain their timing. Activity reads combine existing receipts with new wheel management audit rows. Admin place, odds, schedule, skip and rule changes record their effects under the game lock.
- **Acceptance** — A visible wheel moves at the requested time while the authoritative result is in flight. Late clients join the same finish. Automatic colours separate neighbours around the circle. An admin can set and clear a colour. Percentages stay readable. The status panel and winner dialog share one copyable result image. Members can readily find bets, available and committed funds, transaction details and spin statistics. Check-in for the latest winner remains available across midnight and weekends until the next spin’s betting and influence cutoff. The read and mutation enforce the same deadline.
- **Checks** — Formatting, lint, type checking, unit tests, production build, migration and seed replay, integration and Playwright against disposable PostgreSQL, worker startup and shutdown. Check normal and reduced-motion flows and narrow viewports.
- **Exclusions and environment** — No new dependencies, game payouts, hosting changes or deployment. Migrate before starting updated services.

## Handoff

- The changes are integrated on `codex/wheel-betting-and-activity`, based on `94bbd7d`. The web app contains the betting, wallet, wheel, sharing and Activity changes. The worker, domain, contracts and database packages contain the scheduling, attendance, audit and reporting changes.
- Apply `pnpm db:migrate` before starting the updated web app and worker. Migration 0021 adds restaurant colours and the saved spin start. Migration 0022 starts recording admin wheel events. Earlier admin edits have no historical audit records.
- Formatting, type checking and the production build passed. Lint completed with warnings. All 81 unit tests, 66 database integration tests and 59 Playwright tests passed. The database and browser checks used disposable PostgreSQL. Replaying migration and seed twice, validating the Compose configuration and checking worker startup, heartbeat and shutdown with and without push credentials also passed.
- At the final real-time rehearsal, three foreground Chromium pages first moved 1, 4 and 5 ms after 11:36:00 UTC. The stored animation start was exactly 11:36:00.000, and all three pages displayed the same saved winner. Network latency and browser frame scheduling still affect visible precision.
- The production build reported a security advisory for the installed Next.js 16.4.2 release. The dependency version is unchanged.

## Wheel palette and Activity chart revision

- **Base and ownership** — On `codex/wheel-theme-and-activity-charts` from the merged main revision `d67f872`, the coordinator owns wheel presentation, colour helpers and integration. The Activity lane contributes the Draw Positions component and styles. The coordinator owns final chart layout, Daily Activity section ordering, documentation and browser coverage.
- **Goal** — Match the site's brass, parchment and iron finishes, simplify the wheel's edges and make restaurant and member influence easy to compare at a glance.
- **Acceptance** — Neighbouring automatic slices remain distinct, custom colours remain exact and labels remain readable in both themes. Draw and calendar views use their existing data and show charts appropriate to their scope.
- **Checks and scope** — Inspect the wheel at desktop and mobile sizes using a mix of large and very thin slices. Run formatting, lint, type checking, unit tests, the production build and Playwright against disposable PostgreSQL. This revision changes presentation only.

### Revision handoff

- The automatic palette uses twelve colours from brass, copper, verdigris and clay. Slices meet at their true odds. A subtle divider distinguishes adjacent restaurants with identical custom colours. Ink and parchment labels use the fill luminance to maintain at least 4.5:1 contrast, including custom colours.
- Spin Activity shows restaurant boost and reduction tokens on the same scale. The person view shows original token costs and unit counts for each restaurant. Both use held positions. The spending trend includes purchases and refunds and appears before the timeline in both Spin and Calendar day views.
- Browser previews covered dark and light themes, phone and desktop sizes, and the ten-place distribution in the reported screenshot. The Activity preview used persisted purchases and a refund across three members and four restaurants. This revision uses the existing API and database schema.
- `pnpm format:check`, `pnpm typecheck` and `pnpm build` passed. `pnpm lint` completed with warnings. All 82 unit tests, 66 database integration tests and 59 Playwright tests passed. Integration and browser checks used disposable PostgreSQL databases. The build reported the existing Next.js 16.4.2 security advisory.
