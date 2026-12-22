'use client'

import type {
  AttendanceStatus,
  BettingWindow,
  CurrentInfluenceResponse,
  DrawSkip,
  EconomySettings,
  GamePreferences,
  HealthLevel,
  HealthRuleSettings,
  Participant,
  ParticipantRemoval,
  Place,
  Schedule,
  SetupStatus,
  TodayResponse,
  WalletResponse,
} from '@lunch/contracts'
import {
  currentInfluenceResponse,
  defaultEconomySettings,
  defaultGamePreferences,
  defaultHealthRuleSettings,
} from '@lunch/contracts'
import { nextBettingDate, scheduledInstant } from '@lunch/domain'
import Image from 'next/image'
import Link from 'next/link'
import type { FormEvent } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { calendarDateLabel } from '../lib/date-label'
import { weightInput } from '../lib/odds'
import {
  animationPlan,
  serverClockAnchor,
  spinIsLive,
} from '../lib/wheel-animation'
import {
  resolveWheelColors,
  wheelChance,
  wheelColorsByPlace,
  wheelLabelColor,
  wheelRestingRotation,
  wheelSliceColor,
} from '../lib/wheel-colors'
import { ConfirmationDialog } from './confirmation-dialog'
import { CountdownBanner } from './countdown-banner'
import { DailyActivity, TokenOverview } from './daily-activity'
import { DrawPauseForm } from './draw-pause-form'
import { HealthBadge, HealthSelect } from './health-label'
import { PlaceActionControls, PlaceNameControl } from './place-controls'
import { Readiness } from './readiness'
import { RestaurantSidebar } from './restaurant-sidebar'
import { RulesHelp } from './rules-help'
import { TeamActivity } from './team-activity'
import { ThemeToggle } from './theme-toggle'
import {
  recentLedgerRows,
  TokenEntryDescription,
  WalletBets,
} from './token-history'
import { TokenTransfer } from './token-transfer'
import { useGameStateEvents } from './use-game-state-events'
import { useScheduledOpening } from './use-scheduled-opening'
import { useWheelAnimation } from './use-wheel-animation'
import { WinnerCelebration } from './winner-celebration'
import './countdown-banner.css'

type ApiError = { error?: { code?: string; message?: string } }
type TokenBalanceRow = { participantId: string; balance: number }
type RestaurantOdd = { placeId: string; name: string; percent: number }
type Bet = {
  id: string
  localDate: string
  placeId: string
  placeName: string
  stake: number
  status: 'open' | 'won' | 'lost' | 'cancelled' | 'refunded'
  payout: number | null
  probability: number | null
  updatedAt: string
  settledAt: string | null
}
type CurrentBets = {
  window: BettingWindow
  bet: Bet | null
  bets: Bet[]
  maxBetsPerPlayer: number
  recent: Bet[]
}
// Browser timers overflow after about 25 days. Recheck distant deadlines in chunks.
function scheduleDeadline(
  deadline: number,
  now: () => number,
  callback: () => void,
) {
  let timer: number
  const schedule = () => {
    const remaining = deadline - now()
    timer =
      remaining > 2_147_483_647
        ? window.setTimeout(schedule, 2_147_483_647)
        : window.setTimeout(callback, Math.max(0, remaining))
  }
  schedule()
  return () => window.clearTimeout(timer)
}

const oddsPrecision = 1_000_000
const minimumOddsPercent = 1 / oddsPrecision
function requiredMapValue<K, V>(map: ReadonlyMap<K, V>, key: K): V {
  const value = map.get(key)
  if (value === undefined) throw new Error('Expected map entry to exist')
  return value
}
const totalOddsUnits = 100 * oddsPrecision

function equalRestaurantOddsDraft(
  places: RestaurantOdd[],
): Record<string, string> {
  if (!places.length) return {}
  const shareUnits = Math.floor(totalOddsUnits / places.length)
  const remainderUnits = totalOddsUnits % places.length
  return Object.fromEntries(
    places.map((place, index) => [
      place.placeId,
      `${(shareUnits + (index < remainderUnits ? 1 : 0)) / oddsPrecision}`,
    ]),
  )
}

function equalizeSelectedRestaurantOddsDraft(
  places: RestaurantOdd[],
  current: Record<string, string>,
  selectedPlaceIds: string[],
): Record<string, string> {
  const selectedIds = new Set(
    selectedPlaceIds.filter((placeId) =>
      places.some((place) => place.placeId === placeId),
    ),
  )
  if (!selectedIds.size) return current
  if (selectedIds.size === places.length)
    return equalRestaurantOddsDraft(places)

  const selectedShareUnits = Math.floor(totalOddsUnits / places.length)
  const remainingPlaces = places.filter(
    (place) => !selectedIds.has(place.placeId),
  )
  let remainingUnits = totalOddsUnits - selectedShareUnits * selectedIds.size
  const weights = new Map(
    remainingPlaces.map((place) => {
      const draftPercent = Number(current[place.placeId])
      const weight =
        Number.isFinite(draftPercent) && draftPercent > 0
          ? draftPercent
          : place.percent
      return [place.placeId, Number.isFinite(weight) && weight > 0 ? weight : 1]
    }),
  )
  const units = new Map<string, number>()
  let unassigned = [...remainingPlaces]

  while (unassigned.length) {
    const totalWeight = unassigned.reduce(
      (sum, place) => sum + requiredMapValue(weights, place.placeId),
      0,
    )
    const belowMinimum = unassigned.filter(
      (place) =>
        (remainingUnits * requiredMapValue(weights, place.placeId)) /
          totalWeight <
        1,
    )
    if (belowMinimum.length) {
      for (const place of belowMinimum) units.set(place.placeId, 1)
      remainingUnits -= belowMinimum.length
      const belowMinimumIds = new Set(
        belowMinimum.map((place) => place.placeId),
      )
      unassigned = unassigned.filter(
        (place) => !belowMinimumIds.has(place.placeId),
      )
      continue
    }

    const allocations = unassigned.map((place) => {
      const exactUnits =
        (remainingUnits * requiredMapValue(weights, place.placeId)) /
        totalWeight
      const wholeUnits = Math.floor(exactUnits)
      units.set(place.placeId, wholeUnits)
      return { placeId: place.placeId, fraction: exactUnits - wholeUnits }
    })
    let remainder =
      remainingUnits -
      allocations.reduce(
        (sum, item) => sum + requiredMapValue(units, item.placeId),
        0,
      )
    allocations.sort((left, right) => right.fraction - left.fraction)
    for (let index = 0; remainder > 0; index += 1, remainder -= 1) {
      const allocation = allocations[index % allocations.length]
      if (!allocation) break
      const placeId = allocation.placeId
      units.set(placeId, requiredMapValue(units, placeId) + 1)
    }
    break
  }

  return Object.fromEntries(
    places.map((place) => [
      place.placeId,
      `${
        (selectedIds.has(place.placeId)
          ? selectedShareUnits
          : requiredMapValue(units, place.placeId)) / oddsPrecision
      }`,
    ]),
  )
}

function redistributeRestaurantOdds(
  places: RestaurantOdd[],
  current: Record<string, string>,
  changedPlaceId: string,
  requestedPercent: number,
): Record<string, string> {
  if (places.length === 1) {
    const onlyPlace = places[0]
    if (onlyPlace) return { [onlyPlace.placeId]: '100.000000' }
  }

  const otherPlaces = places.filter((place) => place.placeId !== changedPlaceId)
  if (!otherPlaces.length) return current

  const minUnits = 1
  const maxChangedUnits = totalOddsUnits - minUnits * otherPlaces.length
  const changedUnits = Math.min(
    maxChangedUnits,
    Math.max(minUnits, Math.round(requestedPercent * oddsPrecision)),
  )
  let remainingUnits = totalOddsUnits - changedUnits
  const weights = new Map(
    otherPlaces.map((place) => {
      const draftPercent = Number(current[place.placeId])
      const weight =
        Number.isFinite(draftPercent) && draftPercent > 0
          ? draftPercent
          : place.percent
      return [place.placeId, Number.isFinite(weight) && weight > 0 ? weight : 1]
    }),
  )
  const units = new Map<string, number>()
  let unassigned = [...otherPlaces]

  while (unassigned.length) {
    const totalWeight = unassigned.reduce(
      (sum, place) => sum + requiredMapValue(weights, place.placeId),
      0,
    )
    const belowMinimum = unassigned.filter(
      (place) =>
        (remainingUnits * requiredMapValue(weights, place.placeId)) /
          totalWeight <
        minUnits,
    )
    if (belowMinimum.length) {
      for (const place of belowMinimum) units.set(place.placeId, minUnits)
      remainingUnits -= belowMinimum.length * minUnits
      const belowMinimumIds = new Set(
        belowMinimum.map((place) => place.placeId),
      )
      unassigned = unassigned.filter(
        (place) => !belowMinimumIds.has(place.placeId),
      )
      continue
    }

    const allocations = unassigned.map((place) => {
      const exactUnits =
        (remainingUnits * requiredMapValue(weights, place.placeId)) /
        totalWeight
      const wholeUnits = Math.floor(exactUnits)
      units.set(place.placeId, wholeUnits)
      return { placeId: place.placeId, fraction: exactUnits - wholeUnits }
    })
    let remainder =
      remainingUnits -
      allocations.reduce((sum, item) => {
        return sum + requiredMapValue(units, item.placeId)
      }, 0)
    allocations.sort((left, right) => right.fraction - left.fraction)
    for (let index = 0; remainder > 0; index += 1, remainder -= 1) {
      const allocation = allocations[index % allocations.length]
      if (!allocation) break
      const placeId = allocation.placeId
      units.set(placeId, requiredMapValue(units, placeId) + 1)
    }
    break
  }

  const next = Object.fromEntries(
    places.map((place) => [
      place.placeId,
      `${(units.get(place.placeId) ?? changedUnits) / oddsPrecision}`,
    ]),
  )
  const otherUnits = otherPlaces.reduce(
    (sum, place) => sum + requiredMapValue(units, place.placeId),
    0,
  )
  next[changedPlaceId] = `${(totalOddsUnits - otherUnits) / oddsPrecision}`
  return next
}
type RestaurantEconomySettings = EconomySettings & {
  removePlaceCost: number
  newPlaceMultiplier: number
}
const fallbackEconomySettings: RestaurantEconomySettings = {
  ...defaultEconomySettings,
  removePlaceCost: 40,
  newPlaceMultiplier: 1,
}
type Pending = {
  key: string
  route: string
  body: unknown
  participantId?: string
  createdAt: number
}
const storageKey = 'lunch-roller.participant-id'
const pendingKey = 'lunch-roller.pending-action'
class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message)
  }
}

async function request<T>(
  route: string,
  options: RequestInit = {},
  participantId?: string,
): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body) headers.set('Content-Type', 'application/json')
  if (participantId) headers.set('X-Participant-Id', participantId)
  const response = await fetch(`/api/v1${route}`, {
    ...options,
    headers,
    cache: 'no-store',
  })
  if (response.status === 204) return undefined as T
  const data = (await response.json()) as T & ApiError
  if (!response.ok)
    throw new ApiRequestError(
      data.error?.message ?? 'The request could not be completed.',
      response.status,
      data.error?.code,
    )
  return data
}

