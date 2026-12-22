# Gambling about lunch

A shared workplace lunch wheel: winners lose half their weight by default, and showing up earns tokens to influence future lunches.

**Current status: locally playable MVP.** All five [milestones](docs/backlog.md) are implemented: persistent name selection, separate admin sessions and management, scheduled server draws, attendance and token spending, the animated wheel, and optional Web Push with leased delivery. Production HTTPS/device delivery and hosting require environment setup; see the [operations runbook](docs/operations.md).

## Quick start: Docker

Requires Docker Desktop/Engine with Linux containers and Compose v2. Copy `.env.example` to `.env` (PowerShell: `Copy-Item .env.example .env`). Then:

```sh
docker compose up --build --wait
```

Open http://localhost:3000 (or your `WEB_PORT`). Compose migrates and initializes settings before starting web and worker. A new installation has no people or places. Sign in to first-run setup with the configured `ADMIN_PASSWORD`, add your roster and lunch places, check the schedule, then finish setup. The worker waits until setup is complete. Visitors must select a roster name before entering; browsers remember a valid selection and offer Change name. Existing populated installations keep their data and skip first-run setup. Set today's schedule time earlier than the current local time to try a draw on the next worker tick; an existing date's result cannot be rerolled. Logs: `docker compose logs -f web worker`. Stop with `docker compose down`; the named PostgreSQL volume is retained.

The wheel fills the main workspace. Use the status panel shortcuts to open bets, check in or find token history. The wallet shows available tokens, open stakes and outstanding boost or reduction costs. The bet form shows the estimated gross return including stake and the net gain. The wheel shows live odds for the next scheduled draw until that draw commits. After a roll, the wheel continues showing live odds while keeping today’s winner under the arrow as slices resize. If the winner is removed, it leaves the live wheel. On the next local day the wheel returns to its neutral resting angle (Friday’s roll advances to Monday on a weekday schedule). Staged boosts and reductions resize upcoming segments; the actual draw still runs at its configured time. Slices show their chances alongside their names when space permits. Each slice also has a tooltip. Under Admin tools → Places and odds, choose a restaurant’s wheel colour or reset it to automatic. New draws save their colours with the winning snapshot. Each draw has a shared admin-configured spin (5–60 seconds, default 20) with several fast turns and a slow final approach, landing at a saved point inside the winner rather than always at its centre. Browsers use the server clock to join the same live phase, including after refresh or returning to a tab. A winner modal with full-screen confetti appears when a live spin or replay finishes. Copy its PNG announcement from the dialog or the winner in the status panel. If the browser blocks clipboard access, the same image is available to download. “The Wheel has spoken” reveals the chosen restaurant; Escape or Praise the Wheel closes it. Replay follows the same saved path; reduced motion suppresses confetti. Reduced-motion mode shows the same landing without rotation. Check-in displays an admin-editable pledge and becomes disabled once attendance is recorded, including after reload. Admin removal permanently deletes unused profiles and archives profiles with activity, preserving their history.

Beside each lunch spot, the influence controls show the team's boost/reduction counts for the current spin, including older unlinked purchases attributed to that spin by Activity. Their tooltip identifies historical counts; your signed position and refund controls include only refundable units. Completed spins are excluded. A person holds boosts or reductions on a spot, never both: boosting a −2 position makes it −1 and refunds the reduction’s original price. Moving away from zero spends at the current price; moving toward zero reverses the original multiplier. The refund icon returns all your staged units on that spot. Edits close at the same cutoff as betting. At cutoff, positions lock for the draw. After the draw, their effects remain in the restaurant weights. Adding or banishing a restaurant is an immediate, final purchase; banishing refunds all pending boosts, reductions and bets on that restaurant, including requests already locked for an undrawn result. The Activity tab separates outstanding spin positions from that spin's purchase/refund history. Existing purchases from before this feature remain historical and cannot be withdrawn.

A compact countdown in the sidebar shows the saved betting cutoff, then switches to the scheduled spin countdown when betting closes. It uses the server clock; on small screens it sits above the wheel. New installations default to closing bets ten minutes before the spin; admins can change the cutoff for future markets. Existing configured cutoffs are preserved.

Restaurants must meet the eligibility requirements shown in Help. The walking limit defaults to 10 minutes from the Dublin office and is admin adjustable; admins can also edit the other requirements. The team checks eligibility before adding a place.

