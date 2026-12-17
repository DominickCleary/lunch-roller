'use client'

import type {
  DailyActivityResponse,
  TokenActivityEntry,
  TokenOverviewResponse,
} from '@lunch/contracts'
import { dailyActivityResponse, tokenOverviewResponse } from '@lunch/contracts'
import { useEffect, useMemo, useState } from 'react'
import './daily-activity.css'
import { approximateOdds } from '../lib/odds'
import { DrawPositions } from './draw-positions'

type ActivityResult = {
  key: string
  data?: DailyActivityResponse
  error?: string
  refreshing: boolean
}

export function TokenOverview({ participantId }: { participantId: string }) {
  const [data, setData] = useState<TokenOverviewResponse | null>(null)
  const [error, setError] = useState('')
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    void retryCount
    if (!participantId) return
    const controller = new AbortController()
    const refresh = async () => {
      try {
        const response = await fetch('/api/v1/token-overview', {
          headers: { 'X-Participant-Id': participantId },
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!response.ok) throw new Error('Could not load token overview.')
        const next = tokenOverviewResponse.parse(await response.json())
        if (!controller.signal.aborted) {
          setData(next)
          setError('')
        }
      } catch (caught) {
        if (!controller.signal.aborted)
          setError(
            caught instanceof Error
              ? caught.message
              : 'Could not load token overview.',
          )
      }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 30_000)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [participantId, retryCount])

  return (
    <section
      className="activity-panel token-overview"
      aria-label="Token overview"
      aria-busy={!data && !error}
    >
      <div className="activity-panel-heading">
        <div>
          <h3>Token standings</h3>
          <p>
            Ranked by total tokens · uncommitted tokens are available to spend
            {data
              ? ` · Spin dated ${data.spinLocalDate} (${data.timezone})`
              : ''}
          </p>
          <p className="token-overview-key">
            <span>
              <strong>Total</strong> includes tokens reserved for open bets and
              pending influence.
            </span>
            <span>
              <strong>Uncommitted</strong> is available to spend.
            </span>
            <span>
              <strong>Today</strong> is net change since midnight;{' '}
              <strong>This spin</strong> includes actions for the displayed spin
              date.
            </span>
          </p>
        </div>
        <span className="activity-live-indicator">Live · 30 sec</span>
      </div>
      {error && (
        <div className="activity-error" role="alert">
          <span>
            {error}
            {data ? ' Showing the last successful update.' : ''}
          </span>
          {!data && (
            <button
              className="button button-light"
              type="button"
              onClick={() => setRetryCount((value) => value + 1)}
            >
              Retry
            </button>
          )}
        </div>
      )}
      {!data ? (
        <p className="activity-loading" role="status">
          {error
            ? 'Token overview is unavailable.'
            : 'Loading token standings…'}
        </p>
      ) : (
        <div
          className="token-overview-table-wrap"
          role="region"
          aria-label="Token standings table"
          tabIndex={0}
        >
          <table className="token-overview-table">
            <caption className="visually-hidden">
              Token standings by total balance. On small screens, scroll
              horizontally to view today and this spin.
            </caption>
            <thead>
              <tr>
                <th scope="col" title="Equal totals share the same rank.">
                  Rank
                </th>
                <th scope="col">Member</th>
                <th
                  scope="col"
                  title="Includes tokens reserved in open bets and pending influence."
                >
                  Total
                </th>
                <th scope="col" title="Tokens currently available to spend.">
                  Uncommitted
                </th>
                <th scope="col" title="Net change since local midnight.">
                  Today
                </th>
                <th
                  scope="col"
                  title="Net token actions attributed to this spin date."
                >
                  This spin
                </th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={row.participantId}>
                  <th scope="row" className="token-overview-rank">
                    {row.rank}
                  </th>
                  <td>{row.participantName}</td>
                  <td className="token-overview-balance">
                    {tokenCount(row.totalBalance)}
                  </td>
                  <td>{tokenCount(row.balance)}</td>
                  <td>
                    <span
                      role="img"
                      className={`token-overview-change ${row.todayDelta > 0 ? 'positive' : row.todayDelta < 0 ? 'negative' : 'neutral'}`}
                      aria-label={
                        row.todayDelta > 0
                          ? `Gained ${tokenCount(row.todayDelta)} tokens today`
                          : row.todayDelta < 0
                            ? `Lost ${tokenCount(Math.abs(row.todayDelta))} tokens today`
                            : 'No net token change today'
                      }
                    >
                      {row.todayDelta > 0
                        ? `↑ +${tokenCount(row.todayDelta)}`
                        : row.todayDelta < 0
                          ? `↓ −${tokenCount(Math.abs(row.todayDelta))}`
                          : '—'}
                    </span>
                  </td>
                  <td>
                    <span
                      role="img"
                      className={`token-overview-change ${row.spinDelta > 0 ? 'positive' : row.spinDelta < 0 ? 'negative' : 'neutral'}`}
                      aria-label={
                        row.spinDelta > 0
                          ? `Gained ${tokenCount(row.spinDelta)} tokens for this spin`
                          : row.spinDelta < 0
                            ? `Lost ${tokenCount(Math.abs(row.spinDelta))} tokens for this spin`
                            : 'No net token change for this spin'
                      }
                    >
                      {row.spinDelta > 0
                        ? `↑ +${tokenCount(row.spinDelta)}`
                        : row.spinDelta < 0
                          ? `↓ −${tokenCount(Math.abs(row.spinDelta))}`
                          : '—'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.rows.length === 0 && (
            <p className="activity-empty">No active members yet.</p>
          )}
        </div>
      )}
    </section>
  )
}