function json(body: unknown): string {
  return JSON.stringify(body)
}
function uuid() {
  return crypto.randomUUID()
}
function moneyLabel(delta: number) {
  return `${delta > 0 ? '+' : ''}${delta} tokens`
}
const workspaceViews = ['wheel', 'activity', 'standings'] as const
export default function Home() {
  const [mainView, setMainView] =
    useState<(typeof workspaceViews)[number]>('wheel')
  const [setupStatus, setSetupStatus] = useState<SetupStatus | null>(null)
  const [entryStage, setEntryStage] = useState<
    'loading' | 'setup' | 'name' | 'game'
  >('loading')
  const [participants, setParticipants] = useState<Participant[]>([])
  const [allParticipants, setAllParticipants] = useState<Participant[]>([])
  const [tokenBalances, setTokenBalances] = useState<Record<string, number>>({})
  const [balanceDrafts, setBalanceDrafts] = useState<
    Record<string, { balance: string; reason: string }>
  >({})
  const [restaurantOdds, setRestaurantOdds] = useState<RestaurantOdd[]>([])
  const [restaurantOddsDraft, setRestaurantOddsDraft] = useState<
    Record<string, string>
  >({})
  const [selectedOddsPlaceIds, setSelectedOddsPlaceIds] = useState<string[]>([])
  const [places, setPlaces] = useState<Place[]>([])
  const [weightDrafts, setWeightDrafts] = useState<Record<string, string>>({})
  const [today, setToday] = useState<TodayResponse | null>(null)
  const wheelDisplayKey = today
    ? `${today.wheel.mode}:${today.wheel.localDate}`
    : ''
  const wheelMode = today?.wheel.mode
  const savedResult = today?.result
  const [wallet, setWallet] = useState<WalletResponse | null>(null)
  const [currentBets, setCurrentBets] = useState<CurrentBets | null>(null)
  const [currentInfluence, setCurrentInfluence] =
    useState<CurrentInfluenceResponse | null>(null)
  const [influenceBusy, setInfluenceBusy] = useState(false)
  const [influenceError, setInfluenceError] = useState('')
  const [betStakeDraft, setBetStakeDraft] = useState('1')
  const [betPlaceDraft, setBetPlaceDraft] = useState('')
  const [editingBetId, setEditingBetId] = useState<string | null>(null)
  const editingBetIdRef = useRef<string | null>(null)
  const betDraftDirty = useRef(false)
  const betDraftScope = useRef('')
  const [betBusy, setBetBusy] = useState(false)
  const [betError, setBetError] = useState('')
  const [betNotice, setBetNotice] = useState('')
  const pendingBetKeyRef = useRef<{ signature: string; key: string } | null>(
    null,
  )
  const latestBetRequest = useRef(0)
  const latestWalletRequest = useRef(0)
  const latestInfluenceRequest = useRef(0)
  const [checkInTarget, setCheckInTarget] = useState<string | null>(null)
  const checkInTrigger = useRef<HTMLButtonElement | null>(null)
  const checkInSubmitting = useRef(false)
  const checkInConfirmation = useRef<HTMLParagraphElement | null>(null)
  const [attendance, setAttendance] = useState<{
    participantId: string
    status: AttendanceStatus
  } | null>(null)
  const [participantId, setParticipantId] = useState('')
  const [admin, setAdmin] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [pollingError, setPollingError] = useState('')
  const [showAllLedger, setShowAllLedger] = useState(false)
  const latestTodayRequest = useRef(0)
  const [nameDraft, setNameDraft] = useState('')
  const [adminPassword, setAdminPassword] = useState('')
  const [newName, setNewName] = useState('')
  const [setupPlaceName, setSetupPlaceName] = useState('')
  const [setupHealthLevel, setSetupHealthLevel] =
    useState<HealthLevel>('balanced')
  const [healthRule, setHealthRule] = useState<HealthRuleSettings>(
    defaultHealthRuleSettings,
  )
  const [finishingSetup, setFinishingSetup] = useState(false)
  const [editingPersonId, setEditingPersonId] = useState('')
  const [editingPersonName, setEditingPersonName] = useState('')
  const [editingPlaceId, setEditingPlaceId] = useState('')
  const [editingPlaceName, setEditingPlaceName] = useState('')
  const [schedule, setSchedule] = useState<Schedule>({
    timezone: 'Europe/Dublin',
    time: '11:30',
    weekdays: [1, 2, 3, 4, 5],
  })
  const [drawSkip, setDrawSkip] = useState<DrawSkip>({
    localDate: null,
    cancellable: false,
  })
  const [preferences, setPreferences] = useState<GamePreferences>(
    defaultGamePreferences,
  )
  const [economy, setEconomy] = useState<RestaurantEconomySettings>(
    fallbackEconomySettings,
  )
  const [pushOn, setPushOn] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const pushBusyRef = useRef(false)
  const [pushConfigLoaded, setPushConfigLoaded] = useState(false)
  const [pushPublicKey, setPushPublicKey] = useState<string | null>(null)
  const latestAttendanceRequest = useRef(0)
  const [removeTarget, setRemoveTarget] = useState<Participant | null>(null)
  const removeTrigger = useRef<HTMLButtonElement | null>(null)
  const adminDisclosure = useRef<HTMLDetailsElement | null>(null)

  const clockAnchor = useRef<{ serverMs: number; clientMs: number } | null>(
    null,
  )
  const getServerNow = useCallback(() => {
    const anchor = clockAnchor.current
    return anchor
      ? anchor.serverMs + performance.now() - anchor.clientMs
      : Date.now()
  }, [])
  const loadToday = useCallback(async () => {
    const requestId = ++latestTodayRequest.current
    const requestedAt = performance.now()
    const data = await request<TodayResponse>('/today')
    if (requestId === latestTodayRequest.current) {
      clockAnchor.current = serverClockAnchor(
        data,
        requestedAt,
        performance.now(),
        Date.now(),
        clockAnchor.current,
      )
      setToday(data)
    }
    return data
  }, [])
  const marketDate = currentBets?.window.localDate
  const nextSpinDate =
    today?.pause?.nextDrawDate ??
    (today?.result
      ? marketDate && marketDate > today.result.localDate
        ? marketDate
        : nextBettingDate(new Date(today.result.drawnAt), today.schedule, true)
      : today?.wheel.localDate)
  const spinTime = today?.schedule.time
  const spinZone = today?.schedule.timezone
  const dueAt = useMemo(
    () =>
      nextSpinDate && spinTime && spinZone
        ? scheduledInstant(nextSpinDate, spinTime, spinZone).getTime()
        : null,
    [nextSpinDate, spinTime, spinZone],
  )

  const {
    wheelRef,
    rotation,
    pointerColor: animationPointerColor,
    spin: resultSpin,
    live: liveResult,
    snapshot: animationSnapshot,
    replay: replayResult,
    celebration,
    closeCelebration,
  } = useWheelAnimation({
    result: savedResult,
    mode: wheelMode,
    displayKey: wheelDisplayKey,
    getServerNow,
    revealPending: Boolean(
      savedResult?.animation &&
        spinIsLive(savedResult.animation, getServerNow()),
    ),
  })

  const refresh = useCallback(
    async (selected: string) => {
      const walletRequest = ++latestWalletRequest.current
      const isCurrentWallet = () =>
        walletRequest === latestWalletRequest.current &&
        (localStorage.getItem(storageKey) ?? '') === selected
      try {
        const [roster] = await Promise.all([
          request<{ participants: Participant[] }>('/participants'),
          loadToday(),
        ])
        setParticipants(roster.participants)
        if (selected) {
          try {
            const nextWallet = await request<WalletResponse>(
              '/wallet',
              {},
              selected,
            )
            if (isCurrentWallet()) setWallet(nextWallet)
          } catch (caught) {
            // SSE and mutation refreshes overlap. An old response must never
            // replace a newer wallet or clear a newly selected identity.
            if (!isCurrentWallet()) return false
            if (
              caught instanceof ApiRequestError &&
              [401, 403, 404].includes(caught.status) &&
              (caught.code === 'IDENTITY_REQUIRED' ||
                caught.code?.includes('PARTICIPANT') ||
                caught.code?.includes('IDENTITY'))
            ) {
              localStorage.removeItem(storageKey)
              setParticipantId('')
              setWallet(null)
              setNameDraft('')
              setEntryStage('name')
              return false
            } else throw caught
          }
        } else if (isCurrentWallet()) setWallet(null)
        if (selected) {
          const influenceRequest = ++latestInfluenceRequest.current
          try {
            const influence = currentInfluenceResponse.parse(
              await request<CurrentInfluenceResponse>(
                '/influence/current',
                {},
                selected,
              ),
            )
            if (
              influenceRequest === latestInfluenceRequest.current &&
              localStorage.getItem(storageKey) === selected
            ) {
              setCurrentInfluence(influence)
              setInfluenceError('')
            }
          } catch {
            if (
              influenceRequest === latestInfluenceRequest.current &&
              localStorage.getItem(storageKey) === selected
            )
              setInfluenceError(
                'Could not refresh positions. Controls are paused until the next successful update.',
              )
          }
        } else setCurrentInfluence(null)
        setPollingError('')
        return true
      } catch (caught) {
        setPollingError(
          'Could not refresh the lunch wheel. It will retry shortly.',
        )
        throw caught
      }
    },
    [loadToday],
  )

  const refreshAdmin = useCallback(async () => {
    const [
      people,
      locations,
      balances,
      savedOdds,
      savedSchedule,
      savedPreferences,
      savedEconomy,
      savedHealthRule,
      savedDrawSkip,
    ] = await Promise.all([
      request<{ participants: Participant[] }>('/admin/participants'),
      request<{ places: Place[] }>('/admin/places'),
      request<{ balances: TokenBalanceRow[] }>('/admin/token-balances'),
      request<{ places: RestaurantOdd[] }>('/admin/restaurant-odds'),
      request<Schedule>('/admin/schedule'),
      request<GamePreferences>('/admin/preferences'),
      request<RestaurantEconomySettings>('/admin/economy'),
      request<HealthRuleSettings>('/admin/health-rule'),
      request<DrawSkip>('/admin/draw-skip'),
    ])
    setAllParticipants(people.participants)
    const balanceMap = Object.fromEntries(
      balances.balances.map(({ participantId, balance }) => [
        participantId,
        balance,
      ]),
    )
    setTokenBalances(balanceMap)
    setBalanceDrafts(
      Object.fromEntries(
        balances.balances.map(({ participantId, balance }) => [
          participantId,
          { balance: String(balance), reason: '' },
        ]),
      ),
    )
    setPlaces(locations.places)
    setWeightDrafts(
      Object.fromEntries(
        locations.places.map((place) => [
          place.id,
          weightInput(place.logWeight),
        ]),
      ),
    )
    setHealthRule(savedHealthRule)
    setRestaurantOdds(savedOdds.places)
    setSelectedOddsPlaceIds([])
    setRestaurantOddsDraft(
      Object.fromEntries(
        savedOdds.places.map(({ placeId, percent }) => [
          placeId,
          String(Number(percent.toPrecision(8))),
        ]),
      ),
    )
    setSchedule(savedSchedule)
    setDrawSkip(savedDrawSkip)
    setPreferences(savedPreferences)
    setEconomy(savedEconomy)
    setAdmin(true)
  }, [])

  const loadSetupStatus = useCallback(async () => {
    const status = await request<SetupStatus>('/setup')
    setSetupStatus(status)
    return status
  }, [])

  useEffect(() => {
    let mounted = true
    const initialize = async () => {
      try {
        const status = await loadSetupStatus()
        if (!mounted) return
        if (!status.completed) {
          setEntryStage('setup')
          try {
            await refreshAdmin()
          } catch {
            // The setup gate remains available to an administrator who signs in here.
          }
          return
        }
        const saved = localStorage.getItem(storageKey) ?? ''
        if (saved) {
          try {
            const selected = await request<Participant>('/identity/select', {
              method: 'POST',
              body: json({ participantId: saved }),
            })
            if (!mounted) return
            setParticipantId(selected.id)
            const valid = await refresh(selected.id)
            if (mounted && valid) setEntryStage('game')
            return
          } catch (caught) {
            if (
              !(caught instanceof ApiRequestError) ||
              ![400, 401, 403, 404].includes(caught.status)
            )
              throw caught
            localStorage.removeItem(storageKey)
          }
        }
        if (!mounted) return
        setParticipantId('')
        setEntryStage('name')
        const roster = await request<{ participants: Participant[] }>(
          '/participants',
        )
        if (mounted) setParticipants(roster.participants)
      } catch {
        if (mounted)
          setPollingError('Could not load setup status. Please retry.')
      }
    }
    void initialize()
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker
        .register('/service-worker.js')
        .then(async () => {
          const registration = await navigator.serviceWorker.ready
          const hasSubscription = Boolean(
            await registration.pushManager.getSubscription(),
          )
          const linkedParticipant = localStorage.getItem(
            'lunch-roller.push-participant-id',
          )
          const selectedParticipant = localStorage.getItem(storageKey)
          setPushOn(
            hasSubscription && linkedParticipant === selectedParticipant,
          )
        })
        .catch(() => undefined)
    }
    void request<{ publicKey: string | null }>('/push-config')
      .then((config) => setPushPublicKey(config.publicKey))
      .catch(() => setPushPublicKey(null))
      .finally(() => setPushConfigLoaded(true))
    return () => {
      mounted = false
    }
  }, [loadSetupStatus, refresh, refreshAdmin])

  useEffect(() => {
    if (entryStage !== 'game' || !today) return
    let loading = false
    const tick = async (wake = false) => {
      if (document.hidden || loading) return
      const now = getServerNow()
      const nearDraw = dueAt !== null && now >= dueAt - 60_000
      const live = today.result && spinIsLive(animationPlan(today.result), now)
      if (!wake && !nearDraw && !live) return
      loading = true
      try {
        await loadToday()
      } catch {
        /* The normal refresh reports connection failures. */
      } finally {
        loading = false
      }
    }
    const timer = window.setInterval(() => void tick(), 1000)
    const wake = () => {
      if (!document.hidden) void tick(true)
    }
    document.addEventListener('visibilitychange', wake)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [entryStage, today, dueAt, getServerNow, loadToday])

  const refreshBets = useCallback(
    async (selected: string): Promise<boolean> => {
      const requestId = ++latestBetRequest.current
      if (!selected) {
        setCurrentBets(null)
        setEditingBetId(null)
        editingBetIdRef.current = null
        betDraftScope.current = ''
        betDraftDirty.current = false
        return true
      }
      try {
        const data = await request<CurrentBets>('/bets/current', {}, selected)
        if (requestId !== latestBetRequest.current) return false
        setCurrentBets(data)
        setBetError('')
        const scope = `${selected}:${data.window.localDate}`
        const scopeChanged = betDraftScope.current !== scope
        if (!betDraftDirty.current || scopeChanged) {
          betDraftScope.current = scope
          betDraftDirty.current = false
          const defaultBetId =
            data.maxBetsPerPlayer === 1 &&
            (scopeChanged || !editingBetIdRef.current)
              ? (data.bets[0]?.id ?? null)
              : editingBetIdRef.current
          const selectedBet = data.bets.find((bet) => bet.id === defaultBetId)
          const nextEditingId = selectedBet?.id ?? null
          setEditingBetId(nextEditingId)
          editingBetIdRef.current = nextEditingId
          setBetStakeDraft(selectedBet ? String(selectedBet.stake) : '1')
          setBetPlaceDraft(selectedBet?.placeId ?? '')
        }
        return true
      } catch (caught) {
        if (requestId !== latestBetRequest.current) return false
        setBetError(
          caught instanceof Error
            ? caught.message
            : 'Could not load your bet. Please retry.',
        )
        return false
      }
    },
    [],
  )
  const refreshSharedGameState = useCallback(async () => {
    if (entryStage !== 'game') return
    await Promise.all([refresh(participantId), refreshBets(participantId)])
  }, [entryStage, participantId, refresh, refreshBets])
  useGameStateEvents(entryStage === 'game', refreshSharedGameState)

  const betCutoffAt = currentBets?.window.cutoffAt
  const betOpensAt = currentBets?.window.opensAt
  const wheelActivityPaused = Boolean(
    today?.pause ||
      (betOpensAt &&
        today?.serverTime &&
        Date.parse(today.serverTime) < Date.parse(betOpensAt)),
  )
  const betWindowOpen = currentBets?.window.open && !wheelActivityPaused
  const wheelPauseMessage = today?.pause
    ? `Wheel paused until ${today.pause.resumeDate} (${today.schedule.timezone}).`
    : betOpensAt
      ? `Wheel activity reopens at ${new Intl.DateTimeFormat('en-GB', {
          timeZone: today?.schedule.timezone,
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(betOpensAt))} (${today?.schedule.timezone ?? ''}).`
      : ''
  useEffect(() => {
    if (!participantId || !wheelActivityPaused || !betOpensAt) return
    return scheduleDeadline(Date.parse(betOpensAt), getServerNow, () => {
      void refresh(participantId).catch(() => undefined)
      void refreshBets(participantId)
    })
  }, [
    participantId,
    wheelActivityPaused,
    betOpensAt,
    getServerNow,
    refresh,
    refreshBets,
  ])
  useEffect(() => {
    if (!betCutoffAt || !betWindowOpen) return
    const timer = window.setTimeout(
      () => {
        setCurrentBets((current) =>
          current?.window.cutoffAt === betCutoffAt
            ? { ...current, window: { ...current.window, open: false } }
            : current,
        )
      },
      Math.max(0, new Date(betCutoffAt).getTime() - getServerNow()),
    )
    return () => window.clearTimeout(timer)
  }, [betCutoffAt, betWindowOpen, getServerNow])

  function betIdempotencyKey(route: string, body: unknown) {
    const signature = JSON.stringify([participantId, route, body])
    if (pendingBetKeyRef.current?.signature === signature)
      return pendingBetKeyRef.current.key
    try {
      const previous = window.sessionStorage.getItem(route)
      const candidate = previous ? (JSON.parse(previous) as Pending) : null
      if (
        candidate &&
        candidate.route === route &&
        candidate.participantId === participantId &&
        JSON.stringify(candidate.body) === JSON.stringify(body) &&
        Date.now() - candidate.createdAt < 86400000
      ) {
        pendingBetKeyRef.current = { signature, key: candidate.key }
        return candidate.key
      }
      const pending = {
        key: uuid(),
        route,
        body,
        participantId,
        createdAt: Date.now(),
      }
      window.sessionStorage.setItem(route, JSON.stringify(pending))
      pendingBetKeyRef.current = { signature, key: pending.key }
      return pending.key
    } catch {
      const key = uuid()
      pendingBetKeyRef.current = { signature, key }
      return key
    }
  }

  function clearBetIdempotencyKey(route: string, key: string) {
    try {
      const previous = window.sessionStorage.getItem(route)
      if (previous && (JSON.parse(previous) as Pending).key === key)
        window.sessionStorage.removeItem(route)
    } catch {
      /* A completed bet request does not depend on browser storage. */
    }
    if (pendingBetKeyRef.current?.key === key) pendingBetKeyRef.current = null
  }

  async function saveBet(event: FormEvent) {
    event.preventDefault()
    if (
      !participantId ||
      !currentBets?.window.open ||
      wheelActivityPaused ||
      betBusy
    )
      return
    const stake = Number(betStakeDraft)
    if (!Number.isSafeInteger(stake) || stake < 1) {
      setBetError('Enter a whole token amount greater than zero.')
      return
    }
    if (!betPlaceDraft) {
      setBetError('Choose a lunch place first.')
      return
    }
    setBetBusy(true)
    setBetError('')
    setBetNotice('')
    const editingBet = currentBets.bets.find((bet) => bet.id === editingBetId)
    const body = {
      localDate: currentBets.window.localDate,
      placeId: betPlaceDraft,
      stake,
      ...(editingBet ? { betId: editingBet.id } : { create: true }),
    }
    const keyStorageName = 'lunch-roller.bet-save-request'
    const idempotencyKey = betIdempotencyKey(keyStorageName, body)
    try {
      const saved = await request<{ bet: Bet }>(
        '/bets/current',
        {
          method: 'PUT',
          body: json(body),
          headers: { 'Idempotency-Key': idempotencyKey },
        },
        participantId,
      )
      if (!editingBet) {
        editingBetIdRef.current = saved.bet.id
        setEditingBetId(saved.bet.id)
        setBetPlaceDraft(saved.bet.placeId)
        setBetStakeDraft(String(saved.bet.stake))
      }
      const [, refreshed] = await Promise.all([
        refresh(participantId),
        refreshBets(participantId),
      ])
      if (!refreshed)
        throw new Error(
          'Bet saved, but the latest bets did not load. Retry to refresh safely.',
        )
      clearBetIdempotencyKey(keyStorageName, idempotencyKey)
      betDraftDirty.current = false
      if (!editingBet && currentBets.maxBetsPerPlayer > 1) {
        editingBetIdRef.current = null
        setEditingBetId(null)
        setBetPlaceDraft('')
        setBetStakeDraft('1')
      }
      setBetNotice('Your bet is saved. You can change it until betting closes.')
    } catch (caught) {
      setBetError(
        caught instanceof Error ? caught.message : 'Could not save your bet.',
      )
    } finally {
      setBetBusy(false)
    }
  }

  async function cancelBet(betId: string) {
    if (!participantId || !currentBets || !betWindowOpen || betBusy) return
    setBetBusy(true)
    setBetError('')
    setBetNotice('')
    const body = { localDate: currentBets.window.localDate, betId }
    const keyStorageName = 'lunch-roller.bet-cancel-request'
    const idempotencyKey = betIdempotencyKey(keyStorageName, body)
    try {
      await request(
        '/bets/current',
        {
          method: 'DELETE',
          body: json(body),
          headers: { 'Idempotency-Key': idempotencyKey },
        },
        participantId,
      )
      betDraftDirty.current = false
      if (editingBetIdRef.current === betId) {
        editingBetIdRef.current = null
        setEditingBetId(null)
      }
      const [, refreshed] = await Promise.all([
        refresh(participantId),
        refreshBets(participantId),
      ])
      if (!refreshed)
        throw new Error(
          'Cancellation completed, but the latest bets did not load. Retry to refresh safely.',
        )
      clearBetIdempotencyKey(keyStorageName, idempotencyKey)
      setBetNotice('Your bet was cancelled and the tokens were returned.')
    } catch (caught) {
      setBetError(
        caught instanceof Error ? caught.message : 'Could not cancel your bet.',
      )
    } finally {
      setBetBusy(false)
    }
  }

  async function changeInfluence(
    placeId: string,
    action: 'boost' | 'reduce',
    change: 1 | -1,
  ) {
    const market = currentInfluence
    if (
      !participantId ||
      !market?.window.open ||
      influenceBusy ||
      busy ||
      influenceError
    )
      return
    setInfluenceBusy(true)
    try {
      const updated = await mutate(
        '/influence/current',
        {
          localDate: market.window.localDate,
          placeId,
          action,
          change,
        },
        change === 1
          ? (
              action === 'boost'
                ? (market.places.find((place) => place.placeId === placeId)
                    ?.yourReductions ?? 0) > 0
                : (market.places.find((place) => place.placeId === placeId)
                    ?.yourBoosts ?? 0) > 0
            )
            ? 'Position moved toward zero and original tokens refunded.'
            : `${action === 'boost' ? 'Boost' : 'Reduction'} staged for the next draw.`
          : `${action === 'boost' ? 'Boost' : 'Reduction'} withdrawn and tokens returned.`,
      )
      // Refresh after failures too: the cutoff or another tab may have changed.
      if (!updated) await refresh(participantId).catch(() => undefined)
      await refreshBets(participantId)
    } finally {
      setInfluenceBusy(false)
    }
  }

  useEffect(() => {
    if (entryStage !== 'game' || !participantId) return
    const timer = window.setTimeout(() => void refreshBets(participantId), 0)
    return () => window.clearTimeout(timer)
  }, [entryStage, participantId, refreshBets])

  useEffect(() => {
    const requestId = ++latestAttendanceRequest.current
    if (entryStage !== 'game' || !participantId || !today) return
    void request<AttendanceStatus>('/attendance', {}, participantId)
      .then((status) => {
        if (requestId === latestAttendanceRequest.current)
          setAttendance({ participantId, status })
      })
      .catch(() => undefined)
    return () => {
      if (requestId === latestAttendanceRequest.current)
        latestAttendanceRequest.current += 1
    }
  }, [entryStage, participantId, today])

  const attendanceCutoff = attendance?.status.closesAt
  const attendanceOpen = attendance?.status.open
  useEffect(() => {
    if (!attendanceOpen || !attendanceCutoff) return
    return scheduleDeadline(Date.parse(attendanceCutoff), getServerNow, () => {
      setAttendance((current) =>
        current && current.status.closesAt === attendanceCutoff
          ? { ...current, status: { ...current.status, open: false } }
          : current,
      )
    })
  }, [attendanceOpen, attendanceCutoff, getServerNow])

  async function refundSpot(placeId: string) {
    if (
      !participantId ||
      !currentInfluence?.window.open ||
      busy ||
      influenceBusy ||
      influenceError
    )
      return
    setInfluenceBusy(true)
    try {
      await mutate(
        '/influence/refund',
        { localDate: currentInfluence.window.localDate, placeId },
        'Staged boosts and reductions refunded.',
      )
    } finally {
      setInfluenceBusy(false)
    }
  }

  function changeName() {
    betDraftDirty.current = false
    betDraftScope.current = ''
    editingBetIdRef.current = null
    setEditingBetId(null)
    setBetStakeDraft('1')
    setBetPlaceDraft('')
    latestAttendanceRequest.current += 1
    latestBetRequest.current += 1
    latestInfluenceRequest.current += 1
    setCurrentBets(null)
    setCurrentInfluence(null)
    setInfluenceError('')
    setAttendance(null)
    setCheckInTarget(null)
    localStorage.removeItem(storageKey)
    setParticipantId('')
    setWallet(null)
    setShowAllLedger(false)
    setNameDraft('')
    setEntryStage('name')
    void request<{ participants: Participant[] }>('/participants')
      .then((roster) => setParticipants(roster.participants))
      .catch(() => setError('Could not load the active roster.'))
  }

  const odds = useMemo(() => today?.odds ?? [], [today])
  const liveColors = useMemo(() => resolveWheelColors(odds), [odds])
  const colorByPlace = useMemo(
    () => wheelColorsByPlace(odds, liveColors),
    [odds, liveColors],
  )
  const anchor = clockAnchor.current
  const opening = useScheduledOpening(
    wheelRef,
    entryStage === 'game' &&
      odds.length &&
      !resultSpin &&
      !celebration &&
      dueAt !== null &&
      anchor
      ? dueAt - anchor.serverMs + anchor.clientMs
      : null,
    (today?.preferences.wheelSpinSeconds ?? 20) * 1000,
    (angle) => wheelSliceColor(odds, angle, liveColors),
  )
  const spin = resultSpin || opening
  const liveReveal = liveResult || opening
  const currentEconomy: RestaurantEconomySettings = {
    ...fallbackEconomySettings,
    ...today?.economy,
  }
  const editedBet = currentBets?.bets.find((bet) => bet.id === editingBetId)
  const betDraftBalance = Math.min(
    2147483647,
    (wallet?.balance ?? 0) + (editedBet?.stake ?? 0),
  )
  const canCreateBet = Boolean(
    currentBets && currentBets.bets.length < currentBets.maxBetsPerPlayer,
  )
  const baselineOptions = odds
  const activeReplay = animationSnapshot
  const showingTodayResult =
    wheelMode === 'result' &&
    baselineOptions.some(
      (option) =>
        option.placeId === savedResult?.placeId && option.probability > 0,
    )
  const wheelOptions = activeReplay ?? baselineOptions
  const wheelRotation = activeReplay
    ? rotation
    : wheelRestingRotation(
        wheelOptions,
        showingTodayResult ? savedResult?.placeId : undefined,
      )
  const sliceColors = useMemo(
    () => (activeReplay ? resolveWheelColors(activeReplay) : liveColors),
    [activeReplay, liveColors],
  )
  const slices = useMemo(() => {
    let end = 0
    return wheelOptions.map((option, i) => {
      const start = end
      end += option.probability * 360
      const color = sliceColors[i]!
      return {
        ...option,
        start,
        end,
        mid: (start + end) / 2,
        color,
        ink: wheelLabelColor(color),
        chance: wheelChance(option.probability),
      }
    })
  }, [wheelOptions, sliceColors])
  const visibleSlices = useMemo(
    () => slices.filter((slice) => slice.end > slice.start),
    [slices],
  )
  const matchingEdges = visibleSlices.filter(
    (slice, index) =>
      slice.wheelColor &&
      visibleSlices.length > 1 &&
      slice.color.toLowerCase() ===
        visibleSlices.at(index - 1)?.color.toLowerCase(),
  )
  const gradient = useMemo(() => {
    if (!visibleSlices.length) return 'var(--surface-muted)'
    let fillStart = 0
    const stops = visibleSlices.map(({ start, end, color }, index) => {
      const next = visibleSlices[index + 1]
      // Centre a sub-degree blend on the true boundary to smooth diagonal edges.
      // Limit it on both sides so even the thinnest slice keeps its solid fill.
      const inset = next
        ? Math.min(0.08, (end - start) / 8, (next.end - next.start) / 8)
        : 0
      const stop = `${color} ${fillStart}deg ${end - inset}deg`
      fillStart = end + inset
      return stop
    })
    return `conic-gradient(${stops.join(',')})`
  }, [visibleSlices])
  const pointerColor =
    spin || activeReplay
      ? animationPointerColor
      : wheelSliceColor(wheelOptions, wheelRotation, sliceColors)

  async function selectParticipant(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const selected = await request<Participant>('/identity/select', {
        method: 'POST',
        body: json({ participantId: nameDraft }),
      })
      localStorage.setItem(storageKey, selected.id)
      setParticipantId(selected.id)
      setPushOn(
        localStorage.getItem('lunch-roller.push-participant-id') ===
          selected.id,
      )
      setNameDraft('')
      if (!(await refresh(selected.id))) return
      setEntryStage('game')
      setNotice(`You’re in as ${selected.name}.`)
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not select that name.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function mutate(
    route: string,
    payload: unknown,
    message: string,
  ): Promise<boolean> {
    if (!participantId) {
      setError('Choose your name before using tokens.')
      return false
    }
    let pending: Pending
    try {
      const previous = localStorage.getItem(pendingKey)
      const candidate = previous ? (JSON.parse(previous) as Pending) : null
      pending =
        candidate &&
        candidate.route === route &&
        candidate.participantId === participantId &&
        JSON.stringify(candidate.body) === JSON.stringify(payload) &&
        Date.now() - candidate.createdAt < 86400000
          ? candidate
          : {
              key: uuid(),
              route,
              body: payload,
              participantId,
              createdAt: Date.now(),
            }
      localStorage.setItem(pendingKey, JSON.stringify(pending))
    } catch {
      pending = {
        key: uuid(),
        route,
        body: payload,
        participantId,
        createdAt: Date.now(),
      }
    }
    setBusy(true)
    setError('')
    try {
      const result = await request<{
        awardedTokens?: number
        spentTokens?: number
      }>(
        route,
        {
          method: 'POST',
          body: json(payload),
          headers: { 'Idempotency-Key': pending.key },
        },
        participantId,
      )
      if (route === '/attendance') {
        localStorage.removeItem(pendingKey)
        const drawId = (payload as { drawId: string }).drawId
        latestAttendanceRequest.current += 1
        setAttendance((current) =>
          current?.participantId === participantId &&
          current.status.drawId === drawId
            ? { ...current, status: { ...current.status, checkedIn: true } }
            : current,
        )
        setNotice(
          route === '/attendance' && result.awardedTokens !== undefined
            ? `Check-in complete — ${result.awardedTokens} tokens added.`
            : message,
        )
        try {
          await refresh(participantId)
        } catch {
          // A committed check-in stays confirmed even if the page refresh fails.
        }
        return true
      }
      await refresh(participantId)
      if (
        route === '/purchases' &&
        (payload as { action?: string }).action === 'remove'
      )
        await refreshBets(participantId)
      localStorage.removeItem(pendingKey)
      setNotice(
        (route === '/places' || route === '/purchases') &&
          result.spentTokens !== undefined
          ? route === '/places'
            ? `Restaurant added or restored for ${result.spentTokens} tokens.`
            : (payload as { action?: string }).action === 'remove'
              ? `Restaurant banished for ${result.spentTokens} tokens.`
              : message
          : message,
      )
      return true
    } catch (caught) {
      if (
        route === '/attendance' &&
        caught instanceof ApiRequestError &&
        caught.code === 'ATTENDANCE_CLOSED'
      ) {
        const { drawId } = payload as { drawId: string }
        setAttendance((current) =>
          current?.participantId === participantId &&
          current.status.drawId === drawId
            ? { ...current, status: { ...current.status, open: false } }
            : current,
        )
        setCheckInTarget(null)
      }
      if (
        route === '/attendance' &&
        caught instanceof ApiRequestError &&
        caught.code === 'ALREADY_ATTENDED'
      ) {
        const drawId = (payload as { drawId: string }).drawId
        latestAttendanceRequest.current += 1
        setAttendance((current) =>
          current?.participantId === participantId &&
          current.status.drawId === drawId
            ? { ...current, status: { ...current.status, checkedIn: true } }
            : current,
        )
        try {
          const status = await request<AttendanceStatus>(
            '/attendance',
            {},
            participantId,
          )
          if (status.drawId === drawId && status.checkedIn) {
            setAttendance({ participantId, status })
            setNotice('You have already checked in for this lunch.')
            return true
          }
        } catch {
          // Keep the original request error visible if reconciliation fails.
        }
      }
      setError(
        caught instanceof Error
          ? caught.message
          : 'The action could not be completed.',
      )
      return false
    } finally {
      setBusy(false)
    }
  }

  async function login(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await request('/admin/session', {
        method: 'POST',
        body: json({ password: adminPassword }),
      })
      setAdminPassword('')
      await refreshAdmin()
      const status = await loadSetupStatus()
      if (status.completed) await loadToday()
      setNotice('Administrator tools unlocked.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Login failed.')
    } finally {
      setBusy(false)
    }
  }

  async function adminSave(
    route: string,
    method: string,
    payload: unknown,
    done: string,
  ) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      let headers: HeadersInit | undefined
      if (
        route === '/admin/token-corrections' ||
        route === '/admin/token-balances'
      ) {
        const key = `lunch-roller.${route.split('/').at(-1)}-request`
        const prior = sessionStorage.getItem(key)
        const candidate = prior ? (JSON.parse(prior) as Pending) : null
        const pending =
          candidate &&
          JSON.stringify(candidate.body) === JSON.stringify(payload) &&
          Date.now() - candidate.createdAt < 86400000
            ? candidate
            : { key: uuid(), route, body: payload, createdAt: Date.now() }
        sessionStorage.setItem(key, JSON.stringify(pending))
        headers = { 'Idempotency-Key': pending.key }
      }
      await request(route, { method, body: json(payload), headers })
      await refreshAdmin()
      const status = await loadSetupStatus()
      if (status.completed) {
        await refresh(participantId)
        if (
          ['/admin/draw-skip', '/admin/draw-pause', '/admin/schedule'].includes(
            route,
          )
        )
          await refreshBets(participantId)
      }
      setNotice(done)
      if (
        route === '/admin/token-corrections' ||
        route === '/admin/token-balances'
      )
        sessionStorage.removeItem(
          `lunch-roller.${route.split('/').at(-1)}-request`,
        )
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not save changes.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function completeFirstRunSetup() {
    if (busy || !admin || !setupStatus) return
    setFinishingSetup(true)
    setBusy(true)
    setError('')
    try {
      const status = await request<SetupStatus>('/admin/setup/complete', {
        method: 'POST',
      })
      setSetupStatus(status)
      setParticipants(
        (await request<{ participants: Participant[] }>('/participants'))
          .participants,
      )
      setEntryStage('name')
      setNotice('Setup is complete. Choose your name to enter the lunch wheel.')
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not complete setup.',
      )
      await loadSetupStatus().catch(() => undefined)
      await refreshAdmin().catch(() => undefined)
    } finally {
      setFinishingSetup(false)
      setBusy(false)
    }
  }

  async function togglePush() {
    if (pushBusyRef.current) return
    pushBusyRef.current = true
    setPushBusy(true)
    setError('')
    try {
      if (
        !('Notification' in window) ||
        !('serviceWorker' in navigator) ||
        !('PushManager' in window)
      ) {
        throw new Error('Push notifications are not supported by this browser.')
      }
      if (pushConfigLoaded && !pushPublicKey)
        throw new Error('Push notifications are not configured yet.')
      if (!participantId)
        throw new Error('Choose your name before enabling notifications.')
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setPushOn(false)
        throw new Error(
          'Notifications were not enabled. You can still play without them.',
        )
      }
      const config = pushConfigLoaded
        ? { publicKey: pushPublicKey }
        : await request<{ publicKey: string | null }>('/push-config')
      if (!config.publicKey)
        throw new Error('Push notifications are not configured yet.')
      const registration = await navigator.serviceWorker.ready
      if (!registration.pushManager)
        throw new Error('Push notifications are not supported by this browser.')
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: Uint8Array.from(
          atob(config.publicKey.replace(/-/g, '+').replace(/_/g, '/')),
          (c) => c.charCodeAt(0),
        ),
      })
      const result = await request<{ id: string }>(
        '/push-subscriptions',
        { method: 'POST', body: json(subscription.toJSON()) },
        participantId,
      )
      localStorage.setItem('lunch-roller.push-subscription', result.id)
      localStorage.setItem('lunch-roller.push-participant-id', participantId)
      setPushOn(true)
      setNotice('Lunch and token alerts enabled for this browser.')
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not enable notifications.',
      )
    } finally {
      pushBusyRef.current = false
      setPushBusy(false)
    }
  }

  async function disablePush() {
    if (pushBusyRef.current) return
    pushBusyRef.current = true
    setPushBusy(true)
    try {
      const id = localStorage.getItem('lunch-roller.push-subscription')
      if (id && participantId)
        await request(
          `/push-subscriptions/${id}`,
          { method: 'DELETE' },
          participantId,
        )
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.ready
        await registration.pushManager
          ?.getSubscription()
          .then((subscription) => subscription?.unsubscribe())
      }
      localStorage.removeItem('lunch-roller.push-subscription')
      localStorage.removeItem('lunch-roller.push-participant-id')
      setPushOn(false)
      setNotice('Lunch notifications disabled.')
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not disable notifications.',
      )
    } finally {
      pushBusyRef.current = false
      setPushBusy(false)
    }
  }

  const recentLedger = useMemo(
    () => recentLedgerRows(wallet?.ledger ?? []),
    [wallet],
  )
  const currentName = participants.find(
    (person) => person.id === participantId,
  )?.name
  const displayedAttendance =
    attendance?.participantId === participantId &&
    (!savedResult || attendance.status.drawId === savedResult.id)
      ? attendance.status
      : null
  const displayedDrawId = displayedAttendance?.drawId
  const attendanceWinner =
    displayedAttendance?.placeName && displayedAttendance.localDate
      ? {
          placeName: displayedAttendance.placeName,
          localDate: displayedAttendance.localDate,
        }
      : null
  const canCheckIn = Boolean(
    displayedDrawId &&
      !liveReveal &&
      displayedAttendance?.open &&
      !displayedAttendance.checkedIn &&
      (!displayedAttendance.closesAt ||
        getServerNow() < Date.parse(displayedAttendance.closesAt)),
  )
  const wheelTargetDate = today?.wheel.localDate
  const wheelTargetLabel = wheelTargetDate
    ? calendarDateLabel(wheelTargetDate)
    : ''

  const closeCheckInDialog = useCallback(() => {
    setCheckInTarget(null)
    window.setTimeout(() => checkInTrigger.current?.focus(), 0)
  }, [])

  async function removeParticipant() {
    if (!removeTarget || busy) return
    const person = removeTarget
    setBusy(true)
    setError('')
    try {
      const result = await request<ParticipantRemoval>(
        `/admin/participants/${person.id}`,
        { method: 'DELETE' },
      )
      setRemoveTarget(null)
      await refreshAdmin()
      await refresh(participantId)
      setNotice(
        result.action === 'deleted'
          ? `${person.name} was permanently deleted.`
          : `${person.name} was archived; history was preserved.`,
      )
      window.setTimeout(
        () => document.querySelector<HTMLElement>('.admin-tool-card')?.focus(),
        0,
      )
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not remove this person.',
      )
    } finally {
      setBusy(false)
    }
  }

  const activePeople = allParticipants.filter((person) => person.active).length
  const activePlaces = places.filter((place) => place.active).length
  const restaurantOddsTotal = restaurantOdds.reduce(
    (total, place) => total + Number(restaurantOddsDraft[place.placeId]),
    0,
  )
  const selectedOddsCount = restaurantOdds.filter((place) =>
    selectedOddsPlaceIds.includes(place.placeId),
  ).length
  const restaurantOddsAreValid =
    restaurantOdds.length > 0 &&
    restaurantOdds.every((place) => {
      const percent = Number(restaurantOddsDraft[place.placeId])
      return Number.isFinite(percent) && percent > 0 && percent <= 100
    }) &&
    Math.abs(restaurantOddsTotal - 100) <= 0.01
  const updateRestaurantOdds = (placeId: string, rawPercent: string) => {
    if (!rawPercent) {
      setRestaurantOddsDraft({ ...restaurantOddsDraft, [placeId]: '' })
      return
    }
    const percent = Number(rawPercent)
    if (!Number.isFinite(percent) || percent <= 0) {
      setRestaurantOddsDraft({ ...restaurantOddsDraft, [placeId]: rawPercent })
      return
    }
    setRestaurantOddsDraft(
      redistributeRestaurantOdds(
        restaurantOdds,
        restaurantOddsDraft,
        placeId,
        percent,
      ),
    )
  }
  const entryGate = (
    <>
      {entryStage === 'loading' ? (
        <section
          className="setup-card"
          data-testid="setup-loading"
          aria-live="polite"
        >
          <p className="eyebrow">WELCOME TO GAMBLING ABOUT LUNCH</p>
          <h2>Checking lunch setup…</h2>
          {pollingError && (
            <>
              <p role="alert">{pollingError}</p>
              <button
                type="button"
                className="button button-light"
                onClick={() => window.location.reload()}
              >
                Retry
              </button>
            </>
          )}
        </section>
      ) : entryStage === 'name' ? (
        <section className="setup-card" data-testid="name-picker">
          <Readiness />
          <p className="eyebrow">YOUR SEAT AT THE TABLE</p>
          <h2>Choose your name</h2>
          <p className="muted">
            Pick your name from the active team roster. This browser remembers
            your choice; you can change it at any time.
          </p>
          <form className="setup-form" onSubmit={selectParticipant}>
            <label htmlFor="entry-name">Your name</label>
            <select
              id="entry-name"
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              required
            >
              <option value="">Choose your name</option>
              {participants.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="button button-dark"
              disabled={busy || !nameDraft}
            >
              Enter lunch wheel
            </button>
          </form>
          {error && (
            <p className="setup-error" role="alert">
              {error}
            </p>
          )}
        </section>
      ) : (
        <section
          className={`setup-card${admin ? ' setup-card-wide' : ''}`}
          data-testid="setup-admin-login"
        >
          <p className="eyebrow">WELCOME TO GAMBLING ABOUT LUNCH</p>
          <h2>Set up your lunch wheel</h2>
          <p className="muted">
            An administrator needs to add the team and lunch places before
            anyone can enter.
          </p>
          {!admin ? (
            <form className="setup-form" onSubmit={login}>
              <label htmlFor="first-run-password">Administrator password</label>
              <input
                id="first-run-password"
                type="password"
                value={adminPassword}
                onChange={(event) => setAdminPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
              <button
                type="submit"
                className="button button-dark"
                disabled={busy || !adminPassword}
              >
                Sign in as administrator
              </button>
            </form>
          ) : (
            <div className="setup-admin-content">
              <h3>Build your lunch wheel</h3>
              <div className="setup-counts" aria-live="polite">
                <span>
                  {activePeople} active{' '}
                  {activePeople === 1 ? 'person' : 'people'}
                </span>
                <span>
                  {activePlaces} active{' '}
                  {activePlaces === 1 ? 'place' : 'places'}
                </span>
              </div>
              <div className="setup-columns">
                <section className="setup-step">
                  <h4>People</h4>
                  <form
                    className="setup-form"
                    onSubmit={(event) => {
                      event.preventDefault()
                      const form = event.currentTarget
                      const name = new FormData(form)
                        .get('setup-person')
                        ?.toString()
                        .trim()
                      if (name)
                        void adminSave(
                          '/admin/participants',
                          'POST',
                          { name },
                          'Person added.',
                        ).then(() => form.reset())
                    }}
                  >
                    <label htmlFor="setup-person">New team member name</label>
                    <input
                      id="setup-person"
                      name="setup-person"
                      placeholder="Person’s name"
                      maxLength={100}
                      required
                    />
                    <button
                      type="submit"
                      className="button button-light"
                      disabled={busy}
                    >
                      Add person
                    </button>
                  </form>
                  <ul className="setup-roster">
                    {allParticipants
                      .filter((person) => person.active)
                      .map((person) => (
                        <li key={person.id}>{person.name}</li>
                      ))}
                  </ul>
                </section>
                <section className="setup-step">
                  <h4>Lunch places</h4>
                  <form
                    className="setup-form"
                    onSubmit={(event) => {
                      event.preventDefault()
                      const name = setupPlaceName.trim()
                      if (name)
                        void adminSave(
                          '/admin/places',
                          'POST',
                          { name, healthLevel: setupHealthLevel },
                          'Place added.',
                        ).then(() => setSetupPlaceName(''))
                    }}
                  >
                    <label htmlFor="setup-place">New lunch place</label>
                    <input
                      id="setup-place"
                      value={setupPlaceName}
                      onChange={(event) =>
                        setSetupPlaceName(event.target.value)
                      }
                      placeholder="Lunch place name"
                      maxLength={100}
                      required
                    />
                    <div className="place-create-actions">
                      <button
                        type="submit"
                        className="button button-light"
                        disabled={busy || !setupPlaceName.trim()}
                      >
                        Add place
                      </button>
                      <HealthSelect
                        label="New place health level"
                        value={setupHealthLevel}
                        onChange={setSetupHealthLevel}
                        disabled={busy}
                      />
                    </div>
                  </form>
                  <ul className="setup-roster">
                    {places
                      .filter((place) => place.active)
                      .map((place) => (
                        <li key={place.id}>
                          <span>{place.name}</span>{' '}
                          <HealthBadge level={place.healthLevel} />
                        </li>
                      ))}
                  </ul>
                </section>
              </div>
              <section className="setup-step setup-schedule">
                <h4>Draw schedule</h4>
                <div className="setup-schedule-fields">
                  <label>
                    Time
                    <input
                      type="time"
                      value={schedule.time}
                      onChange={(event) =>
                        setSchedule({ ...schedule, time: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    Timezone
                    <input
                      value={schedule.timezone}
                      onChange={(event) =>
                        setSchedule({
                          ...schedule,
                          timezone: event.target.value,
                        })
                      }
                    />
                  </label>
                </div>
                <fieldset
                  className="weekday-options"
                  aria-label="Draw weekdays"
                >
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(
                    (day, index) => {
                      const weekday = index + 1
                      return (
                        <label key={day}>
                          <input
                            type="checkbox"
                            checked={schedule.weekdays.includes(weekday)}
                            onChange={(event) =>
                              setSchedule({
                                ...schedule,
                                weekdays: event.target.checked
                                  ? [...schedule.weekdays, weekday].sort()
                                  : schedule.weekdays.filter(
                                      (value) => value !== weekday,
                                    ),
                              })
                            }
                          />
                          {day}
                        </label>
                      )
                    },
                  )}
                </fieldset>
                <button
                  type="button"
                  className="button button-light"
                  disabled={busy}
                  onClick={() =>
                    void adminSave(
                      '/admin/schedule',
                      'PUT',
                      schedule,
                      'Schedule saved.',
                    )
                  }
                >
                  Save schedule
                </button>
              </section>
              <button
                type="button"
                className="button button-dark setup-finish"
                data-testid="setup-complete"
                disabled={
                  busy || finishingSetup || activePeople < 1 || activePlaces < 1
                }
                onClick={() => void completeFirstRunSetup()}
              >
                {finishingSetup ? 'Finishing setup…' : 'Finish setup'}
              </button>
              <p className="muted setup-hint">
                You need at least one active person and one active lunch place.
              </p>
            </div>
          )}
          {error && (
            <p className="setup-error" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
    </>
  )

  return (
    <main
      className={`site-shell${entryStage === 'game' ? '' : ' setup-shell'}`}
    >
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Gambling about lunch home">
          <Image
            className="brand-logo"
            src="/android-chrome-192x192.png"
            alt=""
            width={192}
            height={192}
            priority
          />
          <h1 className="brand-title">Gambling about lunch</h1>
        </a>
        <nav className="top-nav" aria-label="Primary navigation">
          <Link href="/" aria-current="page">
            Wheel
          </Link>
          <Link href="/suggestions">Suggestion board</Link>
        </nav>
        <div className="top-actions">
          <ThemeToggle />
          <RulesHelp
            today={today}
            window={currentBets?.window ?? null}
            onRefresh={loadToday}
          />
          <span className="date-chip">
            {entryStage === 'setup'
              ? 'FIRST-RUN SETUP'
              : (today?.localDate ?? 'TODAY')}{' '}
            · {today?.schedule.timezone ?? 'Europe/Dublin'}
          </span>
          {entryStage === 'game' && currentName && (
            <button
              type="button"
              className="quiet-link"
              data-testid="change-name"
              onClick={changeName}
            >
              Change name
            </button>
          )}
          {(entryStage === 'name' || entryStage === 'game') && (
            <button
              type="button"
              className="quiet-link"
              onClick={() => {
                const disclosure = adminDisclosure.current
                if (!disclosure) return
                disclosure.open = true
                window.requestAnimationFrame(() => {
                  disclosure.scrollIntoView({ block: 'nearest' })
                  disclosure
                    .querySelector<HTMLElement>(
                      '#admin-password, .admin-section-nav a',
                    )
                    ?.focus({ preventScroll: true })
                })
              }}
            >
              Admin
            </button>
          )}
        </div>
      </header>

      {entryStage === 'game' && today?.wheel.localDate && (
        <CountdownBanner
          localDate={
            liveResult && today.result
              ? today.result.localDate
              : (nextSpinDate ?? today.wheel.localDate)
          }
          drawTime={today.schedule.time}
          timezone={today.schedule.timezone}
          window={currentBets?.window ?? null}
          fallbackCutoffMinutes={today.preferences.bettingCloseMinutes}
          getServerNow={getServerNow}
          resumeDate={today.pause?.resumeDate}
          spinning={liveReveal}
          winner={today.result ?? attendanceWinner}
        />
      )}

      {entryStage !== 'game' ? (
        entryGate
      ) : (
        <>
          <section
            className={mainView === 'wheel' ? 'hero hero-wheel' : 'hero'}
            id="top"
            aria-label="Lunch workspace"
          >
            <div className="wheel-card">
              <div
                className="workspace-tabs"
                role="tablist"
                aria-label="Lunch workspace"
              >
                {workspaceViews.map((view) => (
                  <button
                    key={view}
                    id={`${view}-tab`}
                    type="button"
                    role="tab"
                    aria-selected={mainView === view}
                    aria-controls={`${view}-panel`}
                    tabIndex={mainView === view ? 0 : -1}
                    onClick={() => setMainView(view)}
                    onKeyDown={(event) => {
                      if (
                        !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(
                          event.key,
                        )
                      )
                        return
                      event.preventDefault()
                      const viewIndex = workspaceViews.indexOf(view)
                      const next =
                        event.key === 'Home'
                          ? 'wheel'
                          : event.key === 'End'
                            ? 'standings'
                            : (workspaceViews[
                                (viewIndex +
                                  (event.key === 'ArrowLeft' ? -1 : 1) +
                                  workspaceViews.length) %
                                  workspaceViews.length
                              ] ?? 'wheel')
                      setMainView(next)
                      document.getElementById(`${next}-tab`)?.focus()
                    }}
                  >
                    {view === 'wheel'
                      ? 'The wheel'
                      : view === 'activity'
                        ? 'Activity'
                        : 'Token standings'}
                  </button>
                ))}
              </div>
              {celebration && mainView === 'wheel' && (
                <WinnerCelebration
                  key={celebration.id}
                  winner={celebration}
                  onClose={closeCelebration}
                />
              )}
              <div
                id="wheel-panel"
                role="tabpanel"
                tabIndex={0}
                aria-labelledby="wheel-tab"
                hidden={mainView !== 'wheel'}
              >
                <div className="wheel-wrap">
                  <div
                    className="pointer"
                    aria-hidden="true"
                    style={{
                      color: opening ? 'var(--opening-pointer)' : pointerColor,
                    }}
                  />
                  <div
                    ref={wheelRef}
                    data-spin-phase={
                      liveReveal ? 'live' : spin ? 'replay' : 'settled'
                    }
                    data-landing-rotation={
                      savedResult
                        ? animationPlan(savedResult).rotation
                        : undefined
                    }
                    className={`wheel ${spin ? 'wheel-spinning' : ''}`}
                    data-testid="lunch-wheel"
                    style={{
                      background: gradient,
                      transform: `rotate(${wheelRotation}deg)`,
                    }}
                    role="img"
                    aria-description={slices
                      .map((slice) => `${slice.name} ${slice.chance}`)
                      .join(', ')}
                    aria-label={
                      wheelOptions.length
                        ? `Wheel with ${wheelOptions.length} lunch places, sized by ${activeReplay ? 'the saved draw' : 'live odds for the next scheduled draw'}`
                        : 'Empty lunch wheel'
                    }
                  >
                    {matchingEdges.map((slice) => (
                      <span
                        key={slice.placeId}
                        className="wheel-colour-divider"
                        aria-hidden="true"
                        style={{
                          backgroundColor: slice.ink,
                          transform: `rotate(${slice.start}deg)`,
                        }}
                      />
                    ))}
                    {visibleSlices.map((slice) => {
                      const leftSide = (slice.mid + wheelRotation) % 360 > 180
                      const narrow = slice.probability < 0.05
                      return (
                        <span
                          className={
                            narrow
                              ? 'wheel-label wheel-label-narrow'
                              : 'wheel-label'
                          }
                          key={slice.placeId}
                          title={slice.name}
                          style={{
                            color: slice.ink,
                            fontSize: narrow
                              ? `clamp(10px, ${Math.max(1.35, slice.probability * 65)}cqw, 20px)`
                              : undefined,
                            transform: `translate(-50%, -50%) rotate(${slice.mid}deg) translateY(${narrow ? -35 : -30}cqw) rotate(${leftSide ? 90 : -90}deg)`,
                          }}
                        >
                          <span
                            className="wheel-label-name"
                            style={
                              slice.probability < 0.015
                                ? { backgroundColor: slice.color }
                                : undefined
                            }
                            title={`${slice.name} · ${slice.chance}`}
                          >
                            {slice.name}
                          </span>
                          {slice.probability >= 0.075 && (
                            <span
                              className={`wheel-label-chance${slice.probability < 0.11 ? ' wheel-label-chance-compact' : ''}`}
                            >
                              {slice.chance}
                            </span>
                          )}
                        </span>
                      )
                    })}
                  </div>
                  <button
                    type="button"
                    className="wheel-hub"
                    disabled={!today?.result || spin || Boolean(celebration)}
                    onClick={replayResult}
                    aria-label={
                      today?.result
                        ? "Replay today's result"
                        : 'Waiting for the scheduled draw'
                    }
                    title={
                      today?.result
                        ? 'Replay the saved result'
                        : 'The next draw runs on the schedule'
                    }
                  >
                    <span aria-hidden="true">{today?.result ? '↻' : '◷'}</span>
                  </button>
                </div>
                <span
                  className="visually-hidden"
                  role="status"
                  aria-live="polite"
                >
                  {liveReveal ? 'Watch the pointer…' : null}
                  <span
                    data-testid="wheel-target"
                    data-target-date={
                      activeReplay && today?.result
                        ? today.result.localDate
                        : wheelTargetDate
                    }
                  >
                    {liveReveal
                      ? 'Watch the pointer…'
                      : activeReplay && today?.result
                        ? `Saved pick · ${today.result.localDate}`
                        : showingTodayResult && today?.result
                          ? `Today's winning position · ${today.result.localDate}`
                          : today?.pause
                            ? `Wheel paused until ${today.pause.resumeDate} · next roll ${wheelTargetLabel} at ${today.schedule.time}`
                            : today?.status === 'skipped'
                              ? `Roll skipped for an event · next roll ${wheelTargetLabel} at ${today.schedule.time}`
                              : wheelTargetLabel
                                ? `Scheduled for ${wheelTargetLabel} at ${today?.schedule.time ?? ''}`
                                : 'Loading schedule'}
                  </span>
                </span>
              </div>
              <div
                id="activity-panel"
                role="tabpanel"
                tabIndex={0}
                aria-labelledby="activity-tab"
                hidden={mainView !== 'activity'}
              >
                {mainView === 'activity' && today && (
                  <DailyActivity
                    participantId={participantId}
                    localDate={today.localDate}
                    nextDrawDate={
                      currentBets?.window.localDate ?? today.wheel.localDate
                    }
                  />
                )}
              </div>
              <div
                id="standings-panel"
                role="tabpanel"
                tabIndex={0}
                aria-labelledby="standings-tab"
                hidden={mainView !== 'standings'}
              >
                {mainView === 'standings' && (
                  <TokenOverview participantId={participantId} />
                )}
              </div>
            </div>
            {pollingError && (
              <p className="refresh-error" role="status" aria-live="polite">
                {pollingError}
              </p>
            )}
          </section>

          <section
            className="play-grid"
            aria-label="Lunch wheel and member controls"
          >
            <section
              className="panel betting-card"
              id="betting-controls"
              aria-labelledby="betting-heading"
            >
              <div className="section-heading">
                <div>
                  <h2 id="betting-heading">Bet on lunch</h2>
                </div>
                {currentBets && (
                  <span
                    className={`bet-market-state${betWindowOpen ? ' is-open' : ''}`}
                  >
                    {betWindowOpen
                      ? 'Open'
                      : wheelActivityPaused
                        ? 'Paused'
                        : 'Closed'}
                  </span>
                )}
              </div>
              {!currentBets ? (
                <p className="empty-note" role={betError ? 'alert' : 'status'}>
                  {betError || 'Loading betting window…'}
                </p>
              ) : (
                <>
                  <p className="muted">
                    {betWindowOpen
                      ? `Bet on ${currentBets.window.localDate}. Changes close ${currentBets.window.cutoffLocalDate} at ${currentBets.window.cutoffLocalTime} (${currentBets.window.timezone}).`
                      : wheelActivityPaused
                        ? wheelPauseMessage
                        : `Betting for ${currentBets.window.localDate} is closed.`}
                  </p>
                  {currentBets.bets.length > 0 && (
                    <div className="current-bets-list">
                      <h3>Your bets</h3>
                      {currentBets.bets.map((bet) => (
                        <div className="current-bet-note" key={bet.id}>
                          <span>
                            {bet.stake} tokens on{' '}
                            <strong>{bet.placeName}</strong>
                          </span>
                          <span className="bet-actions">
                            <button
                              className="button button-light"
                              type="button"
                              aria-label={`Edit bet on ${bet.placeName}`}
                              disabled={betBusy || !betWindowOpen}
                              onClick={() => {
                                editingBetIdRef.current = bet.id
                                setEditingBetId(bet.id)
                                setBetPlaceDraft(bet.placeId)
                                setBetStakeDraft(String(bet.stake))
                                betDraftDirty.current = false
                              }}
                            >
                              Edit
                            </button>
                            <button
                              className="button button-light"
                              type="button"
                              aria-label={`Cancel bet on ${bet.placeName}`}
                              disabled={betBusy || !betWindowOpen}
                              onClick={() => void cancelBet(bet.id)}
                            >
                              Cancel
                            </button>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {editingBetId && editedBet && canCreateBet && (
                    <button
                      type="button"
                      className="quiet-link"
                      disabled={betBusy}
                      onClick={() => {
                        editingBetIdRef.current = null
                        setEditingBetId(null)
                        betDraftDirty.current = false
                        setBetStakeDraft('1')
                        setBetPlaceDraft('')
                      }}
                    >
                      Add another bet
                    </button>
                  )}
                  {(editedBet || canCreateBet) && (
                    <form
                      className="bet-form"
                      onSubmit={(event) => void saveBet(event)}
                    >
                      <label>
                        Lunch place
                        <select
                          id="bet-place"
                          value={betPlaceDraft}
                          onChange={(event) => {
                            betDraftDirty.current = true
                            setBetPlaceDraft(event.target.value)
                          }}
                          disabled={
                            betBusy || !betWindowOpen || !today?.odds.length
                          }
                        >
                          <option value="">Choose a place</option>
                          {(today?.odds ?? []).map((option) => (
                            <option
                              key={option.placeId}
                              value={option.placeId}
                              disabled={option.probability <= 0}
                            >
                              {option.name} · {wheelChance(option.probability)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Stake
                        <span className="bet-stake-field">
                          <input
                            id="bet-stake"
                            type="number"
                            min="1"
                            max={betDraftBalance}
                            step="1"
                            inputMode="numeric"
                            value={betStakeDraft}
                            onChange={(event) => {
                              betDraftDirty.current = true
                              setBetStakeDraft(event.target.value)
                            }}
                            disabled={betBusy || !betWindowOpen}
                            aria-describedby="bet-balance-help"
                          />
                          <span>tokens</span>
                        </span>
                      </label>
                      <p className="bet-balance-help" id="bet-balance-help">
                        Available to spend: {wallet?.balance ?? '—'} tokens
                        {editedBet
                          ? ` · ${editedBet.stake} already reserved on this bet`
                          : currentBets.bets.length > 0
                            ? ` · ${currentBets.bets.reduce((total, bet) => total + bet.stake, 0).toLocaleString()} reserved across ${currentBets.bets.length} bet${currentBets.bets.length === 1 ? '' : 's'}`
                            : ''}
                      </p>
                      <fieldset
                        className="bet-stake-presets"
                        disabled={betBusy || !betWindowOpen}
                      >
                        <legend>Quick stake</legend>
                        {[1, 5, 10].map((amount) => (
                          <button
                            key={amount}
                            className="bet-stake-preset"
                            type="button"
                            disabled={amount > betDraftBalance}
                            aria-pressed={Number(betStakeDraft) === amount}
                            onClick={() => {
                              betDraftDirty.current = true
                              setBetStakeDraft(String(amount))
                            }}
                          >
                            {amount}
                          </button>
                        ))}
                        <button
                          className="bet-stake-preset"
                          type="button"
                          disabled={betDraftBalance < 1}
                          aria-pressed={
                            Number(betStakeDraft) === betDraftBalance
                          }
                          onClick={() => {
                            betDraftDirty.current = true
                            setBetStakeDraft(String(betDraftBalance))
                          }}
                        >
                          Max
                        </button>
                      </fieldset>
                      {(() => {
                        const probability = today?.odds.find(
                          (option) => option.placeId === betPlaceDraft,
                        )?.probability
                        if (probability === undefined) return null
                        const stake = Number(betStakeDraft)
                        const gross =
                          probability > 0 &&
                          Number.isSafeInteger(stake) &&
                          stake > 0
                            ? Math.min(
                                2147483647,
                                Math.floor(stake / probability),
                              )
                            : null
                        return (
                          <div className="bet-estimate" aria-live="polite">
                            <div>
                              <span>Chance</span>
                              <strong>{wheelChance(probability)}</strong>
                            </div>
                            <div>
                              <span>Return if won</span>
                              <strong>
                                {gross === null
                                  ? '—'
                                  : `${gross.toLocaleString()} tokens`}
                              </strong>
                            </div>
                            <div>
                              <span>Net gain</span>
                              <strong>
                                {gross === null
                                  ? '—'
                                  : `${(gross - stake).toLocaleString()} tokens`}
                              </strong>
                            </div>
                          </div>
                        )
                      })()}
                      <div className="bet-actions">
                        <button
                          className="button button-yellow"
                          type="submit"
                          disabled={
                            betBusy ||
                            !participantId ||
                            !betWindowOpen ||
                            !today?.odds.length ||
                            !betPlaceDraft ||
                            !Number.isSafeInteger(Number(betStakeDraft)) ||
                            Number(betStakeDraft) < 1 ||
                            Number(betStakeDraft) > betDraftBalance
                          }
                        >
                          {betBusy
                            ? 'Saving…'
                            : editedBet
                              ? 'Update bet'
                              : 'Place bet'}
                        </button>
                        {editedBet && currentBets.maxBetsPerPlayer === 1 && (
                          <button
                            className="button button-light"
                            type="button"
                            onClick={() => void cancelBet(editedBet.id)}
                            disabled={betBusy || !betWindowOpen}
                          >
                            Cancel bet
                          </button>
                        )}
                      </div>
                    </form>
                  )}
                  {!canCreateBet && !editedBet && (
                    <p className="muted" role="status">
                      You have reached the limit of{' '}
                      {currentBets.maxBetsPerPlayer} bets for this draw. Edit or
                      cancel one to make room.
                    </p>
                  )}
                </>
              )}
              {betError && (
                <p className="bet-message bet-error" role="alert">
                  {betError}
                </p>
              )}
              {betNotice && (
                <p className="bet-message" role="status" aria-live="polite">
                  {betNotice}
                </p>
              )}
              {currentBets && betPlaceDraft && (
                <p className="bet-estimate-note">
                  The return includes your stake. Payouts use the odds at the
                  draw.
                </p>
              )}
            </section>

            <div className="panel roster-panel" id="member-controls">
              <div className="section-heading">
                <h2>Your seat</h2>
              </div>
              <div className="member-status">
                <div>
                  <span className="status-label">YOU ARE</span>
                  <strong>{currentName ?? 'No one yet'}</strong>
                </div>
                <div className="balance">
                  <span className="status-label">YOUR TOKENS</span>
                  <strong>
                    {wallet?.balance ?? '—'} <span>✳</span>
                  </strong>
                </div>
              </div>
              {displayedAttendance?.checkedIn && (
                <p
                  ref={checkInConfirmation}
                  tabIndex={-1}
                  className="check-in-confirmation"
                  data-testid="check-in-confirmation"
                  role="status"
                  aria-live="polite"
                >
                  Checked in for {attendanceWinner?.placeName ?? 'this lunch'}.
                </p>
              )}
              {!displayedAttendance?.checkedIn && (
                <p className="check-in-help" id="check-in-help">
                  {liveReveal ? (
                    'Check-in opens after the result.'
                  ) : attendanceWinner && displayedAttendance?.open ? (
                    <>
                      Check in for <strong>{attendanceWinner.placeName}</strong>{' '}
                      · {calendarDateLabel(attendanceWinner.localDate)}.{' '}
                      {displayedAttendance.closesAt && (
                        <>
                          Closes{' '}
                          {new Intl.DateTimeFormat('en-GB', {
                            weekday: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                            timeZone: today?.schedule.timezone,
                            timeZoneName: 'short',
                          }).format(new Date(displayedAttendance.closesAt))}
                          .
                        </>
                      )}
                    </>
                  ) : !displayedAttendance ? (
                    'Checking attendance…'
                  ) : displayedDrawId ? (
                    'Check-in closed when betting closed for the next spin.'
                  ) : (
                    'Check in after the first draw to earn tokens.'
                  )}
                </p>
              )}
              <div className="button-row">
                <button
                  type="button"
                  className="button button-yellow"
                  data-testid="check-in"
                  aria-describedby={
                    !displayedAttendance?.checkedIn
                      ? 'check-in-help'
                      : undefined
                  }
                  aria-haspopup="dialog"
                  disabled={busy || !participantId || !canCheckIn}
                  onClick={(event) => {
                    if (!displayedDrawId) return
                    setError('')
                    checkInTrigger.current = event.currentTarget
                    setCheckInTarget(displayedDrawId)
                  }}
                >
                  {displayedAttendance?.checkedIn ? (
                    'Checked in'
                  ) : (
                    <>
                      Check in <span>+{currentEconomy.attendanceReward} ✳</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className="button button-light"
                  disabled={
                    pushBusy ||
                    !participantId ||
                    (!pushOn && (!pushConfigLoaded || !pushPublicKey)) ||
                    (!pushOn &&
                      (typeof window === 'undefined' ||
                        !('Notification' in window) ||
                        !('serviceWorker' in navigator) ||
                        !('PushManager' in window)))
                  }
                  onClick={() =>
                    pushOn ? void disablePush() : void togglePush()
                  }
                  data-testid="push-opt-in"
                >
                  {pushBusy
                    ? 'Updating alerts…'
                    : pushOn
                      ? 'Turn alerts off'
                      : 'Get lunch and token alerts'}
                </button>
              </div>
              {pushConfigLoaded && !pushPublicKey && !pushOn && (
                <p className="check-in-pledge">
                  Lunch and token alerts are not configured yet.
                </p>
              )}
              <TokenTransfer
                key={participantId}
                participantId={participantId}
                participants={participants}
                balance={wallet?.balance ?? 0}
                busy={busy}
                onSend={(body, message) => mutate('/transfers', body, message)}
              />
            </div>

            <RestaurantSidebar
              participantId={participantId}
              odds={odds}
              colorByPlace={colorByPlace}
              checkIns={today?.restaurantCheckIns ?? []}
              positions={currentInfluence?.places ?? []}
              window={currentInfluence?.window ?? null}
              economy={currentEconomy}
              balance={wallet?.balance ?? 0}
              busy={busy}
              influenceBusy={influenceBusy}
              influenceError={influenceError}
              identityReady={Boolean(participantId) && !wheelActivityPaused}
              pausedMessage={wheelActivityPaused ? wheelPauseMessage : ''}
              onRetry={() => void refresh(participantId).catch(() => undefined)}
              onChangeInfluence={changeInfluence}
              onRefund={refundSpot}
              onBanish={(placeId, name) => {
                if (
                  window.confirm(
                    `Banish ${name} from the wheel for ${currentEconomy.removePlaceCost} tokens? This is final for this restaurant; pending boosts, reductions, and bets will be refunded. You can restore it later by adding the same name.`,
                  )
                )
                  void mutate(
                    '/purchases',
                    { placeId, action: 'remove' },
                    'Restaurant banished.',
                  )
              }}
              onAddPlace={(name, healthLevel) =>
                mutate(
                  '/places',
                  { name, healthLevel },
                  `New lunch place added for ${currentEconomy.addPlaceCost} tokens.`,
                )
              }
            />
            <div className="panel token-activity-panel" id="token-activity">
              <div className="ledger">
                <div className="ledger-heading">
                  <div>
                    <h2>Token activity</h2>
                  </div>
                  {wallet && wallet.ledger.length > recentLedger.length && (
                    <button
                      type="button"
                      className="ledger-toggle"
                      aria-expanded={showAllLedger}
                      aria-controls="token-ledger"
                      onClick={() => setShowAllLedger((showing) => !showing)}
                    >
                      {showAllLedger ? 'Show recent' : 'Show all'}
                    </button>
                  )}
                </div>
                <dl className="wallet-summary" aria-label="Wallet totals">
                  <div>
                    <dt>Available to spend</dt>
                    <dd>
                      {wallet
                        ? `${wallet.balance.toLocaleString()} tokens`
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Reserved in open bets</dt>
                    <dd>
                      {wallet
                        ? `${(wallet.bets ?? [])
                            .filter((bet) => bet.status === 'open')
                            .reduce((total, bet) => total + bet.stake, 0)
                            .toLocaleString()} tokens`
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>In boosts and reductions</dt>
                    <dd>
                      {wallet?.reservedInfluence !== undefined
                        ? `${wallet.reservedInfluence.toLocaleString()} tokens`
                        : '—'}
                    </dd>
                  </div>
                </dl>
                {wallet?.ledger.length ? (
                  <div id="token-ledger">
                    {(showAllLedger ? wallet.ledger : recentLedger).map(
                      (entry) => (
                        <div className="ledger-row" key={entry.id}>
                          <TokenEntryDescription entry={entry} />
                          <span className="ledger-date">
                            <time dateTime={entry.createdAt}>
                              {new Intl.DateTimeFormat(undefined, {
                                dateStyle: 'short',
                                timeStyle: 'short',
                                timeZone: today?.schedule.timezone ?? 'UTC',
                              }).format(new Date(entry.createdAt))}
                            </time>
                          </span>
                          <strong className={entry.delta > 0 ? 'positive' : ''}>
                            {moneyLabel(entry.delta)}
                          </strong>
                        </div>
                      ),
                    )}
                  </div>
                ) : (
                  <p className="empty-note">
                    Your token activity will show up here.
                  </p>
                )}
              </div>
              <WalletBets bets={wallet?.bets ?? []} />
              <TeamActivity
                participants={participants}
                currentParticipantId={participantId}
                timezone={today?.schedule.timezone ?? 'UTC'}
              />
            </div>
          </section>
        </>
      )}
      {(entryStage === 'name' || entryStage === 'game') && (
        <details className="admin-disclosure" id="admin" ref={adminDisclosure}>
          <summary>Admin tools</summary>
          <section className="admin-section">
            <div className="admin-intro">
              <p className="eyebrow">THE BACK OFFICE</p>
              <h2>Admin tools</h2>
              <p>Keep the roster, lunch spots and schedule in good order.</p>
            </div>
            {!admin ? (
              <form className="admin-login" onSubmit={login}>
                <label htmlFor="admin-password">Administrator password</label>
                <div className="inline-form">
                  <input
                    id="admin-password"
                    type="password"
                    value={adminPassword}
                    onChange={(event) => setAdminPassword(event.target.value)}
                    autoComplete="current-password"
                  />
                  <button
                    type="submit"
                    className="button button-dark"
                    disabled={busy || !adminPassword}
                  >
                    Unlock
                  </button>
                </div>
              </form>
            ) : (
              <div className="admin-tools">
                <nav className="admin-section-nav" aria-label="Admin sections">
                  {[
                    ['people', 'People'],
                    ['places', 'Places and odds'],
                    ['schedule', 'Schedule'],
                    ['preferences', 'Preferences'],
                    ['health', 'Health balance'],
                    ['economy', 'Tokens and odds'],
                  ].map(([id, label]) => (
                    <a
                      key={id}
                      href={`#admin-${id}`}
                      onClick={(event) => {
                        event.preventDefault()
                        const section = document.getElementById(`admin-${id}`)
                        section?.scrollIntoView({ block: 'start' })
                        section?.focus({ preventScroll: true })
                      }}
                    >
                      {label}
                    </a>
                  ))}
                </nav>
                <div
                  id="admin-people"
                  className="admin-tool-card admin-wide-card"
                  tabIndex={-1}
                >
                  <h3>People</h3>
                  <p className="muted">
                    Add people, disable or restore access, and set each balance
                    with a reason. Balance changes are saved in the person’s
                    token history.
                  </p>
                  <form
                    className="inline-form admin-add-person"
                    onSubmit={(event) => {
                      event.preventDefault()
                      if (newName.trim())
                        void adminSave(
                          '/admin/participants',
                          'POST',
                          { name: newName },
                          'Person added.',
                        ).then(() => setNewName(''))
                    }}
                  >
                    <input
                      aria-label="New team member name"
                      placeholder="New team member"
                      value={newName}
                      onChange={(event) => setNewName(event.target.value)}
                      maxLength={100}
                    />
                    <button
                      type="submit"
                      className="button button-light"
                      disabled={busy || !newName.trim()}
                    >
                      Add person
                    </button>
                  </form>
                  <div className="admin-table-scroll">
                    <table className="admin-data-table people-table">
                      <thead>
                        <tr>
                          <th scope="col">Person</th>
                          <th scope="col">Status</th>
                          <th scope="col">Balance</th>
                          <th scope="col">Set balance</th>
                          <th scope="col">Reason</th>
                          <th scope="col">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {allParticipants.map((person) => {
                          const draft = balanceDrafts[person.id] ?? {
                            balance: String(tokenBalances[person.id] ?? 0),
                            reason: '',
                          }
                          return (
                            <tr key={person.id}>
                              <td>
                                {editingPersonId === person.id ? (
                                  <form
                                    className="inline-form"
                                    onSubmit={(event) => {
                                      event.preventDefault()
                                      void adminSave(
                                        `/admin/participants/${person.id}`,
                                        'PATCH',
                                        { name: editingPersonName },
                                        'Name updated.',
                                      ).then(() => setEditingPersonId(''))
                                    }}
                                  >
                                    <input
                                      aria-label={`Rename ${person.name}`}
                                      value={editingPersonName}
                                      onChange={(event) =>
                                        setEditingPersonName(event.target.value)
                                      }
                                      maxLength={100}
                                    />
                                    <button
                                      type="submit"
                                      className="button button-light"
                                      disabled={
                                        busy || !editingPersonName.trim()
                                      }
                                    >
                                      Save
                                    </button>
                                  </form>
                                ) : (
                                  <strong>{person.name}</strong>
                                )}
                              </td>
                              <td>
                                <span
                                  className={
                                    person.active
                                      ? 'status-active'
                                      : 'status-inactive'
                                  }
                                >
                                  {person.active ? 'Active' : 'Disabled'}
                                </span>
                              </td>
                              <td>{tokenBalances[person.id] ?? 0} ✳</td>
                              <td>
                                <input
                                  aria-label={`${person.name} new token balance`}
                                  className="table-input"
                                  type="number"
                                  min={0}
                                  max={2147483647}
                                  step={1}
                                  required
                                  value={draft.balance}
                                  onChange={(event) =>
                                    setBalanceDrafts({
                                      ...balanceDrafts,
                                      [person.id]: {
                                        ...draft,
                                        balance: event.target.value,
                                      },
                                    })
                                  }
                                />
                              </td>
                              <td>
                                <input
                                  aria-label={`Reason for ${person.name} balance`}
                                  className="table-input reason-input"
                                  maxLength={500}
                                  required
                                  value={draft.reason}
                                  onChange={(event) =>
                                    setBalanceDrafts({
                                      ...balanceDrafts,
                                      [person.id]: {
                                        ...draft,
                                        reason: event.target.value,
                                      },
                                    })
                                  }
                                />
                              </td>
                              <td>
                                <div className="table-actions">
                                  <button
                                    type="button"
                                    className="button button-light"
                                    disabled={
                                      busy ||
                                      !draft.reason.trim() ||
                                      !Number.isSafeInteger(
                                        Number(draft.balance),
                                      ) ||
                                      Number(draft.balance) ===
                                        tokenBalances[person.id]
                                    }
                                    onClick={() =>
                                      void adminSave(
                                        '/admin/token-balances',
                                        'POST',
                                        {
                                          participantId: person.id,
                                          balance: Number(draft.balance),
                                          reason: draft.reason,
                                        },
                                        `Balance set for ${person.name}.`,
                                      )
                                    }
                                  >
                                    Set
                                  </button>
                                  <button
                                    type="button"
                                    className="quiet-link"
                                    disabled={busy}
                                    onClick={() => {
                                      setEditingPersonId(person.id)
                                      setEditingPersonName(person.name)
                                    }}
                                  >
                                    Rename
                                  </button>
                                  <button
                                    type="button"
                                    className="quiet-link"
                                    disabled={busy}
                                    onClick={() =>
                                      void adminSave(
                                        `/admin/participants/${person.id}`,
                                        'PATCH',
                                        { active: !person.active },
                                        person.active
                                          ? 'Person disabled.'
                                          : 'Person restored.',
                                      )
                                    }
                                  >
                                    {person.active ? 'Disable' : 'Restore'}
                                  </button>
                                  <button
                                    type="button"
                                    ref={removeTrigger}
                                    className="quiet-link"
                                    aria-label={`Remove ${person.name}`}
                                    disabled={busy}
                                    onClick={(event) => {
                                      removeTrigger.current =
                                        event.currentTarget
                                      setError('')
                                      setRemoveTarget(person)
                                    }}
                                  >
                                    Remove
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div
                  className="admin-tool-card admin-wide-card"
                  data-testid="admin-restaurant-odds"
                  id="admin-places"
                  tabIndex={-1}
                >
                  <h3>Places and odds</h3>
                  <form
                    className="inline-form place-create-form"
                    onSubmit={(event) => {
                      event.preventDefault()
                      const name = new FormData(event.currentTarget)
                        .get('admin-place')
                        ?.toString()
                        .trim()
                      if (name)
                        void adminSave(
                          '/admin/places',
                          'POST',
                          {
                            name,
                            healthLevel: new FormData(event.currentTarget).get(
                              'healthLevel',
                            ),
                          },
                          'Place added.',
                        )
                    }}
                  >
                    <input
                      name="admin-place"
                      aria-label="New lunch place"
                      placeholder="New lunch place"
                      maxLength={100}
                    />
                    <button
                      type="submit"
                      className="button button-light"
                      disabled={busy}
                    >
                      Add
                    </button>
                    <HealthSelect
                      label="New admin place health level"
                      disabled={busy}
                    />
                  </form>
                  <p className="muted">
                    Adjust one restaurant&apos;s share with its slider or
                    percentage field. The remaining shares resize proportionally
                    and stay positive, keeping the total at 100%. Saving changes
                    future draws and keeps completed results as they were.
                    Saving percentages or a direct weight refunds pending
                    influence first. Weights are relative: doubling a weight
                    doubles its share relative to unchanged weights.
                  </p>
                  {restaurantOdds.length ? (
                    <>
                      <div className="odds-equalizer">
                        <button
                          className="button button-light"
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setRestaurantOddsDraft(
                              equalRestaurantOddsDraft(restaurantOdds),
                            )
                          }
                        >
                          Set equal odds · 1 in {restaurantOdds.length} each
                        </button>
                        <span>
                          Each chance is about{' '}
                          {(100 / restaurantOdds.length).toFixed(6)}%. This
                          updates the draft; save to apply it.
                        </span>
                      </div>
                      <div className="odds-selection-actions">
                        <button
                          className="button button-light"
                          type="button"
                          disabled={busy || selectedOddsCount === 0}
                          onClick={() => {
                            if (!selectedOddsCount) return
                            setRestaurantOddsDraft(
                              equalizeSelectedRestaurantOddsDraft(
                                restaurantOdds,
                                restaurantOddsDraft,
                                selectedOddsPlaceIds,
                              ),
                            )
                          }}
                        >
                          Equalize selected ({selectedOddsCount})
                        </button>
                        <span aria-live="polite">
                          {selectedOddsCount
                            ? `${selectedOddsCount} selected · each receives about ${(100 / restaurantOdds.length).toFixed(6)}%; other shares keep their ratios.`
                            : 'Select restaurants to set them to the overall average chance.'}
                        </span>
                      </div>
                      <div className="admin-table-scroll">
                        <table className="admin-data-table odds-table">
                          <thead>
                            <tr>
                              <th scope="col">Select</th>
                              <th scope="col">Restaurant</th>
                              <th scope="col">Current wheel share</th>
                              <th scope="col">Weight</th>
                              <th scope="col">Place settings</th>
                            </tr>
                          </thead>
                          <tbody>
                            {restaurantOdds.map((place) => {
                              const detail = places.find(
                                (item) => item.id === place.placeId,
                              )
                              const minimumPercent =
                                restaurantOdds.length === 1
                                  ? 100
                                  : minimumOddsPercent
                              const maximumPercent =
                                restaurantOdds.length === 1
                                  ? 100
                                  : 100 -
                                    minimumOddsPercent *
                                      (restaurantOdds.length - 1)
                              const draftPercent = Number(
                                restaurantOddsDraft[place.placeId],
                              )
                              const sliderPercent = Math.min(
                                maximumPercent,
                                Math.max(
                                  minimumPercent,
                                  Number.isFinite(draftPercent) &&
                                    draftPercent > 0
                                    ? draftPercent
                                    : minimumPercent,
                                ),
                              )
                              return (
                                <tr
                                  key={place.placeId}
                                  className="restaurant-row"
                                >
                                  <td className="odds-select-cell">
                                    <input
                                      type="checkbox"
                                      aria-label={`Select ${place.name} for equalization`}
                                      checked={selectedOddsPlaceIds.includes(
                                        place.placeId,
                                      )}
                                      disabled={busy}
                                      onChange={(event) =>
                                        setSelectedOddsPlaceIds((selected) =>
                                          event.target.checked
                                            ? [...selected, place.placeId]
                                            : selected.filter(
                                                (placeId) =>
                                                  placeId !== place.placeId,
                                              ),
                                        )
                                      }
                                    />
                                  </td>
                                  <th scope="row">
                                    {detail ? (
                                      <PlaceNameControl
                                        place={detail}
                                        editing={editingPlaceId === detail.id}
                                        name={editingPlaceName}
                                        busy={busy}
                                        onChange={setEditingPlaceName}
                                        onSave={() =>
                                          adminSave(
                                            `/admin/places/${detail.id}`,
                                            'PATCH',
                                            { name: editingPlaceName },
                                            'Name updated.',
                                          ).then(() => setEditingPlaceId(''))
                                        }
                                      />
                                    ) : (
                                      place.name
                                    )}
                                  </th>
                                  <td>
                                    <div className="odds-editor">
                                      <input
                                        className="odds-range"
                                        aria-label={`${place.name} wheel share slider`}
                                        type="range"
                                        min={minimumPercent}
                                        max={maximumPercent}
                                        step="0.01"
                                        value={sliderPercent}
                                        disabled={restaurantOdds.length === 1}
                                        onChange={(event) =>
                                          updateRestaurantOdds(
                                            place.placeId,
                                            event.target.value,
                                          )
                                        }
                                      />
                                      <label className="odds-input-label">
                                        <input
                                          className="table-input odds-input"
                                          aria-label={`${place.name} percentage`}
                                          type="number"
                                          min={minimumPercent}
                                          max={maximumPercent}
                                          step="0.000001"
                                          required
                                          disabled={restaurantOdds.length === 1}
                                          value={
                                            restaurantOddsDraft[
                                              place.placeId
                                            ] ?? ''
                                          }
                                          onChange={(event) =>
                                            updateRestaurantOdds(
                                              place.placeId,
                                              event.target.value,
                                            )
                                          }
                                        />{' '}
                                        <span>%</span>
                                      </label>
                                    </div>
                                  </td>
                                  <td>
                                    <form
                                      className="weight-editor"
                                      onSubmit={(event) => {
                                        event.preventDefault()
                                        void adminSave(
                                          '/admin/place-weights',
                                          'PUT',
                                          {
                                            placeId: place.placeId,
                                            weight: Number(
                                              weightDrafts[place.placeId],
                                            ),
                                          },
                                          'Restaurant weight saved.',
                                        )
                                      }}
                                    >
                                      <input
                                        className="table-input"
                                        type="number"
                                        step="any"
                                        min="5e-324"
                                        required
                                        aria-label={`${place.name} weight`}
                                        value={
                                          weightDrafts[place.placeId] ?? ''
                                        }
                                        placeholder="Outside display range"
                                        title={
                                          detail
                                            ? `Stored log weight: ${detail.logWeight}. Enter a positive weight; other weights retain their values after pending refunds.`
                                            : ''
                                        }
                                        onChange={(event) =>
                                          setWeightDrafts({
                                            ...weightDrafts,
                                            [place.placeId]: event.target.value,
                                          })
                                        }
                                      />
                                      <button
                                        type="submit"
                                        className="button button-light"
                                        disabled={
                                          busy ||
                                          (detail !== undefined &&
                                            weightDrafts[place.placeId] ===
                                              weightInput(detail.logWeight)) ||
                                          !Number.isFinite(
                                            Number(weightDrafts[place.placeId]),
                                          ) ||
                                          Number(weightDrafts[place.placeId]) <=
                                            0
                                        }
                                      >
                                        Save weight
                                      </button>
                                    </form>
                                  </td>
                                  <td>
                                    {detail && (
                                      <PlaceActionControls
                                        place={detail}
                                        automaticColor={colorByPlace.get(
                                          detail.id,
                                        )}
                                        busy={busy}
                                        onRename={() => {
                                          setEditingPlaceId(detail.id)
                                          setEditingPlaceName(detail.name)
                                        }}
                                        onUpdate={(body, notice) =>
                                          adminSave(
                                            `/admin/places/${detail.id}`,
                                            'PATCH',
                                            body,
                                            notice,
                                          )
                                        }
                                      />
                                    )}
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                      <div className="odds-save-row">
                        <span aria-live="polite">
                          Total:{' '}
                          {Number.isFinite(restaurantOddsTotal)
                            ? restaurantOddsTotal.toFixed(4)
                            : '—'}
                          %
                        </span>
                        <button
                          type="button"
                          className="button button-dark"
                          disabled={busy || !restaurantOddsAreValid}
                          onClick={() =>
                            void adminSave(
                              '/admin/restaurant-odds',
                              'PUT',
                              {
                                places: restaurantOdds.map(({ placeId }) => ({
                                  placeId,
                                  percent: Number(restaurantOddsDraft[placeId]),
                                })),
                              },
                              'Restaurant odds saved.',
                            )
                          }
                        >
                          Save percentages
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="muted">
                      Add an active restaurant to set wheel percentages.
                    </p>
                  )}
                  {places.some((place) => !place.active) && (
                    <details className="archived-places">
                      <summary>
                        Archived places (
                        {places.filter((place) => !place.active).length})
                      </summary>
                      {places
                        .filter((place) => !place.active)
                        .map((place) => (
                          <div className="admin-row" key={place.id}>
                            {
                              <PlaceNameControl
                                place={place}
                                editing={editingPlaceId === place.id}
                                name={editingPlaceName}
                                busy={busy}
                                onChange={setEditingPlaceName}
                                onSave={() =>
                                  adminSave(
                                    `/admin/places/${place.id}`,
                                    'PATCH',
                                    { name: editingPlaceName },
                                    'Name updated.',
                                  ).then(() => setEditingPlaceId(''))
                                }
                              />
                            }
                            {
                              <PlaceActionControls
                                place={place}
                                busy={busy}
                                onRename={() => {
                                  setEditingPlaceId(place.id)
                                  setEditingPlaceName(place.name)
                                }}
                                onUpdate={(body, notice) =>
                                  adminSave(
                                    `/admin/places/${place.id}`,
                                    'PATCH',
                                    body,
                                    notice,
                                  )
                                }
                              />
                            }
                          </div>
                        ))}
                    </details>
                  )}
                </div>
                <div
                  id="admin-schedule"
                  className="admin-tool-card"
                  tabIndex={-1}
                >
                  <h3>Draw schedule</h3>
                  <p className="muted">
                    Changing the schedule refunds any open bets so they are not
                    silently moved to a different draw, and clears a pending
                    one-time skip.
                  </p>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault()
                      void adminSave(
                        '/admin/schedule',
                        'PUT',
                        schedule,
                        'Schedule saved.',
                      )
                    }}
                  >
                    <label>
                      Time
                      <input
                        type="time"
                        value={schedule.time}
                        onChange={(event) =>
                          setSchedule({ ...schedule, time: event.target.value })
                        }
                      />
                    </label>
                    <label>
                      Timezone
                      <input
                        value={schedule.timezone}
                        onChange={(event) =>
                          setSchedule({
                            ...schedule,
                            timezone: event.target.value,
                          })
                        }
                      />
                    </label>
                    <div className="weekdays">
                      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(
                        (day, index) => {
                          const weekday = index + 1
                          return (
                            <label key={day}>
                              <input
                                type="checkbox"
                                checked={schedule.weekdays.includes(weekday)}
                                onChange={(event) =>
                                  setSchedule({
                                    ...schedule,
                                    weekdays: event.target.checked
                                      ? [...schedule.weekdays, weekday].sort()
                                      : schedule.weekdays.filter(
                                          (day) => day !== weekday,
                                        ),
                                  })
                                }
                              />
                              {day[0]}
                            </label>
                          )
                        },
                      )}
                    </div>
                    <button
                      type="submit"
                      className="button button-dark"
                      disabled={busy || !schedule.weekdays.length}
                    >
                      Save schedule
                    </button>
                  </form>
                  {today && (
                    <DrawPauseForm
                      key={today.pause?.resumeDate ?? 'running'}
                      today={today}
                      busy={busy}
                      onSave={(resumeDate) =>
                        void adminSave(
                          '/admin/draw-pause',
                          'PUT',
                          { resumeDate },
                          resumeDate
                            ? `Wheel paused until ${resumeDate}.`
                            : 'Wheel pause ended.',
                        )
                      }
                    />
                  )}
                  <div
                    data-testid="admin-draw-skip"
                    hidden={Boolean(today?.pause) && !drawSkip.localDate}
                  >
                    <p className="muted">
                      {drawSkip.localDate
                        ? `The roll scheduled for ${drawSkip.localDate} is marked to be skipped. Any open bets on it have been refunded.`
                        : 'Use this for an office event or another day when the team will not be drawing lunch.'}
                    </p>
                    <div className="inline-form">
                      <button
                        className="button button-light"
                        type="button"
                        disabled={
                          busy ||
                          Boolean(drawSkip.localDate) ||
                          Boolean(today?.pause)
                        }
                        onClick={() =>
                          void adminSave(
                            '/admin/draw-skip',
                            'PUT',
                            { skip: true },
                            'The next scheduled roll will be skipped.',
                          )
                        }
                      >
                        {drawSkip.localDate ? 'Skip set' : 'Skip next roll'}
                      </button>
                      {drawSkip.localDate && (
                        <button
                          className="button button-dark"
                          type="button"
                          disabled={busy || !drawSkip.cancellable}
                          onClick={() =>
                            void adminSave(
                              '/admin/draw-skip',
                              'PUT',
                              { skip: false },
                              'The pending roll skip was cancelled.',
                            )
                          }
                        >
                          Undo skip
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <div
                  className="admin-tool-card"
                  data-testid="admin-preferences"
                  id="admin-preferences"
                  tabIndex={-1}
                >
                  <h3>Wheel, check-in, betting and eligibility</h3>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault()
                      void adminSave(
                        '/admin/preferences',
                        'PUT',
                        preferences,
                        'Wheel, check-in, betting and eligibility preferences saved.',
                      )
                    }}
                  >
                    <label>
                      Wheel spin duration (seconds)
                      <input
                        type="number"
                        min={5}
                        max={60}
                        step={1}
                        required
                        value={preferences.wheelSpinSeconds}
                        onChange={(event) =>
                          setPreferences({
                            ...preferences,
                            wheelSpinSeconds: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <p className="muted">
                      5–60 seconds. Applies to future draws; saved results keep
                      their original spin.
                    </p>
                    <label>
                      Close betting this many minutes before the draw
                      <input
                        type="number"
                        required
                        min={0}
                        max={1440}
                        step={1}
                        value={preferences.bettingCloseMinutes}
                        onChange={(event) =>
                          setPreferences({
                            ...preferences,
                            bettingCloseMinutes: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Maximum bets per player per draw
                      <input
                        type="number"
                        required
                        min={1}
                        max={100}
                        step={1}
                        value={preferences.maxBetsPerPlayer}
                        onChange={(event) =>
                          setPreferences({
                            ...preferences,
                            maxBetsPerPlayer: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <p className="muted">
                      Lowering this limit keeps existing bets, but prevents
                      players already at or above the new limit from adding
                      more.
                    </p>
                    <label>
                      Reopen activity this many minutes after the roll
                      <input
                        type="number"
                        required
                        min={0}
                        max={1440}
                        step={1}
                        value={preferences.postDrawDelayMinutes}
                        onChange={(event) =>
                          setPreferences({
                            ...preferences,
                            postDrawDelayMinutes: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <p className="muted">
                      0 opens boosts, reductions, bets and place purchases
                      immediately after the roll.
                    </p>
                    <label>
                      Maximum restaurant walk (minutes)
                      <input
                        type="number"
                        required
                        min={1}
                        max={120}
                        step={1}
                        value={preferences.maxWalkMinutes}
                        onChange={(event) =>
                          setPreferences({
                            ...preferences,
                            maxWalkMinutes: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <p className="muted">
                      The Help view shows this walking limit as a venue
                      eligibility requirement. The team checks walking times.
                    </p>
                    <label>
                      Other venue eligibility requirements (one per line)
                      <textarea
                        value={preferences.venueEligibilityCriteria}
                        maxLength={2000}
                        rows={4}
                        required
                        onChange={(event) =>
                          setPreferences({
                            ...preferences,
                            venueEligibilityCriteria: event.target.value,
                          })
                        }
                      />
                    </label>
                    <p className="muted">
                      These requirements appear in Help. The team checks them;
                      the app does not verify venue details automatically.
                    </p>
                    <label>
                      Check-in pledge
                      <input
                        type="text"
                        value={preferences.checkInPledge}
                        maxLength={500}
                        onChange={(event) =>
                          setPreferences({
                            ...preferences,
                            checkInPledge: event.target.value,
                          })
                        }
                      />
                    </label>
                    <button
                      type="submit"
                      className="button button-dark"
                      disabled={
                        busy ||
                        !preferences.checkInPledge.trim() ||
                        !preferences.venueEligibilityCriteria.trim()
                      }
                    >
                      Save preferences
                    </button>
                  </form>
                </div>
                <div
                  className="admin-tool-card"
                  data-testid="admin-health-rule"
                  id="admin-health"
                  tabIndex={-1}
                >
                  <h3>Health balance</h3>
                  <p>
                    After a Treat place wins, boost every active Healthy place
                    for future draws. Balanced places do not trigger or receive
                    the bonus. Existing places start Balanced.
                  </p>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault()
                      void adminSave(
                        '/admin/health-rule',
                        'PUT',
                        healthRule,
                        'Health balance rule saved.',
                      )
                    }}
                  >
                    <label>
                      <input
                        type="checkbox"
                        checked={healthRule.enabled}
                        onChange={(event) =>
                          setHealthRule({
                            ...healthRule,
                            enabled: event.target.checked,
                          })
                        }
                      />{' '}
                      Enable health balance bonus
                    </label>
                    <label>
                      Healthy place weight multiplier
                      <input
                        type="number"
                        min="1.01"
                        max="100"
                        step="0.01"
                        required
                        value={healthRule.multiplier}
                        onChange={(event) =>
                          setHealthRule({
                            ...healthRule,
                            multiplier: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <p className="muted">
                      ×1.25 means 25% more weight, not 25 percentage points.
                      Changes apply to future draws; past bonuses remain.
                    </p>
                    <button
                      type="submit"
                      className="button button-light"
                      disabled={busy}
                    >
                      Save health rule
                    </button>
                  </form>
                </div>
                <div
                  className="admin-tool-card"
                  data-testid="admin-economy"
                  id="admin-economy"
                  tabIndex={-1}
                >
                  <h3>Tokens and odds</h3>
                  <p className="muted">
                    Token costs and rewards apply to future actions. Boost and
                    reduce multiply a place&apos;s relative weight for future
                    draws; they do not change a saved result.
                  </p>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault()
                      void adminSave(
                        '/admin/economy',
                        'PUT',
                        economy,
                        'Token settings saved.',
                      )
                    }}
                  >
                    <label>
                      Attendance reward (tokens)
                      <input
                        type="number"
                        required
                        min={1}
                        max={2147483647}
                        step={1}
                        value={economy.attendanceReward}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            attendanceReward: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Add place cost (tokens)
                      <input
                        type="number"
                        required
                        min={1}
                        max={2147483647}
                        step={1}
                        value={economy.addPlaceCost}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            addPlaceCost: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Banish place cost (tokens)
                      <input
                        type="number"
                        required
                        min={1}
                        max={2147483647}
                        step={1}
                        value={economy.removePlaceCost}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            removePlaceCost: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      New restaurant starting weight vs current average
                      <input
                        type="number"
                        required
                        min={0.01}
                        max={100}
                        step="any"
                        value={economy.newPlaceMultiplier}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            newPlaceMultiplier: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <p className="muted economy-help">
                      The multiplier sets a new restaurant&apos;s starting
                      weight relative to the current average. Re-adding a
                      banished name uses this setting.
                    </p>
                    <label>
                      Boost cost (tokens)
                      <input
                        type="number"
                        required
                        min={1}
                        max={2147483647}
                        step={1}
                        value={economy.boostCost}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            boostCost: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Reduce cost (tokens)
                      <input
                        type="number"
                        required
                        min={1}
                        max={2147483647}
                        step={1}
                        value={economy.reduceCost}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            reduceCost: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Boost relative-weight multiplier
                      <input
                        type="number"
                        required
                        min={1.0000000000000002}
                        max={100}
                        step="any"
                        value={economy.boostMultiplier}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            boostMultiplier: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Reduce relative-weight multiplier
                      <input
                        type="number"
                        required
                        min={0.01}
                        max={0.9999999999999999}
                        step="any"
                        value={economy.reduceMultiplier}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            reduceMultiplier: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      After-win weight multiplier
                      <input
                        type="number"
                        required
                        min={0}
                        max={1}
                        step="any"
                        value={economy.winnerMultiplier}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            winnerMultiplier: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <p className="muted economy-help">
                      After a place wins, this sets its weight for future draws.
                      0 removes it from the wheel and keeps its history; 0.5
                      halves its weight; 1 leaves it unchanged.
                    </p>
                    <label>
                      Minimum after-win reduction (percentage points)
                      <input
                        type="number"
                        required
                        min={0}
                        max={100}
                        step="any"
                        value={economy.winnerChanceReductionPoints}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            winnerChanceReductionPoints: Number(
                              event.target.value,
                            ),
                          })
                        }
                      />
                    </label>
                    <p className="muted economy-help">
                      0 keeps weight-based decay. Above 0, apply the multiplier
                      to the winner’s chance or subtract this many percentage
                      points, whichever leaves the lower chance. With 0.5 and 10
                      points: 30% → 15%, 15% → 5%, and 10% or less is removed.
                      Disable the removal thresholds below to replace blanket
                      removal.
                    </p>
                    <label>
                      Auto-remove places below chance (%)
                      <input
                        type="number"
                        required
                        min={0}
                        max={100}
                        step="any"
                        value={economy.autoRemoveBelowChancePercent}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            autoRemoveBelowChancePercent: Number(
                              event.target.value,
                            ),
                          })
                        }
                      />
                    </label>
                    <p className="muted economy-help">
                      After each spin, places below this post-spin chance are
                      archived together. 0 disables automatic removal.
                    </p>
                    <label>
                      Remove winner after spin below chance (%)
                      <input
                        type="number"
                        required
                        min={0}
                        max={100}
                        step="any"
                        value={economy.removeWinnerBelowChancePercent}
                        onChange={(event) =>
                          setEconomy({
                            ...economy,
                            removeWinnerBelowChancePercent: Number(
                              event.target.value,
                            ),
                          })
                        }
                      />
                    </label>
                    <p className="muted economy-help">
                      The winning place is archived when its chance after its
                      weight change is below this value. 0 disables this rule.
                    </p>
                    <button
                      type="submit"
                      className="button button-dark"
                      disabled={busy}
                    >
                      Save token settings
                    </button>
                  </form>
                </div>
                <button
                  type="button"
                  className="quiet-link logout"
                  onClick={async () => {
                    await request('/admin/session', { method: 'DELETE' })
                    setAdmin(false)
                    setPlaces([])
                  }}
                >
                  Lock admin tools
                </button>
              </div>
            )}
          </section>
        </details>
      )}

      <footer className="footer">
        <span className="brand">
          <Image
            className="brand-logo"
            src="/android-chrome-192x192.png"
            alt=""
            width={192}
            height={192}
          />
          <span className="brand-title">Gambling about lunch</span>
        </span>
        <Link href="/api/v1/health">Service health ↗</Link>
      </footer>
      {checkInTarget && checkInTarget === displayedDrawId && (
        <ConfirmationDialog
          labelledBy="check-in-heading"
          describedBy="check-in-pledge"
          onDismiss={closeCheckInDialog}
        >
          <h2 id="check-in-heading">Swear your pledge to the Wheel</h2>
          {attendanceWinner && (
            <p>
              {attendanceWinner.placeName} ·{' '}
              {calendarDateLabel(attendanceWinner.localDate)}
            </p>
          )}
          <p id="check-in-pledge" data-testid="check-in-pledge">
            {today?.preferences.checkInPledge ??
              defaultGamePreferences.checkInPledge}
          </p>
          {error && (
            <p className="setup-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button
              className="button button-light"
              type="button"
              onClick={closeCheckInDialog}
            >
              I decline
            </button>
            <button
              className="button button-yellow"
              type="button"
              disabled={busy || !canCheckIn}
              onClick={async () => {
                if (busy || !canCheckIn || checkInSubmitting.current) return
                checkInSubmitting.current = true
                try {
                  if (
                    await mutate(
                      '/attendance',
                      { drawId: checkInTarget },
                      'Check-in complete.',
                    )
                  ) {
                    setCheckInTarget(null)
                    window.setTimeout(
                      () => checkInConfirmation.current?.focus(),
                      0,
                    )
                  }
                } finally {
                  checkInSubmitting.current = false
                }
              }}
            >
              {busy ? 'Taking the oath…' : 'I swear it'}
            </button>
          </div>
        </ConfirmationDialog>
      )}
      {removeTarget && (
        <ConfirmationDialog
          labelledBy="remove-person-heading"
          describedBy="remove-person-description"
          alert
          onDismiss={() => {
            setRemoveTarget(null)
            window.setTimeout(() => removeTrigger.current?.focus(), 0)
          }}
        >
          <h2 id="remove-person-heading">Remove person?</h2>
          <p id="remove-person-description">
            Remove <strong>{removeTarget.name}</strong>? Profiles without
            history are deleted. Profiles with history are archived, with their
            history preserved.
          </p>
          {error && (
            <p className="setup-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button
              className="button button-light"
              type="button"
              onClick={() => {
                setRemoveTarget(null)
                window.setTimeout(() => removeTrigger.current?.focus(), 0)
              }}
            >
              Cancel
            </button>
            <button
              className="button button-dark"
              type="button"
              disabled={busy}
              onClick={() => void removeParticipant()}
            >
              Remove person
            </button>
          </div>
        </ConfirmationDialog>
      )}
      <div className="announcement" aria-live="polite" role="status">
        {(error || notice) && (
          <>
            <span>{error || notice}</span>
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => {
                setError('')
                setNotice('')
              }}
            >
              <span aria-hidden="true">×</span>
            </button>
          </>
        )}
      </div>
    </main>
  )
}
