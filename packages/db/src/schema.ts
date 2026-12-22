import type { HealthBonus, HealthLevel } from '@lunch/contracts'
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

const createdAt = () =>
  timestamp('created_at', { withTimezone: true }).defaultNow().notNull()

export const participants = pgTable(
  'participants',
  {
    id: uuid().defaultRandom().primaryKey(),
    name: text().notNull(),
    active: boolean().default(true).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'participant_name_nonempty',
      sql`length(btrim(${t.name})) between 1 and 100`,
    ),
    uniqueIndex('participant_active_name')
      .on(sql`lower(btrim(${t.name}))`)
      .where(sql`${t.active}`),
  ],
)

export const suggestions = pgTable(
  'suggestions',
  {
    id: uuid().defaultRandom().primaryKey(),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => participants.id),
    title: text().notNull(),
    description: text().notNull(),
    status: text({ enum: ['open', 'approved', 'denied'] })
      .default('open')
      .notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'suggestion_title_length',
      sql`length(btrim(${t.title})) between 1 and 120`,
    ),
    check(
      'suggestion_description_length',
      sql`length(btrim(${t.description})) between 1 and 2000`,
    ),
    check(
      'suggestion_status',
      sql`${t.status} in ('open','approved','denied')`,
    ),
    index('suggestions_created').on(t.createdAt),
  ],
)

export const suggestionVotes = pgTable(
  'suggestion_votes',
  {
    id: uuid().defaultRandom().primaryKey(),
    suggestionId: uuid('suggestion_id')
      .notNull()
      .references(() => suggestions.id),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => participants.id),
    value: integer().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('suggestion_vote_once').on(t.suggestionId, t.participantId),
    check('suggestion_vote_value', sql`${t.value} in (-1,1)`),
  ],
)

export const places = pgTable(
  'places',
  {
    id: uuid().defaultRandom().primaryKey(),
    name: text().notNull(),
    active: boolean().default(true).notNull(),
    logWeight: doublePrecision('log_weight').default(0).notNull(),
    wheelColor: text('wheel_color'),
    healthLevel: text('health_level', {
      enum: ['treat', 'balanced', 'healthy'],
    })
      .default('balanced')
      .notNull(),
    addedBy: uuid('added_by').references(() => participants.id),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'place_name_nonempty',
      sql`length(btrim(${t.name})) between 1 and 100`,
    ),
    check(
      'place_health_level',
      sql`${t.healthLevel} in ('treat','balanced','healthy')`,
    ),
    check('place_wheel_color', sql`${t.wheelColor} ~ '^#[0-9A-Fa-f]{6}$'`),
    check(
      'place_weight_finite',
      sql`${t.logWeight} > '-Infinity'::float8 and ${t.logWeight} < 'Infinity'::float8`,
    ),
    uniqueIndex('place_active_name')
      .on(sql`lower(btrim(${t.name}))`)
      .where(sql`${t.active}`),
  ],
)