type ActionEntry = DailyActivityResponse['entries'][number]
const emptyEntries: ActionEntry[] = []

type FeedEvent =
  | {
      id: string
      type: 'token'
      createdAt: string
      entry: ActionEntry
      count: number
      oldestAt: string
      placeId: string | null
      placeName: string | null
    }
  | {
      id: string
      type: 'draw'
      createdAt: string
      draw: NonNullable<DailyActivityResponse['draws']>[number]
      placeId: string
      placeName: string
    }
  | {
      id: string
      type: 'bet'
      createdAt: string
      action: NonNullable<DailyActivityResponse['betActions']>[number]
      ledger: ActionEntry | null
      placeId: string
      placeName: string
    }
  | {
      id: string
      type: 'health'
      createdAt: string
      bonus: NonNullable<DailyActivityResponse['healthBonuses']>[number]
      placeId: string
      placeName: string
    }
  | {
      id: string
      type: 'wheel'
      createdAt: string
      event: NonNullable<DailyActivityResponse['wheelEvents']>[number]
      placeId: string | null
      placeName: string | null
    }

function buildActivityFeed(
  data: DailyActivityResponse | undefined,
): FeedEvent[] {
  if (!data) return []
  const entries = data.entries ?? emptyEntries
  const matchedBetLedgerIds = new Set<string>()
  const bets: FeedEvent[] = (data.betActions ?? []).map((action) => {
    const ledger = entries.find(
      (entry) =>
        !matchedBetLedgerIds.has(entry.id) &&
        entry.betId === action.bet.id &&
        entry.createdAt === action.createdAt &&
        ['bet-stake', 'bet-release', 'bet-payout'].includes(entry.kind),
    )
    if (ledger) matchedBetLedgerIds.add(ledger.id)
    return {
      id: action.id,
      type: 'bet',
      createdAt: action.createdAt,
      action,
      ledger: ledger ?? null,
      placeId: action.bet.placeId,
      placeName: action.bet.placeName,
    }
  })
  const tokens: FeedEvent[] = entries
    .filter((entry) => !matchedBetLedgerIds.has(entry.id))
    .map((entry) => ({
      id: entry.id,
      type: 'token',
      createdAt: entry.createdAt,
      entry,
      count: 1,
      oldestAt: entry.createdAt,
      placeId: entry.placeId ?? entry.attendancePlaceId ?? null,
      placeName: entry.placeName ?? entry.attendancePlaceName ?? null,
    }))
  const draws: FeedEvent[] = (data.draws ?? []).map((draw) => ({
    id: draw.id,
    type: 'draw',
    createdAt: draw.drawnAt,
    draw,
    placeId: draw.placeId,
    placeName: draw.placeName,
  }))
  const health: FeedEvent[] = (data.healthBonuses ?? []).map((bonus) => {
    const draw = data.draws?.find((item) => item.id === bonus.drawId)
    return {
      id: bonus.drawId,
      type: 'health',
      createdAt: bonus.drawnAt,
      bonus,
      placeId: draw?.placeId ?? '',
      placeName: bonus.placeName,
    }
  })
  const wheel: FeedEvent[] = (data.wheelEvents ?? []).map((event) => ({
    id: event.id,
    type: 'wheel',
    createdAt: event.createdAt,
    event,
    placeId: event.placeId,
    placeName: event.placeName,
  }))
  const timeline = [...tokens, ...draws, ...bets, ...health, ...wheel].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt),
  )
  const groups: FeedEvent[] = []
  for (const event of timeline) {
    const previous = groups.at(-1)
    if (event.type !== 'token' || previous?.type !== 'token') {
      groups.push(event)
      continue
    }
    const { entry } = event
    if (
      ['boost', 'reduce', 'boost-refund', 'reduce-refund'].includes(
        entry.kind,
      ) &&
      previous.entry.kind === entry.kind &&
      previous.entry.participantId === entry.participantId &&
      previous.entry.placeId === entry.placeId &&
      previous.entry.reason === entry.reason &&
      previous.entry.influenceLocalDate === entry.influenceLocalDate &&
      previous.entry.inferredDrawLocalDate === entry.inferredDrawLocalDate &&
      previous.entry.betId === entry.betId
    ) {
      previous.entry = {
        ...previous.entry,
        delta: previous.entry.delta + entry.delta,
      }
      previous.count += 1
      previous.oldestAt = entry.createdAt
    } else {
      groups.push(event)
    }
  }
  return groups
}