The navbar **Help** icon opens the current rules, including configured token prices, weight multipliers, health bonuses, schedule, cutoff, betting and transfers. It refreshes public settings when opened; the member controls keep live status and action values without repeating the rule explanations.

After the roll, wheel purchases and bet changes open immediately for the next scheduled spin. Admins can configure a post-roll delay of 0–1440 minutes under Wheel, check-in and betting; 0 is immediate. Controls show the reopening time when a delay applies. Check-in stays open for the latest winning restaurant until betting and influence close for the following scheduled spin, including across weekends. Token transfers remain available.

The interface uses an iron-and-brass ritual theme, with a parchment-and-brass light variant. Compact member controls, activity charts, admin panels and dialogs share the same palette. The wheel pairs a slim brass rim with colours drawn from copper, verdigris, clay and stone. The pointer and odds list use each restaurant’s assigned colour. The supplied “The Wheel” ouroboros logo appears alongside the site name in the header and footer, and supplies browser, home-screen and notification icons. Source artwork is kept in `favicon_io/`; the served assets live in `apps/web/public/`.

Use the header's Dark mode / Light mode toggle to change the theme. The site follows your system theme until you choose one, then remembers that choice in your browser and synchronizes it across tabs.

Open Team token activity below your own token history to view another active roster member's balance, transactions, reasons and dates. Viewing activity leaves your selected name and game actions unchanged.

Token standings shows Total, Uncommitted, Today and This spin. Today is your net change since local midnight, including rewards and payouts; This spin groups activity by the current betting draw. Total includes uncommitted tokens plus stakes in open bets and pending boosts/reductions, including units locked for an undrawn result. Settled purchases and historical spending are excluded. Rankings use total tokens; equal totals share a rank (1, 1, 3), with names only ordering tied rows. This spin shows the net token actions attributed to the displayed spin date, matching Activity and including actions made on earlier days. It advances with the next betting spin rather than resetting at midnight; the cutoff or a post-roll pause does not reset it. Total and Uncommitted remain current wallet totals.

Places have three health levels: **Treat**, **Balanced**, and **Healthy**. Choose a level when adding a place; admins can edit it later. Existing places start Balanced. After a Treat place wins, every active Healthy place receives a permanent ×1.25 weight bonus, alongside the winner’s configured reduction or removal. Admins can disable the rule or change its multiplier under Health balance. The Activity panel shows automatic bonuses separately from paid boosts, with saved chances before/after the bonus.

Open **Trade tokens** in your wallet to choose another active person, enter a whole-token amount, review, and confirm. Transfers are immediate, final, and fee-free; both wallets record the other person and amount. Only available tokens can be traded. The server serializes transfers with purchases and prevents overdrafts and duplicate sends on retries. Transfers use the same trust-based name selection as the rest of the game. The Activity timeline shows both sides of each token trade, including the people, amount and timestamp, grouped with the next spin after the trade. “This spin” in token standings includes these sent and received amounts.

Token history names the restaurant boosted, anti-boosted, added or removed, and identifies bet reservations, refunds and payouts. Personal and team wallets also show each person's bets, stakes, draw dates and outcomes, including changes that did not move tokens.

Choose **Activity** above the wheel to follow a spin or a calendar day. The timeline brings together token movements, bet changes and results, check-ins, the winning restaurant, health bonuses, automatic removals and admin changes to the wheel, schedule and game rules. Filter by action, person or restaurant. Spin view groups purchases and refunds with their target spin across midnight and weekends. Calendar day shows when actions happened, including wallet corrections. The summary distinguishes tokens spent, refunded, transferred and paid out. Historical odds and bet outcomes come from saved draw and bet records.

In Spin view, **By restaurant** compares the tokens spent on boosts and reductions for each place. **By person** shows who holds those positions and how many units each person bought. Both use the original price of each unit still in the draw. **Influence over time** charts purchases and refunds for the selected spin or calendar day.

For a holiday break, open **Admin tools → Draw schedule → Pause for a break**, choose the first day back and select **Pause wheel**. Rolls, bets and wheel purchases pause immediately. Open bets and staged influence for skipped rolls are refunded. The pause ends at midnight in the workplace timezone. The first roll runs at its normal time on or after the selected date, with no catch-up rolls. Members see both dates. Admins can update the date or select **Resume now** to end the break early.