/** Singleton row is also the future game-wide transaction lock. */
export const settings = pgTable(
  'settings',
  {
    id: integer().primaryKey().default(1),
    timezone: text().default('Europe/Dublin').notNull(),
    setupCompleted: boolean('setup_completed').default(false).notNull(),
    spinTime: text('spin_time').default('11:30').notNull(),
    attendanceReward: integer('attendance_reward').default(10).notNull(),
    addPlaceCost: integer('add_place_cost').default(20).notNull(),
    removePlaceCost: integer('remove_place_cost').default(40).notNull(),
    boostCost: integer('boost_cost').default(5).notNull(),
    reduceCost: integer('reduce_cost').default(5).notNull(),
    boostMultiplier: doublePrecision('boost_multiplier')
      .default(1.25)
      .notNull(),
    reduceMultiplier: doublePrecision('reduce_multiplier')
      .default(0.8)
      .notNull(),
    newPlaceMultiplier: doublePrecision('new_place_multiplier')
      .default(1)
      .notNull(),
    winnerMultiplier: doublePrecision('winner_multiplier')
      .default(0.5)
      .notNull(),
    winnerChanceReductionPoints: doublePrecision(
      'winner_chance_reduction_points',
    )
      .default(0)
      .notNull(),
    autoRemoveBelowChancePercent: doublePrecision(
      'auto_remove_below_chance_percent',
    )
      .default(0)
      .notNull(),
    removeWinnerBelowChancePercent: doublePrecision(
      'remove_winner_below_chance_percent',
    )
      .default(0)
      .notNull(),
    maxBetsPerPlayer: integer('max_bets_per_player').default(1).notNull(),
    healthBonusEnabled: boolean('health_bonus_enabled').default(true).notNull(),
    healthBonusMultiplier: doublePrecision('health_bonus_multiplier')
      .default(1.25)
      .notNull(),
    postDrawDelayMinutes: integer('post_draw_delay_minutes')
      .default(0)
      .notNull(),
    wheelSpinSeconds: integer('wheel_spin_seconds').default(20).notNull(),
    wheelSwitchTime: text('wheel_switch_time').default('15:00').notNull(),
    checkInPledge: text('check_in_pledge')
      .default('I pledge that I actually obeyed the wheel')
      .notNull(),
    bettingCloseMinutes: integer('betting_close_minutes').default(10).notNull(),
    maxWalkMinutes: integer('max_walk_minutes').default(10).notNull(),
    venueEligibilityCriteria: text('venue_eligibility_criteria')
      .default(
        'Must serve food\nMust offer a takeaway option\nMust be open during lunchtime',
      )
      .notNull(),
    weekdays: integer().array().default(sql`ARRAY[1,2,3,4,5]`).notNull(),
    skipDrawDate: date('skip_draw_date'),
    pauseStartDate: date('pause_start_date'),
    resumeDate: date('resume_date'),
  },
  (t) => [
    check(
      'settings_draw_pause',
      sql`(${t.pauseStartDate} is null and ${t.resumeDate} is null) or (${t.pauseStartDate} is not null and ${t.resumeDate} is not null and ${t.pauseStartDate} < ${t.resumeDate})`,
    ),
    check(
      'settings_health_bonus_multiplier',
      sql`${t.healthBonusMultiplier} > 1 and ${t.healthBonusMultiplier} <= 100`,
    ),
    check(
      'settings_wheel_spin_seconds',
      sql`${t.wheelSpinSeconds} between 5 and 60`,
    ),
    check(
      'settings_post_draw_delay_minutes',
      sql`${t.postDrawDelayMinutes} between 0 and 1440`,
    ),
    check('settings_singleton', sql`${t.id} = 1`),
    check(
      'settings_max_bets_per_player',
      sql`${t.maxBetsPerPlayer} between 1 and 100`,
    ),
    check(
      'settings_token_amounts',
      sql`${t.attendanceReward} > 0 and ${t.addPlaceCost} > 0 and ${t.removePlaceCost} > 0 and ${t.boostCost} > 0 and ${t.reduceCost} > 0`,
    ),
    check(
      'settings_boost_multiplier',
      sql`${t.boostMultiplier} > 1 and ${t.boostMultiplier} <= 100`,
    ),
    check(
      'settings_reduce_multiplier',
      sql`${t.reduceMultiplier} >= 0.01 and ${t.reduceMultiplier} < 1`,
    ),
    check(
      'settings_new_place_multiplier',
      sql`${t.newPlaceMultiplier} >= 0.01 and ${t.newPlaceMultiplier} <= 100`,
    ),
    check(
      'settings_winner_multiplier',
      sql`${t.winnerMultiplier} >= 0 and ${t.winnerMultiplier} <= 1`,
    ),
    check(
      'settings_winner_chance_reduction_points',
      sql`${t.winnerChanceReductionPoints} >= 0 and ${t.winnerChanceReductionPoints} <= 100`,
    ),
    check(
      'settings_auto_remove_below_chance_percent',
      sql`${t.autoRemoveBelowChancePercent} >= 0 and ${t.autoRemoveBelowChancePercent} <= 100`,
    ),
    check(
      'settings_remove_winner_below_chance_percent',
      sql`${t.removeWinnerBelowChancePercent} >= 0 and ${t.removeWinnerBelowChancePercent} <= 100`,
    ),
    check(
      'settings_wheel_switch_time',
      sql`${t.wheelSwitchTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
    check(
      'settings_check_in_pledge',
      sql`length(btrim(${t.checkInPledge})) between 1 and 500`,
    ),
    check(
      'settings_betting_close_minutes',
      sql`${t.bettingCloseMinutes} between 0 and 1440`,
    ),
    check(
      'settings_max_walk_minutes',
      sql`${t.maxWalkMinutes} between 1 and 120`,
    ),
    check(
      'settings_time',
      sql`${t.spinTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
    check(
      'settings_weekdays',
      sql`cardinality(${t.weekdays}) between 1 and 7 and ${t.weekdays} <@ ARRAY[1,2,3,4,5,6,7]`,
    ),
  ],
)

export type DrawSnapshot = {
  placeId: string
  name: string
  logWeight: number
  probability: number
  healthLevel?: HealthLevel
  wheelColor?: string | null
  postDrawProbability?: number
  removedAfterDraw?: boolean
}[]
export const draws = pgTable(
  'draws',
  {
    id: uuid().defaultRandom().primaryKey(),
    localDate: date('local_date').notNull().unique(),
    timezone: text().notNull(),
    placeId: uuid('place_id')
      .notNull()
      .references(() => places.id),
    placeName: text('place_name').notNull(),
    snapshot: jsonb().$type<DrawSnapshot>().notNull(),
    healthBonus: jsonb('health_bonus').$type<HealthBonus>(),
    spinDurationMs: integer('spin_duration_ms'),
    spinStartsAt: timestamp('spin_starts_at', { withTimezone: true }),
    sample: doublePrecision().notNull(),
    drawnAt: timestamp('drawn_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    check(
      'draw_spin_duration',
      sql`${t.spinDurationMs} is null or ${t.spinDurationMs} between 5000 and 60000`,
    ),
    check('draw_sample_range', sql`${t.sample} >= 0 and ${t.sample} < 1`),
  ],
)

export const attendance = pgTable(
  'attendance',
  {
    id: uuid().defaultRandom().primaryKey(),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => participants.id),
    drawId: uuid('draw_id')
      .notNull()
      .references(() => draws.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('attendance_once').on(t.participantId, t.drawId)],
)

/** Management actions snapshot their description and target spin alongside the mutation. */
export const wheelEvents = pgTable(
  'wheel_events',
  {
    id: uuid().defaultRandom().primaryKey(),
    kind: text({
      enum: [
        'place-added',
        'place-updated',
        'odds-changed',
        'spin-skipped',
        'skip-cancelled',
        'schedule-changed',
        'rules-changed',
      ],
    }).notNull(),
    drawLocalDate: date('draw_local_date').notNull(),
    placeId: uuid('place_id'),
    placeName: text('place_name'),
    description: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'wheel_event_kind',
      sql`${t.kind} in ('place-added','place-updated','odds-changed','spin-skipped','skip-cancelled','schedule-changed','rules-changed')`,
    ),
    index('wheel_event_draw_date').on(t.drawLocalDate, t.createdAt),
    index('wheel_event_created').on(t.createdAt),
  ],
)

export const bettingMarkets = pgTable(
  'betting_markets',
  {
    id: uuid().defaultRandom().primaryKey(),
    localDate: date('local_date').notNull(),
    timezone: text().notNull(),
    scheduledTime: text('scheduled_time').notNull(),
    cutoffMinutes: integer('cutoff_minutes').notNull(),
    status: text({ enum: ['open', 'settled', 'void'] })
      .default('open')
      .notNull(),
    drawId: uuid('draw_id').references(() => draws.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('betting_market_open_date')
      .on(t.localDate)
      .where(sql`${t.status} = 'open'`),
    check(
      'betting_market_status',
      sql`${t.status} in ('open','settled','void')`,
    ),
    check('betting_market_cutoff', sql`${t.cutoffMinutes} between 0 and 1440`),
    check(
      'betting_market_time',
      sql`${t.scheduledTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
  ],
)

export const bets = pgTable(
  'bets',
  {
    id: uuid().defaultRandom().primaryKey(),
    marketId: uuid('market_id')
      .notNull()
      .references(() => bettingMarkets.id),
    localDate: date('local_date').notNull(),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => participants.id),
    placeId: uuid('place_id')
      .notNull()
      .references(() => places.id),
    placeName: text('place_name').notNull(),
    stake: integer().notNull(),
    status: text({ enum: ['open', 'won', 'lost', 'cancelled', 'refunded'] })
      .default('open')
      .notNull(),
    payout: integer(),
    probability: doublePrecision(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    settledAt: timestamp('settled_at', { withTimezone: true }),
  },
  (t) => [
    index('bet_participant_market').on(t.marketId, t.participantId),
    check(
      'bet_status',
      sql`${t.status} in ('open','won','lost','cancelled','refunded')`,
    ),
    index('bet_participant_recent').on(t.participantId, t.updatedAt),
    index('bet_place_open').on(t.placeId).where(sql`${t.status} = 'open'`),
    check('bet_stake_positive', sql`${t.stake} between 1 and 2147483647`),
    check(
      'bet_payout_valid',
      sql`${t.payout} is null or ${t.payout} between 0 and 2147483647`,
    ),
    check(
      'bet_probability_valid',
      sql`${t.probability} is null or ${t.probability} between 0 and 1`,
    ),
  ],
)

/** Own idempotency namespace: edits may move a stake without a ledger delta. */
export const betRequests = pgTable(
  'bet_requests',
  {
    id: uuid().defaultRandom().primaryKey(),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => participants.id),
    idempotencyKey: text('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    response: jsonb().$type<unknown>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('bet_request_once').on(t.participantId, t.idempotencyKey),
  ],
)

/** Authoritative balance is SUM(delta); never rewrite ledger history. */
export const tokenLedger = pgTable(
  'token_ledger',
  {
    id: uuid().defaultRandom().primaryKey(),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => participants.id),
    delta: integer().notNull(),
    kind: text({
      enum: [
        'attendance',
        'boost',
        'reduce',
        'boost-refund',
        'reduce-refund',
        'add-place',
        'remove-place',
        'correction',
        'bet-stake',
        'bet-release',
        'bet-payout',
        'transfer-sent',
        'transfer-received',
      ],
    }).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    response: jsonb().$type<unknown>(),
    attendanceId: uuid('attendance_id').references(() => attendance.id),
    placeId: uuid('place_id').references(() => places.id),
    betId: uuid('bet_id').references(() => bets.id),
    influenceMarketId: uuid('influence_market_id').references(
      () => bettingMarkets.id,
    ),
    transferId: uuid('transfer_id'),
    counterpartyId: uuid('counterparty_id').references(() => participants.id),
    reason: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('ledger_request_once').on(t.participantId, t.idempotencyKey),
    uniqueIndex('ledger_transfer_direction').on(t.transferId, t.kind),
    check(
      'ledger_transfer_valid',
      sql`(${t.kind} in ('transfer-sent','transfer-received') and ${t.transferId} is not null and ${t.counterpartyId} is not null and ${t.counterpartyId} <> ${t.participantId} and ((${t.kind} = 'transfer-sent' and ${t.delta} < 0) or (${t.kind} = 'transfer-received' and ${t.delta} > 0))) or (${t.kind} not in ('transfer-sent','transfer-received') and ${t.transferId} is null and ${t.counterpartyId} is null)`,
    ),
    uniqueIndex('ledger_attendance_once').on(t.attendanceId),
    index('ledger_balance').on(t.participantId),
    check('ledger_nonzero', sql`${t.delta} <> 0`),
    check(
      'ledger_kind',
      sql`${t.kind} in ('attendance','boost','reduce','boost-refund','reduce-refund','add-place','remove-place','correction','bet-stake','bet-release','bet-payout','transfer-sent','transfer-received')`,
    ),
    check(
      'correction_reason',
      sql`${t.kind} <> 'correction' or length(btrim(${t.reason})) > 0 and ${t.reason} is not null`,
    ),
  ],
)

/** One refundable unit, preserving its original price and logarithmic effect. */
export const influenceLots = pgTable(
  'influence_lots',
  {
    id: uuid().defaultRandom().primaryKey(),
    marketId: uuid('market_id')
      .notNull()
      .references(() => bettingMarkets.id),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => participants.id),
    placeId: uuid('place_id')
      .notNull()
      .references(() => places.id),
    action: text({ enum: ['boost', 'reduce'] }).notNull(),
    tokenCost: integer('token_cost').notNull(),
    logMultiplier: doublePrecision('log_multiplier').notNull(),
    purchaseLedgerId: uuid('purchase_ledger_id')
      .notNull()
      .references(() => tokenLedger.id),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('influence_purchase_once').on(t.purchaseLedgerId),
    index('influence_market_positions')
      .on(t.marketId, t.placeId, t.participantId)
      .where(sql`${t.withdrawnAt} is null`),
    check('influence_action', sql`${t.action} in ('boost','reduce')`),
    check('influence_cost', sql`${t.tokenCost} between 1 and 2147483647`),
    check(
      'influence_multiplier',
      sql`(${t.action} = 'boost' and ${t.logMultiplier} > 0 and ${t.logMultiplier} <= ln(100.0)) or (${t.action} = 'reduce' and ${t.logMultiplier} < 0 and ${t.logMultiplier} >= ln(0.01))`,
    ),
  ],
)

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: uuid().defaultRandom().primaryKey(),
  participantId: uuid('participant_id')
    .notNull()
    .references(() => participants.id),
  endpoint: text().notNull().unique(),
  p256dh: text().notNull(),
  auth: text().notNull(),
  active: boolean().default(true).notNull(),
  createdAt: createdAt(),
})

export const notificationOutbox = pgTable(
  'notification_outbox',
  {
    id: uuid().defaultRandom().primaryKey(),
    eventKey: text('event_key').notNull(),
    drawId: uuid('draw_id').references(() => draws.id),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => pushSubscriptions.id),
    payload: jsonb()
      .$type<{ title: string; body: string; tag?: string; drawId?: string }>()
      .notNull(),
    attempts: integer().default(0).notNull(),
    availableAt: timestamp('available_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    leaseToken: uuid('lease_token'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('notification_once').on(t.eventKey, t.subscriptionId),
    index('notification_due').on(t.availableAt).where(sql`${t.sentAt} is null`),
  ],
)
