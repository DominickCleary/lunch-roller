import type { Draw, TodayResponse, WheelAnimation } from '@lunch/contracts'
import { wheelOpeningTurnMs } from '@lunch/domain'

/** Historical/offline DTO fallback; current server responses always supply a plan. */
export function animationPlan(result: Draw): WheelAnimation {
  if (result.animation) return result.animation
  let hash = 2166136261
  for (const char of result.id)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0
  const index = result.snapshot.findIndex(
    (place) => place.placeId === result.placeId,
  )
  const before = result.snapshot
    .slice(0, Math.max(0, index))
    .reduce((sum, place) => sum + place.probability, 0)
  const probability = result.snapshot[index]?.probability ?? 0
  const total =
    result.snapshot.reduce((sum, place) => sum + place.probability, 0) || 1
  const fraction = 0.02 + ((hash % 10001) / 10000) * 0.96
  return {
    version: 1,
    rotation:
      (((90 - ((before + probability * fraction) / total) * 360) % 360) + 360) %
      360,
    turns: 9 + (hash % 4),
    durationMs: 18000 + (hash % 4) * 1000,
    startsAt: new Date(Date.parse(result.drawnAt) + 3000).toISOString(),
  }
}

export function openingRotation(elapsedMs: number) {
  return (Math.max(0, elapsedMs) / wheelOpeningTurnMs) * 360
}

export function spinRotation(plan: WheelAnimation, elapsedMs: number): number {
  const progress = Math.max(0, Math.min(1, elapsedMs / plan.durationMs))
  const end = plan.turns * 360 + plan.rotation
  if (plan.version === 1) return end * (1 - (1 - progress) ** 3)
  // The first turn matches the visible wheel even before its result arrives.
  if (elapsedMs <= wheelOpeningTurnMs) return openingRotation(elapsedMs)
  const remainingMs = plan.durationMs - wheelOpeningTurnMs
  const remainingAngle = end - 360
  if (remainingAngle <= 0) return end
  const remaining = Math.max(0, (plan.durationMs - elapsedMs) / remainingMs)
  const exponent = openingRotation(remainingMs) / remainingAngle
  return end - remainingAngle * remaining ** exponent
}
export function spinIsLive(plan: WheelAnimation, serverNow: number): boolean {
  return (
    serverNow >= Date.parse(plan.startsAt) - (plan.version === 1 ? 4000 : 0) &&
    serverNow < Date.parse(plan.startsAt) + plan.durationMs
  )
}

/** Keep an established clock when the server timestamp falls within the request's travel time. */
export function serverClockAnchor(
  timing: Pick<TodayResponse, 'serverTime' | 'serverSentAt'>,
  requestedAt: number,
  receivedAt: number,
  fallbackNow: number,
  previous?: { serverMs: number; clientMs: number } | null,
) {
  const serverStart = Date.parse(timing.serverTime ?? '')
  if (!Number.isFinite(serverStart))
    return previous ?? { serverMs: fallbackNow, clientMs: receivedAt }
  const processingMs = Date.parse(timing.serverSentAt ?? '') - serverStart
  const roundTrip = receivedAt - requestedAt
  // Older servers only supply a start time. Allow for timestamp rounding on fast requests.
  const serverElapsed =
    processingMs >= 0 && processingMs <= roundTrip + 1
      ? Math.min(processingMs, roundTrip)
      : 0
  if (previous) {
    const offset = previous.serverMs - previous.clientMs
    if (
      serverStart >= requestedAt + offset - 1 &&
      serverStart + serverElapsed <= receivedAt + offset + 1
    )
      return previous
  }
  return {
    serverMs: serverStart + serverElapsed / 2,
    clientMs: (requestedAt + receivedAt) / 2,
  }
}