Under Admin tools → Draw schedule, admins can mark the next roll to be skipped for an office event. The skip applies to that scheduled local date, refunds any open bets or staged influence for it, and advances the wheel and betting market to the next scheduled roll. A pending skip can be cancelled before draw time; changing the schedule clears it. Under Admin tools → Tokens and odds, admins can change the participation reward, new-place cost, separate boost/reduce costs, and their relative-weight multipliers. Defaults remain 10, 20, 5, 5, ×1.25 and ×0.8. Changes apply to future actions; saved draw results and token history stay intact. Member labels show current prices. Admin tools → Places and odds combines percentage sliders, direct relative weight edits, names, health levels and archive controls. Weight and percentage overrides refund pending influence before applying; draw snapshots remain unchanged. Member Odds use readable approximate fractions with exact percentage chances in their tooltips.

Admin tools show people in a table where you can add, disable/restore, rename, and set an exact token balance with a reason. Balance changes appear as correction entries in that person's history. In Restaurant odds, select a group to give each the wheel's average 1/N chance while the rest resize proportionally, set all restaurants equal, or adjust one restaurant with its slider or number field. Members can toggle between chance percentages and fair fractional odds. They can also reserve tokens on a restaurant for the next draw, change or cancel the bet until the admin-configured cutoff, and see estimated return and net gain; settlement uses the final draw snapshot.

Compose binds web/database to localhost and uses development credentials. It is a local setup, not a production deployment. The seed service initializes the settings singleton only and preserves existing data.

If port 5432 is already occupied, set `POSTGRES_PORT` to a free port in `.env` and update the port in `DATABASE_URL` to match. Containers still connect to `db:5432` internally.

If port 3000 is occupied, change `WEB_PORT` and set `APP_ORIGIN` to the matching browser origin so state-changing requests pass the origin check.

## Automatic deployment

