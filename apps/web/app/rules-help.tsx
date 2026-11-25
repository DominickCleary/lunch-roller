'use client'

import type { BettingWindow, TodayResponse } from '@lunch/contracts'
import { useRef, useState } from 'react'
import { calendarDateLabel } from '../lib/date-label'
import './rules-help.css'

const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
]
const amount = (value: number) =>
  new Intl.NumberFormat('en-GB', { maximumSignificantDigits: 17 }).format(value)

export function RulesHelp({
  today,
  window: market,
  onRefresh,
}: {
  today: TodayResponse | null
  window: BettingWindow | null
  onRefresh: () => Promise<unknown>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const economy = today?.economy
  const preferences = today?.preferences
  const healthRule = today?.healthRule
  return (
    <>
      <button
        type="button"
        className="rules-help-button"
        aria-label="Help"
        title="Help"
        aria-haspopup="dialog"
        onClick={() => {
          setError('')
          dialog.current?.showModal()
          void onRefresh().catch(() =>
            setError('Could not refresh the rules. Close and try again.'),
          )
        }}
      >
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M9.4 8.5a2.7 2.7 0 0 1 5.2 1c0 1.8-2.6 2-2.6 3.5" />
          <path d="M12 16.5h.01" />
        </svg>
      </button>
      <dialog
        ref={dialog}
        className="rules-dialog"
        aria-labelledby="rules-heading"
      >
        <header className="rules-header">
          <div>
            <p>How to play</p>
            <h2 id="rules-heading">Gambling about lunch rules</h2>
          </div>
          <button
            type="button"
            className="rules-close"
            aria-label="Close rules"
            title="Close"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </header>
        <div className="rules-content">
          {error && <p role="alert">{error}</p>}
          {!today || !economy || !preferences ? (
            <p role="status">
              {error
                ? 'Current settings are unavailable.'
                : 'Loading current rules…'}
            </p>
          ) : (
            <>
              <section aria-labelledby="rules-wheel">
                <h3 id="rules-wheel">The wheel</h3>
                <p>
                  Draws run at{' '}
                  <strong>
                    {today.schedule.time} ({today.schedule.timezone})
                  </strong>{' '}
                  on{' '}
                  {today.schedule.weekdays
                    .map((day) => weekdays[day - 1])
                    .join(', ')}
                  . Each place’s chance comes from its relative weight. One
                  server draw decides the winner each scheduled day.
                </p>
                <p>
                  An administrator can skip the next roll for an office event.
                  Any open bets and staged influence for that date are refunded,
                  and the wheel moves on to the following scheduled roll.
                </p>
                <p>
                  {economy.winnerChanceReductionPoints > 0 ? (
                    <>
                      After a win, reduce the winner’s chance by the larger of
                      the configured proportional reduction (multiplier ×
                      {amount(economy.winnerMultiplier)}) or{' '}
                      {amount(economy.winnerChanceReductionPoints)} percentage
                      points. A target of zero or less removes it. Health
                      bonuses and removal thresholds then apply.{' '}
                    </>
                  ) : (
                    <>
                      After a place wins, its weight is multiplied by{' '}
                      <strong>×{amount(economy.winnerMultiplier)}</strong> for
                      future draws. A multiplier of 0 removes it from the wheel
                      while keeping its history; 0.5 halves its weight, and 1
                      leaves it unchanged.{' '}
                    </>
                  )}
                  Weights carry over without resetting. Spins last{' '}
                  <strong>{preferences.wheelSpinSeconds} seconds</strong>.{' '}
                  Replay shows the same result and costs nothing. Close the
                  winner modal to return to the current wheel.
                </p>
                <p>
                  After each roll, the wheel shows live odds for the next
                  scheduled spin.
                </p>
              </section>
              <p>
                {preferences.postDrawDelayMinutes === 0
                  ? 'Boosts, reductions, bets and place purchases reopen immediately after each roll for the next spin.'
                  : `Boosts, reductions, bets and place purchases reopen ${preferences.postDrawDelayMinutes} minutes after each roll for the next spin.`}
              </p>
              <section aria-labelledby="rules-attendance">
                <h3 id="rules-attendance">The Lunch Compliance Act</h3>
                <p>
                  By checking in, the participant solemnly declares compliance
                  with the following Articles. Enforcement rests upon honour and
                  the participant’s remaining sense of shame.
                </p>
                <div className="lunch-rules-grid">
                  <div className="lunch-rule-card">
                    <h4>Article I · The appointed hour</h4>
                    <div className="lunch-rule-value">11:30–14:00</div>
                    <p>
                      Local time in <strong>{today.schedule.timezone}</strong>.
                      Eat after the result is published, on the draw date. 11:30
                      is included; 14:00 is not.
                    </p>
                  </div>
                  <div className="lunch-rule-card">
                    <h4>Article II · The primary portion</h4>
                    <div className="lunch-rule-value">At least 50%</div>
                    <p>
                      Food from the winner must be the primary portion of your
                      lunch, estimated by serving weight. Exactly half
                      qualifies. No weighing required.
                    </p>
                  </div>
                </div>
                <div className="lunch-rule-copy">
                  <h4>Article III · Lawful provisions</h4>
                  <p>
                    The participant shall personally consume food prepared,
                    sold, or supplied by the winning place. Any kind of food
                    counts, including snacks, biscuits, desserts, sides, and
                    condiments. It need not be a named main. Exclude packaging
                    and inedible parts.
                  </p>
                  <p>
                    Payment by the participant is not required. Prior purchase,
                    takeaway, delivery, leftovers, and gifts shall be equally
                    valid. The Wheel demands lunch, not a receipt.
                  </p>
                </div>
                <aside
                  className="lunch-rule-example"
                  aria-label="Lunch example"
                >
                  <h4>Article IV · The Biscuit Defence</h4>
                  <p>
                    All food eaten during the lunch window counts together. A
                    biscuit from the winner followed an hour later by a salad
                    from elsewhere qualifies only if the winner’s food still
                    makes up at least half. Calling the salad a snack does not
                    change the calculation. Nomenclature shall not defeat the
                    jurisdiction of lunch.
                  </p>
                </aside>
                <details className="lunch-rule-exceptions">
                  <summary>
                    Article V · Meetings, misfortune and other exemptions
                  </summary>
                  <div>
                    <p>
                      A required work meeting, employer-directed travel or site
                      visit, or scheduled company event qualifies only if it
                      leaves no uninterrupted 30-minute meal period during the
                      normal window. The conflict must be documented or assigned
                      beforehand. Optional or deliberately arranged conflicts do
                      not qualify.
                    </p>
                    <p>
                      Finish within 60 minutes after the later of the conflict
                      ending or the result being published, and by 16:00 at the
                      latest. If several work conflicts apply, use the last one.
                    </p>
                    <p>
                      An unavoidable medical event or existing health,
                      disability, or religious accommodation gets the same
                      extension after the restriction ends. You need not
                      disclose private details. Personal errands, sleeping late,
                      and preference do not extend the window.
                    </p>
                  </div>
                </details>
                <p className="lunch-rule-note">
                  Check in after eating and before midnight in the draw’s
                  timezone. The check-in deadline does not extend the lunch
                  window. No partial reward shall be awarded. The Wheel does not
                  issue fractional absolution.
                </p>
              </section>
              <section aria-labelledby="rules-tokens">
                <h3 id="rules-tokens">Tokens and places</h3>
                <dl className="rules-values">
                  <div>
                    <dt>Check in</dt>
                    <dd>
                      <strong>
                        +{amount(economy.attendanceReward)} tokens
                      </strong>
                      , once per person after a qualifying lunch. Check in after
                      today’s draw and before midnight in the draw’s timezone.
                    </dd>
                  </div>
                  <div>
                    <dt>Boost ↑</dt>
                    <dd>
                      <strong>
                        {amount(economy.boostCost)} tokens · ×
                        {amount(economy.boostMultiplier)} weight
                      </strong>{' '}
                      per step.
                    </dd>
                  </div>
                  <div>
                    <dt>Reduce ↓</dt>
                    <dd>
                      <strong>
                        {amount(economy.reduceCost)} tokens · ×
                        {amount(economy.reduceMultiplier)} weight
                      </strong>{' '}
                      per step.
                    </dd>
                  </div>
                  <div>
                    <dt>Add place</dt>
                    <dd>
                      <strong>{amount(economy.addPlaceCost)} tokens</strong>.
                      Starts at{' '}
                      <strong>
                        ×{amount(economy.newPlaceMultiplier)} the average active
                        weight
                      </strong>
                      . Adding a previously banished name restores it at this
                      starting weight.
                    </dd>
                  </div>
                  <div>
                    <dt>Banish ×</dt>
                    <dd>
                      <strong>{amount(economy.removePlaceCost)} tokens</strong>.
                      Banishes the place immediately and refunds everyone’s
                      pending boosts, reductions and bets on it. Adding and
                      banishing are final actions.
                    </dd>
                  </div>
                </dl>
                <h4>Venue eligibility</h4>
                <p>To keep things fair and practical, a place must:</p>
                <ul>
                  <li>
                    Be within{' '}
                    <strong>
                      {preferences.maxWalkMinutes} minutes’ walk of the Dublin
                      office
                    </strong>
                    . The administrator can change the walking limit.
                  </li>
                  {preferences.venueEligibilityCriteria
                    .split(/\r?\n/)
                    .map((criterion) => criterion.trim())
                    .filter(Boolean)
                    .map((criterion) => (
                      <li key={criterion}>{criterion}</li>
                    ))}
                </ul>
                <p>
                  Your signed position is boosts or reductions, never both.
                  Boosting −2 makes it −1 and refunds the original reduction
                  price. Moving away from zero spends tokens; moving toward zero
                  refunds the original cost and reverses that step’s effect. The
                  refund arrow returns all your pending tokens on that place,
                  leaving your bet unchanged.
                </p>
                <p>
                  <strong>Boosts, reductions and bets share a cutoff.</strong>{' '}
                  {market
                    ? `For ${calendarDateLabel(market.localDate)}, changes close ${calendarDateLabel(market.cutoffLocalDate)} at ${market.cutoffLocalTime} (${market.timezone}).`
                    : `New markets close ${preferences.bettingCloseMinutes} minutes before the scheduled draw.`}{' '}
                  After the cutoff, positions lock. After the draw, influence
                  stays in the weights permanently.
                </p>
                <p>
                  You can place up to{' '}
                  <strong>
                    {preferences.maxBetsPerPlayer} bet
                    {preferences.maxBetsPerPlayer === 1 ? '' : 's'}
                  </strong>{' '}
                  on different places for each draw. Lowering the limit keeps
                  bets already placed, but blocks new bets for anyone already at
                  or above the new limit; existing bets can still be edited or
                  cancelled while betting is open.
                </p>
              </section>
              <section aria-labelledby="rules-health">
                <h3 id="rules-health">Health balance</h3>
                <p>
                  Places are rated{' '}
                  <span className="health-healthy">Healthy</span>, Balanced or{' '}
                  <span className="health-treat">Treat</span>. Choose a rating
                  when adding a place; admins can edit it.
                </p>
                <p>
                  {healthRule?.enabled ? (
                    <>
                      After a Treat place wins, active Healthy places receive{' '}
                      <strong>×{amount(healthRule.multiplier)} weight</strong>.
                      Balanced places get no bonus. Healthy or Balanced wins
                      trigger no health bonus. The configured after-win
                      multiplier still applies.
                    </>
                  ) : healthRule ? (
                    <>
                      <strong>The health bonus is currently disabled.</strong>{' '}
                      Ratings do not currently add a weight bonus. The
                      configured after-win multiplier still applies. Configured
                      health bonus: ×{amount(healthRule.multiplier)}.
                    </>
                  ) : (
                    'Current health settings are unavailable.'
                  )}
                </p>
                <p>
                  Weight multipliers change relative chances, not percentage
                  points. No tokens are spent on automatic bonuses.
                </p>
              </section>
              <section aria-labelledby="rules-betting">
                <h3 id="rules-betting">Bets and odds</h3>
                <p>
                  Choose one place and a whole-token stake for the next draw.
                  The stake is reserved immediately. Change or cancel your bet
                  before the cutoff to release the reserved tokens.
                </p>
                <p>
                  A winning bet returns{' '}
                  <strong>stake ÷ winning chance, rounded down</strong>,
                  including your stake. A losing bet loses its stake. Payout
                  uses the exact odds saved at the draw; the estimates change as
                  live odds change.
                </p>
                <p>
                  <strong>Odds</strong> are approximate fractional net odds: 4/1
                  means about 4 tokens profit for each token staked. Hover the
                  displayed odds for the exact percentage chance.
                </p>
              </section>
              <section aria-labelledby="rules-team">
                <h3 id="rules-team">Trading and activity</h3>
                <p>
                  <strong>Trade tokens</strong> transfers available tokens to
                  another active teammate, with no fee. Transfers are immediate
                  and final. Reserved tokens must be refunded or released before
                  you can trade them.
                </p>
                <p>
                  <strong>Activity</strong> shows spending, refunds, who
                  supports or opposes each place, and placed bets. Spending
                  charts show purchases before refunds; positions show the units
                  still held. Team token activity lets you inspect another
                  person’s wallet without changing your selected name.
                </p>
                <p>
                  Schedule changes refund pending influence and bets. Admin
                  weight or percentage overrides refund pending influence first.
                  Completed results and ledger history stay unchanged.
                </p>
              </section>
            </>
          )}
        </div>
      </dialog>
    </>
  )
}