function isHistoricalInfluence(entry: ActionEntry) {
  return (
    (entry.kind === 'boost' || entry.kind === 'reduce') &&
    !entry.influenceLocalDate &&
    !entry.betId
  )
}

function influenceDelta(entry: ActionEntry, action: 'boost' | 'reduce') {
  if (entry.kind === action) return Math.abs(entry.delta)
  if (entry.kind === `${action}-refund`) return -Math.abs(entry.delta)
  return 0
}

const actionLabel: Record<string, string> = {
  'transfer-sent': 'Sent tokens',
  'transfer-received': 'Received tokens',
  attendance: 'Check-in reward',
  boost: 'Boosted',
  reduce: 'Anti-boosted',
  'boost-refund': 'Withdrew a boost',
  'reduce-refund': 'Withdrew a reduction',
  'add-place': 'Added a restaurant',
  'remove-place': 'Banished a restaurant',
  correction: 'Balance correction',
  'bet-stake': 'Reserved a bet',
  'bet-release': 'Bet stake returned',
  'bet-payout': 'Winning payout',
}

const tokenCount = (value: number) =>
  new Intl.NumberFormat('en-GB').format(value)

function dateLabel(date: string) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`))
}

function kindTitle(entry: TokenActivityEntry) {
  return actionLabel[entry.kind] ?? entry.kind.replaceAll('-', ' ')
}

function ActivityTrend({
  entries,
  timezone,
}: {
  entries: ActionEntry[]
  timezone: string
}) {
  const purchases = entries
    .filter((entry) =>
      ['boost', 'reduce', 'boost-refund', 'reduce-refund'].includes(entry.kind),
    )
    .slice()
    .sort(
      (a, b) =>
        a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    )
  if (!purchases.length)
    return (
      <p className="activity-empty">
        No influence purchases for this selection.
      </p>
    )
  const start = new Date(purchases[0]?.createdAt ?? Date.now()).getTime()
  const end = Math.max(
    start + 60_000,
    new Date(purchases.at(-1)?.createdAt ?? start).getTime(),
  )
  let minimum = 0
  let maximum = 0
  let boost = 0
  let reduce = 0
  const points = [{ id: 'start', boost, reduce, time: start }]
  for (const entry of purchases) {
    boost += influenceDelta(entry, 'boost')
    reduce += influenceDelta(entry, 'reduce')
    minimum = Math.min(minimum, boost, reduce)
    maximum = Math.max(maximum, boost, reduce)
    points.push({
      id: entry.id,
      boost,
      reduce,
      time: new Date(entry.createdAt).getTime(),
    })
  }
  const timestamp = (time: number) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(time))
  const range = Math.max(1, maximum - minimum)
  const ticks = new Set([0])
  for (let step = 0; step <= 3; step++)
    ticks.add(Math.round(minimum + (range * step) / 3))
  const x = (time: number) => 54 + ((time - start) / (end - start)) * 620
  const y = (value: number) => 174 - ((value - minimum) / range) * 142
  const path = (key: 'boost' | 'reduce') =>
    `${points
      .map((point, index) =>
        index
          ? `H ${x(point.time)} V ${y(point[key])}`
          : `M ${x(point.time)} ${y(point[key])}`,
      )
      .join(' ')} H 674`

  return (
    <div className="activity-chart-scroll">
      <svg
        className="activity-trend-chart"
        viewBox="0 0 700 224"
        role="img"
        aria-labelledby="trend-title trend-desc"
      >
        <title id="trend-title">
          Net boost and anti-boost tokens after refunds
        </title>
        <desc id="trend-desc">
          The lines show net influence tokens after refunds in timestamp order
          for this selection. They describe token actions, not restaurant odds
          or outstanding positions.
        </desc>
        {Array.from(ticks, (value) => {
          const yPosition = y(value)
          return (
            <g key={value} className="activity-gridline">
              <line x1="54" x2="674" y1={yPosition} y2={yPosition} />
              <text x="46" y={yPosition + 4} textAnchor="end">
                {tokenCount(value)}
              </text>
            </g>
          )
        })}
        <text
          className="activity-axis-title"
          transform="translate(14 104) rotate(-90)"
          textAnchor="middle"
        >
          Net tokens spent
        </text>
        {[0, 1, 2, 3, 4].map((step) => (
          <g key={step} className="activity-axis-label">
            <line
              x1={x(start + ((end - start) * step) / 4)}
              x2={x(start + ((end - start) * step) / 4)}
              y1="32"
              y2="176"
            />
            <text
              x={x(start + ((end - start) * step) / 4)}
              y="198"
              textAnchor={step === 0 ? 'start' : step === 4 ? 'end' : 'middle'}
            >
              {timestamp(start + ((end - start) * step) / 4)}
            </text>
          </g>
        ))}
        <path d={path('boost')} className="trend-boost-line" />
        <path d={path('reduce')} className="trend-reduce-line" />
      </svg>
      <p className="activity-chart-note">
        Net tokens committed · workplace local time · refunds reduce the
        corresponding influence total
      </p>
      <div className="activity-trend-legend" aria-hidden="true">
        <span>
          <i className="legend-boost" />
          Boosted
        </span>
        <span>
          <i className="legend-reduce" />
          Anti-boosted
        </span>
      </div>
      <table className="visually-hidden">
        <caption>
          Net boost and anti-boost tokens after each purchase or refund
        </caption>
        <thead>
          <tr>
            <th>Action time</th>
            <th>Boosted tokens</th>
            <th>Anti-boosted tokens</th>
          </tr>
        </thead>
        <tbody>
          {points.slice(1).map((point) => (
            <tr key={point.id}>
              <th>{timestamp(point.time)}</th>
              <td>{point.boost}</td>
              <td>{point.reduce}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function formatInstant(instant: string, timezone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    day: '2-digit',
    month: 'short',
    timeZoneName: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(instant))
}

function formatBetStatus(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1)
}

export function DailyActivity({
  participantId,
  localDate,
  nextDrawDate,
}: {
  participantId: string
  localDate: string
  nextDrawDate: string
}) {
  const [selectedDate, setSelectedDate] = useState(nextDrawDate)
  const [result, setResult] = useState<ActivityResult | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const [personFilter, setPersonFilter] = useState('all')
  const [placeFilter, setPlaceFilter] = useState('all')
  const [eventFilter, setEventFilter] = useState('all')
  const [scope, setScope] = useState<'day' | 'draw'>('draw')
  const requestKey = `${participantId}:${scope}:${selectedDate}`

  useEffect(() => {
    if (scope === 'draw') setSelectedDate(nextDrawDate)
  }, [nextDrawDate, scope])

  useEffect(() => {
    if (!participantId || !selectedDate) return
    const controller = new AbortController()
    let requestSequence = 0
    const refresh = async () => {
      const sequence = ++requestSequence
      setResult((previous) =>
        previous?.key === requestKey
          ? { ...previous, refreshing: true, error: undefined }
          : { key: requestKey, refreshing: true },
      )
      try {
        const loadDay = async (date: string) => {
          const response = await fetch(
            `/api/v1/activity?date=${encodeURIComponent(date)}&scope=${scope}`,
            {
              headers: { 'X-Participant-Id': participantId },
              cache: 'no-store',
              signal: controller.signal,
            },
          )
          if (!response.ok)
            throw new Error(
              response.status === 403 || response.status === 404
                ? 'Your selected name is no longer available. Choose an active name and try again.'
                : 'Could not load daily activity. Check your connection and retry.',
            )
          const data = dailyActivityResponse.parse(await response.json())
          if (data.localDate !== date)
            throw new Error(
              'The server returned a different day. Please retry.',
            )
          return data
        }
        const data = await loadDay(selectedDate)
        if (!controller.signal.aborted && sequence === requestSequence)
          setResult({
            key: requestKey,
            data,
            refreshing: false,
          })
      } catch (error) {
        if (controller.signal.aborted || sequence !== requestSequence) return
        setResult((previous) =>
          previous?.key === requestKey
            ? {
                ...previous,
                refreshing: false,
                error:
                  error instanceof Error
                    ? error.message
                    : 'Could not load daily activity.',
              }
            : {
                key: requestKey,
                refreshing: false,
                error:
                  error instanceof Error
                    ? error.message
                    : 'Could not load daily activity.',
              },
        )
      }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 30_000)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [participantId, requestKey, retryCount, scope, selectedDate])

  const current = result?.key === requestKey ? result : null
  const data = current?.data
  const timezone = data?.timezone ?? 'UTC'
  const entries = data?.entries ?? emptyEntries
  const hasHistoricalInfluence = entries.some(isHistoricalInfluence)
  const boosts = entries.reduce(
    (sum, entry) => sum + influenceDelta(entry, 'boost'),
    0,
  )
  const reduces = entries.reduce(
    (sum, entry) => sum + influenceDelta(entry, 'reduce'),
    0,
  )
  const people = useMemo(
    () =>
      [
        ...new Map([
          ...entries.map(
            (entry) => [entry.participantId, entry.participantName] as const,
          ),
          ...(data?.betActions ?? []).map(
            (action) => [action.participantId, action.participantName] as const,
          ),
          ...(data?.bets ?? []).map(
            (bet) => [bet.participantId, bet.participantName] as const,
          ),
        ]).entries(),
      ].sort((a, b) => a[1].localeCompare(b[1])),
    [entries, data?.betActions, data?.bets],
  )
  const places = useMemo(
    () =>
      [
        ...new Map([
          ...entries.flatMap((entry) => {
            const placeId = entry.placeId ?? entry.attendancePlaceId
            if (!placeId) return []
            return [
              [
                placeId,
                entry.placeName ??
                  entry.attendancePlaceName ??
                  'Archived restaurant',
              ] as const,
            ]
          }),
          ...(data?.bets ?? []).map(
            (bet) => [bet.placeId, bet.placeName] as const,
          ),
          ...(data?.betActions ?? []).map(
            (action) => [action.bet.placeId, action.bet.placeName] as const,
          ),
          ...(data?.draws ?? []).flatMap((draw) =>
            draw.snapshot.map((place) => [place.placeId, place.name] as const),
          ),
          ...(data?.wheelEvents ?? []).flatMap((event) =>
            event.placeId && event.placeName
              ? [[event.placeId, event.placeName] as const]
              : [],
          ),
        ]).entries(),
      ].sort((a, b) => a[1].localeCompare(b[1])),
    [entries, data?.bets, data?.betActions, data?.draws, data?.wheelEvents],
  )
  const activityEvents = buildActivityFeed(data)
  const filteredEvents = activityEvents.filter((event) => {
    const matchesPerson =
      personFilter === 'all' ||
      (event.type === 'token' && event.entry.participantId === personFilter) ||
      (event.type === 'bet' && event.action.participantId === personFilter)
    const matchesPlace =
      placeFilter === 'all' ||
      event.placeId === placeFilter ||
      (event.type === 'health' &&
        event.bonus.bonus.places.some(
          (place) => place.placeId === placeFilter,
        )) ||
      (event.type === 'draw' &&
        event.draw.snapshot.some((place) => place.placeId === placeFilter))
    const matchesType =
      eventFilter === 'all' ||
      (eventFilter === 'wallet' &&
        (event.type === 'token' || (event.type === 'bet' && event.ledger))) ||
      (eventFilter === 'bets' && event.type === 'bet') ||
      (eventFilter === 'draw' && event.type === 'draw') ||
      (eventFilter === 'wheel' && event.type === 'wheel') ||
      (eventFilter === 'health' && event.type === 'health')
    return matchesPerson && matchesPlace && matchesType
  })
  const activityEventCount = filteredEvents.reduce(
    (count, event) => count + (event.type === 'token' ? event.count : 1),
    0,
  )
  const activityEventTotal = activityEvents.reduce(
    (count, event) => count + (event.type === 'token' ? event.count : 1),
    0,
  )
  const tokensReceived = entries.reduce(
    (sum, entry) => sum + Math.max(0, entry.delta),
    0,
  )
  const tokensDebited = entries.reduce(
    (sum, entry) => sum + Math.max(0, -entry.delta),
    0,
  )
  const walletChange = tokensReceived - tokensDebited
  const totalsByKind = new Map<string, number>()
  for (const entry of entries)
    totalsByKind.set(
      entry.kind,
      (totalsByKind.get(entry.kind) ?? 0) + entry.delta,
    )
  const movementGroups = [
    ['Check-in rewards', ['attendance']],
    ['Bet stakes', ['bet-stake']],
    ['Released stakes', ['bet-release']],
    ['Winning payouts', ['bet-payout']],
    ['Influence paid', ['boost', 'reduce']],
    ['Influence refunds', ['boost-refund', 'reduce-refund']],
    ['Restaurant purchases', ['add-place', 'remove-place']],
    ['Transfers sent', ['transfer-sent']],
    ['Balance corrections', ['correction']],
  ] as const
  const drawDateLabel = data ? dateLabel(selectedDate) : selectedDate

  return (
    <section
      className="daily-activity"
      aria-label={
        scope === 'draw' ? 'Spin token activity' : 'Calendar token activity'
      }
      aria-busy={!current || current.refreshing}
    >
      <header className="daily-activity-header">
        <div>
          <p className="activity-eyebrow">Lunch roll activity</p>
          <h2>
            {scope === 'draw' ? 'Activity for spin dated' : 'Activity on'}{' '}
            {drawDateLabel}
          </h2>
          <p className="activity-date-caption">{data ? timezone : ''}</p>
        </div>
        <div className="activity-date-controls">
          <div
            className="activity-scope-switch"
            role="group"
            aria-label="Activity date view"
          >
            <button
              type="button"
              aria-pressed={scope === 'draw'}
              onClick={() => setScope('draw')}
            >
              Spin activity
            </button>
            <button
              type="button"
              aria-pressed={scope === 'day'}
              onClick={() => {
                if (scope === 'draw' && selectedDate === nextDrawDate)
                  setSelectedDate(localDate)
                setScope('day')
                setPersonFilter('all')
                setPlaceFilter('all')
                setEventFilter('all')
              }}
            >
              Calendar day
            </button>
          </div>
          <label htmlFor="activity-date">
            {scope === 'draw' ? 'Spin date' : 'Calendar date'}
          </label>
          <input
            id="activity-date"
            type="date"
            value={selectedDate}
            onChange={(event) => {
              setSelectedDate(event.target.value)
              setPersonFilter('all')
              setPlaceFilter('all')
            }}
          />
          <div className="activity-date-shortcuts">
            <button
              type="button"
              className={selectedDate === localDate ? 'selected' : ''}
              aria-pressed={selectedDate === localDate}
              onClick={() => {
                setSelectedDate(localDate)
                setPersonFilter('all')
                setPlaceFilter('all')
              }}
            >
              {scope === 'draw' ? 'Today’s spin' : 'Today'}
            </button>
            {scope === 'draw' && (
              <button
                type="button"
                className={selectedDate === nextDrawDate ? 'selected' : ''}
                aria-pressed={selectedDate === nextDrawDate}
                onClick={() => {
                  setSelectedDate(nextDrawDate)
                  setPersonFilter('all')
                  setPlaceFilter('all')
                }}
              >
                Next spin · {nextDrawDate}
              </button>
            )}
          </div>
        </div>
      </header>

      {current?.error && (
        <div className="activity-error" role="alert">
          <span>
            {current.error}
            {data ? ' Showing the last successful update.' : ''}
          </span>
          <button
            className="button button-light"
            type="button"
            onClick={() => {
              setResult(null)
              setRetryCount((value) => value + 1)
            }}
          >
            Retry
          </button>
        </div>
      )}
      {!data ? (
        current?.error ? (
          <div className="activity-loading">Activity is unavailable.</div>
        ) : (
          <div className="activity-loading" role="status">
            Loading activity for {selectedDate}…
          </div>
        )
      ) : (
        <>
          <p className="activity-chart-note">
            {scope === 'draw'
              ? `Actions attributed to the spin dated ${selectedDate}, including purchases made on earlier days. Purchases after a roll belong to the next spin. Token trades are grouped with the next spin after the trade.`
              : `Token movements recorded on ${selectedDate} in ${timezone}. Calendar view includes rewards, bet returns, transfers, and balance corrections even when they are not linked to a spin.`}{' '}
            Actual action times appear in the timeline.
          </p>
          {hasHistoricalInfluence && (
            <p className="activity-chart-note">
              Historical purchases are included in spending charts. Their draw
              date is inferred from draw timing and the schedule; they do not
              create editable positions.
            </p>
          )}
          <section
            className="activity-summary"
            aria-label={
              scope === 'draw'
                ? 'Spin activity summary'
                : 'Day activity summary'
            }
          >
            <article>
              <span>Tokens credited</span>
              <strong>+{tokenCount(tokensReceived)}</strong>
              <p>rewards, returns and transfers in</p>
            </article>
            <article>
              <span>Tokens debited</span>
              <strong>−{tokenCount(tokensDebited)}</strong>
              <p>stakes, spending and transfers out</p>
            </article>
            <article>
              <span>Net wallet change</span>
              <strong
                className={
                  walletChange > 0
                    ? 'positive'
                    : walletChange < 0
                      ? 'negative'
                      : ''
                }
              >
                {walletChange > 0 ? '+' : walletChange < 0 ? '−' : ''}
                {tokenCount(Math.abs(walletChange))}
              </strong>
              <p>across the selected {scope === 'draw' ? 'spin' : 'day'}</p>
            </article>
            <article>
              <span>Boosted</span>
              <strong>
                {tokenCount(boosts)} <small>tokens</small>
              </strong>
              <p>after refunds</p>
            </article>
            <article>
              <span>Anti-boosted</span>
              <strong>
                {tokenCount(reduces)} <small>tokens</small>
              </strong>
              <p>after refunds</p>
            </article>
            <article>
              <span>{scope === 'draw' ? 'Bet slips' : 'Bet actions'}</span>
              <strong>
                {tokenCount(
                  scope === 'draw'
                    ? data.bets.length
                    : (data.betActions?.length ?? 0),
                )}
              </strong>
              <p>
                {scope === 'draw'
                  ? `on the draw dated ${selectedDate}`
                  : `recorded on ${selectedDate}`}
              </p>
            </article>
          </section>
          {entries.length > 0 && (
            <ul
              className="activity-breakdown"
              aria-label="Token movement detail"
            >
              {movementGroups.map(([label, kinds]) => {
                if (!kinds.some((kind) => totalsByKind.has(kind))) return null
                const tokens = kinds.reduce(
                  (sum, kind) => sum + (totalsByKind.get(kind) ?? 0),
                  0,
                )
                return (
                  <li key={label}>
                    {label}{' '}
                    <strong>
                      {tokens < 0 ? '−' : tokens > 0 ? '+' : ''}
                      {tokenCount(Math.abs(tokens))}
                    </strong>
                  </li>
                )
              })}
            </ul>
          )}
          <section className="activity-panel event-timeline-panel">
            <div className="activity-panel-heading">
              <div>
                <h3>Game and token activity</h3>
                <p>
                  {scope === 'draw'
                    ? `Events for the spin dated ${drawDateLabel}, in ${timezone}.`
                    : `Events recorded on ${drawDateLabel} in ${timezone}.`}{' '}
                  Bet changes and wallet movements show their saved action
                  times.
                </p>
              </div>
              <span className="timeline-count">
                {tokenCount(activityEventTotal)} events
              </span>
            </div>
            <div
              className="timeline-filters"
              role="group"
              aria-label="Filter game and token activity"
            >
              <label>
                <span id="activity-person-label">Person</span>
                <select
                  aria-labelledby="activity-person-label"
                  value={personFilter}
                  onChange={(event) => setPersonFilter(event.target.value)}
                >
                  <option value="all">Everyone</option>
                  {people.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span id="activity-restaurant-label">Restaurant</span>
                <select
                  aria-labelledby="activity-restaurant-label"
                  value={placeFilter}
                  onChange={(event) => setPlaceFilter(event.target.value)}
                >
                  <option value="all">All activity</option>
                  {places.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span id="activity-kind-label">Event type</span>
                <select
                  aria-labelledby="activity-kind-label"
                  value={eventFilter}
                  onChange={(event) => setEventFilter(event.target.value)}
                >
                  <option value="all">All events</option>
                  <option value="wallet">Wallet movements</option>
                  <option value="bets">Bet changes and outcomes</option>
                  <option value="draw">Draw results</option>
                  <option value="wheel">Wheel changes</option>
                  <option value="health">Health bonuses</option>
                </select>
              </label>
            </div>
            <p
              className="timeline-result-count"
              role="status"
              aria-live="polite"
            >
              Showing {tokenCount(activityEventCount)} of{' '}
              {tokenCount(
                activityEvents.reduce(
                  (count, event) =>
                    count + (event.type === 'token' ? event.count : 1),
                  0,
                ),
              )}{' '}
              events
              {(personFilter !== 'all' ||
                placeFilter !== 'all' ||
                eventFilter !== 'all') && (
                <button
                  type="button"
                  className="timeline-clear-filters"
                  onClick={() => {
                    setPersonFilter('all')
                    setPlaceFilter('all')
                    setEventFilter('all')
                  }}
                >
                  Clear filters
                </button>
              )}
            </p>
            {filteredEvents.length ? (
              <ol className="activity-timeline">
                {filteredEvents.map((event) => {
                  const winnerSnapshot =
                    event.type === 'draw'
                      ? event.draw.snapshot.find(
                          (place) => place.placeId === event.draw.placeId,
                        )
                      : undefined
                  return (
                    <li key={`${event.type}-${event.id}`}>
                      <span
                        className={`timeline-mark timeline-mark-${event.type}`}
                        aria-hidden="true"
                      />
                      <div className="timeline-event-copy">
                        {event.type === 'token' && (
                          <>
                            <strong>
                              {event.entry.participantName}{' '}
                              <span>{kindTitle(event.entry)}</span>
                              {event.placeName && (
                                <>
                                  {' '}
                                  <span>at</span> {event.placeName}
                                </>
                              )}
                            </strong>
                            {event.count > 1 && (
                              <p>{event.count} actions combined</p>
                            )}
                            {event.entry.reason && <p>{event.entry.reason}</p>}
                            {event.entry.betLocalDate && (
                              <p>
                                Bet for draw date {event.entry.betLocalDate}
                              </p>
                            )}
                            {event.entry.influenceLocalDate && (
                              <p>
                                Influence for draw date{' '}
                                {event.entry.influenceLocalDate}
                              </p>
                            )}
                            {event.entry.attendanceLocalDate && (
                              <p>
                                Attendance reward for draw date{' '}
                                {event.entry.attendanceLocalDate}
                              </p>
                            )}
                            {isHistoricalInfluence(event.entry) && (
                              <p>
                                {event.entry.inferredDrawLocalDate
                                  ? `Historical purchase · inferred draw date ${event.entry.inferredDrawLocalDate}`
                                  : 'Historical purchase · draw date not recorded'}
                              </p>
                            )}
                            {!isHistoricalInfluence(event.entry) &&
                              event.entry.inferredDrawLocalDate && (
                                <p>
                                  Inferred draw date{' '}
                                  {event.entry.inferredDrawLocalDate}
                                </p>
                              )}
                          </>
                        )}
                        {event.type === 'draw' && (
                          <>
                            <strong>
                              Draw winner · {event.draw.placeName}
                            </strong>
                            <p>
                              {(
                                (winnerSnapshot?.probability ?? 0) * 100
                              ).toFixed(1)}
                              % chance before the draw
                              {winnerSnapshot?.postDrawProbability !== undefined
                                ? ` · ${(winnerSnapshot.postDrawProbability * 100).toFixed(1)}% afterward`
                                : ''}
                            </p>
                            {event.draw.snapshot
                              .filter((place) => place.removedAfterDraw)
                              .map((place) => (
                                <p key={place.placeId}>
                                  Removed after the draw · {place.name}
                                </p>
                              ))}
                          </>
                        )}
                        {event.type === 'bet' && (
                          <>
                            <strong>
                              {event.action.participantName}{' '}
                              {event.action.action === 'placed'
                                ? 'placed a bet'
                                : event.action.action === 'updated'
                                  ? 'updated a bet'
                                  : `bet ${event.action.action}`}
                            </strong>
                            <p>
                              {event.action.bet.placeName} ·{' '}
                              {tokenCount(event.action.bet.stake)} tokens ·{' '}
                              {formatBetStatus(event.action.bet.status)}
                              {event.action.bet.status === 'won' &&
                              event.action.bet.payout !== null
                                ? ` · ${tokenCount(event.action.bet.payout)} paid out`
                                : ''}
                            </p>
                            {event.action.action === 'updated' &&
                              !event.ledger && (
                                <p>No token movement · bet details changed</p>
                              )}
                          </>
                        )}
                        {event.type === 'health' && (
                          <>
                            <strong>
                              Automatic health bonus · Treat winner{' '}
                              {event.bonus.placeName}
                            </strong>
                            <p>
                              {event.bonus.bonus.places
                                .map(
                                  (place) =>
                                    `${place.name} ${(place.probabilityBefore * 100).toFixed(1)}% → ${(place.probabilityAfter * 100).toFixed(1)}%`,
                                )
                                .join(' · ')}{' '}
                              · no tokens spent
                            </p>
                          </>
                        )}
                        {event.type === 'wheel' && (
                          <>
                            <strong>
                              {event.event.kind.replaceAll('-', ' ')}
                            </strong>
                            <p>{event.event.description}</p>
                            {event.event.drawLocalDate !== selectedDate && (
                              <p>For draw date {event.event.drawLocalDate}</p>
                            )}
                          </>
                        )}
                      </div>
                      <time dateTime={event.createdAt}>
                        {formatInstant(event.createdAt, timezone)}
                      </time>
                      <strong
                        className={
                          event.type === 'token'
                            ? event.entry.delta > 0
                              ? 'timeline-positive'
                              : 'timeline-negative'
                            : event.type === 'bet' && event.ledger
                              ? event.ledger.delta > 0
                                ? 'timeline-positive'
                                : 'timeline-negative'
                              : ''
                        }
                      >
                        {event.type === 'token'
                          ? `${event.entry.delta > 0 ? '+' : '−'}${tokenCount(Math.abs(event.entry.delta))}`
                          : event.type === 'draw'
                            ? 'WINNER'
                            : event.type === 'bet'
                              ? event.ledger
                                ? `${event.ledger.delta > 0 ? '+' : '−'}${tokenCount(Math.abs(event.ledger.delta))}`
                                : 'NO TOKEN CHANGE'
                              : event.type === 'health'
                                ? 'NO TOKENS'
                                : event.event.drawLocalDate === selectedDate
                                  ? 'SPIN'
                                  : 'DAY'}
                      </strong>
                    </li>
                  )
                })}
              </ol>
            ) : (
              <p className="activity-empty">
                {activityEvents.length
                  ? 'No events match these filters.'
                  : 'No activity recorded for this date.'}
              </p>
            )}
          </section>
          {scope === 'draw' && data.positions && data.positions.length > 0 && (
            <DrawPositions
              positions={data.positions}
              localDate={selectedDate}
            />
          )}
          {entries.some((entry) =>
            ['boost', 'reduce', 'boost-refund', 'reduce-refund'].includes(
              entry.kind,
            ),
          ) && (
            <section className="activity-panel activity-trend-panel">
              <div className="activity-panel-heading">
                <div>
                  <h3>Influence over time</h3>
                  <p>When the group spent tokens to move restaurant weights</p>
                </div>
                <span className="activity-live-indicator">
                  {current?.refreshing ? 'Updating' : 'Live · 30 sec'}
                </span>
              </div>
              <ActivityTrend entries={entries} timezone={timezone} />
            </section>
          )}
          {scope === 'draw' && data.bets.length > 0 && (
            <section className="activity-panel bet-board-panel">
              <div className="activity-panel-heading">
                <div>
                  <h3>Bet board</h3>
                  <p>
                    Open and settled bets for the draw dated {selectedDate}. Win
                    payouts include the stake and use current odds until the
                    draw.
                  </p>
                </div>
              </div>

              <div className="activity-table-scroll">
                <table className="bet-board">
                  <thead>
                    <tr>
                      <th>Person</th>
                      <th>Restaurant</th>
                      <th>Stake</th>
                      <th>Odds</th>
                      <th>Est. win payout</th>
                      <th>Status</th>
                      <th>Payout</th>
                      <th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.bets
                      .slice()
                      .sort((a, b) =>
                        a.participantName.localeCompare(b.participantName),
                      )
                      .map((bet) => (
                        <tr key={bet.id}>
                          <td>{bet.participantName}</td>
                          <td>{bet.placeName}</td>
                          <td>{tokenCount(bet.stake)} tokens</td>
                          <td
                            title={
                              bet.status === 'open'
                                ? 'Current odds; may change before the draw'
                                : 'Final odds at settlement'
                            }
                          >
                            {(() => {
                              const probability =
                                bet.status === 'open'
                                  ? bet.currentProbability
                                  : bet.probability
                              return probability == null
                                ? '—'
                                : `${approximateOdds(probability)} · ${(probability * 100).toFixed(1)}%`
                            })()}
                          </td>
                          <td>
                            {bet.estimatedWinPayout == null
                              ? '—'
                              : `${tokenCount(bet.estimatedWinPayout)} tokens`}
                          </td>
                          <td>
                            <span
                              className={`bet-status bet-status-${bet.status}`}
                            >
                              {formatBetStatus(bet.status)}
                            </span>
                          </td>
                          <td>
                            {bet.payout === null
                              ? '—'
                              : `${tokenCount(bet.payout)} tokens`}
                          </td>
                          <td>
                            <time dateTime={bet.updatedAt}>
                              {formatInstant(bet.updatedAt, timezone)}
                            </time>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </section>
  )
}