CI can deploy passing pushes to `main` through a Linux Actions runner installed as `webserver` on your local-network server. It runs your existing Compose rebuild command from the production checkout, keeping `.env` and database storage in place. Configure the `lunch-roller-deploy` runner label and repository variable `DEPLOY_ENABLED=true`; set `DEPLOY_PATH` if the checkout differs from `/home/webserver/lunch-roller`. See the [one-time setup](docs/operations.md#automatic-deployment-from-main). Deployment waits for both CI jobs to pass and remains disabled until configured.

## Local development

Requires Node **24.x**, pnpm **12.15.0**, and PostgreSQL (Compose supplies PostgreSQL 17). Install pnpm with `npm install --global pnpm@12.15.0` if needed. Copy the environment example before running database commands.

```sh
pnpm install --frozen-lockfile
docker compose up -d db
pnpm db:migrate
pnpm db:seed
pnpm dev
```

In another terminal run `pnpm dev:worker`. The web server uses port 3000. Database commands, API, and worker load the root `.env`; existing process environment variables take precedence. When running the full Compose stack instead, stop it before starting a second web/database on the same ports.

## Component development

Run `pnpm storybook` to open the isolated component workspace at http://localhost:6006. Stories live beside web components in `apps/web/app/`; the toolbar switches between the app's light and dark themes. The Restaurant sidebar stories show all three health ratings and an overboosted, high-odds favorite. Build the static Storybook with `pnpm build-storybook`.

`GET /api/v1/health` returns 200 when the DB is reachable and settings are seeded, otherwise 503. Open game pages receive generic PostgreSQL-backed SSE change signals and then reload authoritative data through the existing APIs. Connection/reconnect and returning to a visible tab trigger an immediate refresh; a 120-second poll recovers missed signals. Today's result still uses lightweight one-second checks from a minute before a pending draw through its reveal. The worker checks on the minute and half-minute. A visible browser starts the wheel at the scheduled instant on its server-synchronized clock and joins the saved landing as soon as the result arrives. Push delivery runs independently. The worker logs `started`, database `heartbeat` every 30 seconds, safe scheduling/delivery failures, and `stopped` on Ctrl+C/SIGTERM. It processes today's due draw only; no missed dates are backfilled.

## Checks

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

The full local Playwright suite can create and remove its own isolated PostgreSQL 17 container. Install the Chromium browser once, then run:

```sh
pnpm exec playwright install chromium
pnpm test:e2e:local
```

The local runner requires Docker and Node 24. It builds the app, starts a fresh database without a persistent volume, applies migrations and settings initialization, and chooses free localhost ports for PostgreSQL and the web server. The container is removed when Playwright finishes or fails. To run a filtered subset, pass Playwright options after `--`, for example `pnpm test:e2e:local -- --grep "wheel"`.

You can also run browser tests against an existing explicitly disposable database by setting `TEST_DATABASE_URL`; the test harness never falls back to the application `DATABASE_URL`. That database must be migrated, have settings initialized, and be empty with setup incomplete when the first-run suite starts. Integration tests also require an explicit disposable `TEST_DATABASE_URL` and create/remove their own sample fixtures. On Linux, `node scripts/check-worker.mjs` verifies DB heartbeat and graceful SIGTERM shutdown. On Windows, run `pnpm dev:worker` and check Ctrl+C shutdown manually; Windows process termination does not provide POSIX SIGTERM semantics. CI runs all checks and a separate Compose startup/health job. Run `pnpm format` to apply formatting.

For integration tests against your own disposable PostgreSQL instance, point both `DATABASE_URL` and `TEST_DATABASE_URL` at it, then run `pnpm db:migrate`, `pnpm db:seed`, and `pnpm test:integration`.

Schema changes: coordinator runs `pnpm db:generate`, reviews SQL and metadata under `packages/db/migrations`, then applies `pnpm db:migrate`. Never generate migrations concurrently. Settings initialization is repeat-safe; test fixtures must only run against a disposable database.

## Workspace and agent workflow

| Workspace            | Purpose                                                        |
| -------------------- | -------------------------------------------------------------- |
| `apps/web`           | Next.js App Router, React, Tailwind, HTTP API                  |
| `apps/worker`        | Node/tsx scheduler, heartbeat and Web Push delivery            |
| `packages/domain`    | Pure game calculations                                         |
| `packages/db`        | PostgreSQL, schema/migrations and shared transactional service |
| `packages/contracts` | Zod wire schemas and inferred types                            |

Start with [AGENTS.md](AGENTS.md). A coordinator owns shared contracts, migrations, dependencies, and integration. Assign agents separate branches/worktrees and explicit file ownership using the [task template](docs/task-template.md). Package instructions define boundaries and checks; handoffs must report results and environment/migration effects. Git is initialized locally; no remote or initial commit is created automatically.

## Specification

- [Architecture and transaction boundaries](docs/architecture.md)
- [Game rules and defaults](docs/game-rules.md)
- [Implemented API](docs/api.md)
- [Implementation stages and acceptance tests](docs/backlog.md)

Defaults: weekdays at 11:30 Europe/Dublin, permanent winner halving, 10-token attendance reward, 5-token ×1.25/×0.8 influence, and 20-token immediate mean-weight additions. Browser identity is intentionally trust-based; anyone can select another roster member. Admin authorization uses a separate signed, expiring HttpOnly session cookie.

Production requires an always-on server, HTTPS, tested backups, strong secrets, and VAPID configuration for opt-in Web Push. Auth and push settings in `.env.example` are consumed by the server; replace example credentials before exposure. Alerts cover committed draws, received transfers, and winning bet payouts; check-in rewards are silent. Missing push configuration or denied permission does not prevent play. No hosting is provisioned by this repository. Follow the [operations runbook](docs/operations.md) for monitoring, backup/restore and device checks.

Admin tools → Tokens and odds includes an after-win weight multiplier (0–1, default 0.5) and separate automatic-removal chance thresholds (0–100%, default 0/off). The general threshold removes every place below the configured post-spin chance; the winner threshold applies only to the place just selected. The add-place form searches removed restaurants as you type so they can be restored for the configured add-place price.

Under Admin tools → Wheel, check-in and betting, set the maximum bets per player per draw (1–100, default 1). Members can place, edit and cancel separate bets before cutoff. Lowering the limit preserves existing bets and prevents new ones until the player is below the limit.

The optional **Minimum after-win reduction (percentage points)** setting (`winnerChanceReductionPoints`, 0–100, default 0/off) uses actual winning chance. When enabled, the winner's target is the smaller of its pre-draw chance multiplied by the configured after-win multiplier and its pre-draw chance minus the configured percentage points. With multiplier 0.5 and minimum 10: 30% becomes 15%, 15% becomes 5%, and 10% or less is archived. Other places retain their relative weights and absorb the released chance proportionally. Health bonuses apply afterwards, followed by the existing removal thresholds; disable those thresholds to replace blanket removal. A lone surviving place still has 100% chance if its target is positive. Zero keeps the original weight-multiplier behavior. Draw snapshots and payouts keep using the original odds; archival preserves history and refunds outstanding activity through the existing path.
