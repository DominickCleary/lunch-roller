import type { TodayResponse } from '@lunch/contracts'
import { expect, test } from '@playwright/test'
import { scheduledInstant } from '../../packages/domain/src/index'

test('shows the active countdown in the sidebar and switches at the saved cutoff', async ({
  page,
  request,
}) => {
  const base = (await (
    await request.get('/api/v1/today')
  ).json()) as TodayResponse
  expect(Date.parse(base.serverSentAt!)).toBeGreaterThanOrEqual(
    Date.parse(base.serverTime!),
  )
  const roster = await (await request.get('/api/v1/participants')).json()
  const participantId = roster.participants[0].id as string
  const headers = { 'X-Participant-Id': participantId }
  const bets = await (
    await request.get('/api/v1/bets/current', { headers })
  ).json()
  const influence = await (
    await request.get('/api/v1/influence/current', { headers })
  ).json()
  const localDate = base.wheel.localDate
  const drawAt = scheduledInstant(
    localDate,
    base.schedule.time,
    base.schedule.timezone,
  ).getTime()
  const cutoffAt = drawAt - 10 * 60_000
  const initialServerTime = cutoffAt - 60_000

  await page.clock.install({ time: new Date(initialServerTime) })
  await page.clock.pauseAt(new Date(initialServerTime))
  await page.addInitScript(
    (id) => localStorage.setItem('lunch-roller.participant-id', id),
    participantId,
  )
  await page.route('**/api/v1/today', async (route) => {
    const elapsed = await page.evaluate(() => performance.now())
    return route.fulfill({
      json: {
        ...base,
        serverTime: new Date(initialServerTime + elapsed).toISOString(),
        preferences: { ...base.preferences, bettingCloseMinutes: 10 },
        status: 'pending',
        result: null,
        wheel: { mode: 'upcoming', localDate },
      } satisfies TodayResponse,
    })
  })
  for (const [path, body] of [
    ['bets/current', bets],
    ['influence/current', influence],
  ] as const) {
    await page.route(`**/api/v1/${path}`, (route) =>
      route.fulfill({
        json: {
          ...body,
          window: {
            ...body.window,
            localDate,
            timezone: base.schedule.timezone,
            drawTime: base.schedule.time,
            cutoffMinutes: 10,
            cutoffAt: new Date(cutoffAt).toISOString(),
            cutoffLocalDate: localDate,
            cutoffLocalTime: '11:20',
            open: true,
          },
        },
      }),
    )
  }

  await page.goto('/')
  const cutoff = page.getByTestId('bet-cutoff-countdown')
  const spin = page.getByTestId('spin-countdown')
  await expect(page.getByTestId('countdown-banner')).toBeVisible()
  const bannerBounds = await page.getByTestId('countdown-banner').boundingBox()
  const wheelBounds = await page.locator('.hero').boundingBox()
  expect(bannerBounds).not.toBeNull()
  expect(wheelBounds).not.toBeNull()
  expect(bannerBounds!.x).toBeGreaterThan(
    wheelBounds!.x + wheelBounds!.width - 1,
  )
  await expect(cutoff).toHaveText('00:01:00')
  await expect(spin).toHaveCount(0)
  await expect(page.getByText('BETS CLOSE IN')).toBeVisible()

  await page.clock.fastForward(2_000)
  await expect(cutoff).toHaveText('00:00:58')
  await expect(spin).toHaveCount(0)

  await page.clock.fastForward(58_000)
  await expect(cutoff).toHaveCount(0)
  await expect(spin).toHaveText('00:10:00')
  await expect(page.getByText('SPIN STARTS IN')).toBeVisible()

  await page.setViewportSize({ width: 375, height: 812 })
  await expect(page.getByTestId('countdown-banner')).toBeVisible()
  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  expect(hasHorizontalOverflow).toBe(false)
})

test('starts moving at the scheduled instant even when the draw response is delayed', async ({
  page,
  request,
}) => {
  const base = (await (
    await request.get('/api/v1/today')
  ).json()) as TodayResponse
  const { participants } = await (
    await request.get('/api/v1/participants')
  ).json()
  const date = '2032-03-08'
  const drawAt = Date.parse(`${date}T11:30:00Z`)
  await page.clock.install({ time: new Date(drawAt - 3000) })
  await page.clock.pauseAt(new Date(drawAt - 2000))
  await page.addInitScript(
    (id) => localStorage.setItem('lunch-roller.participant-id', id),
    participants[0].id,
  )
  await page.route('**/api/v1/events', (route) => route.abort())
  let hasResult = false
  let committedAt = drawAt
  const winner = base.odds[0]!
  let firstRead = true
  await page.route('**/api/v1/today', async (route) => {
    const serverTime = new Date(
      await page.evaluate(() => Date.now()),
    ).toISOString()
    if (firstRead) {
      firstRead = false
      await page.clock.runFor(600)
    }
    return route.fulfill({
      json: {
        ...base,
        localDate: date,
        serverTime,
        serverSentAt: new Date(
          await page.evaluate(() => Date.now()),
        ).toISOString(),
        schedule: {
          timezone: 'UTC',
          time: '11:30',
          weekdays: [1, 2, 3, 4, 5, 6, 7],
        },
        preferences: { ...base.preferences, wheelSpinSeconds: 5 },
        wheel: { mode: hasResult ? 'result' : 'upcoming', localDate: date },
        status: hasResult ? 'drawn' : 'pending',
        result: hasResult
          ? {
              id: '00000000-0000-4000-8000-000000000075',
              localDate: date,
              placeId: winner.placeId,
              placeName: winner.name,
              drawnAt: new Date(committedAt).toISOString(),
              timezone: 'UTC',
              snapshot: [{ ...winner, probability: 1, logWeight: 0 }],
              animation: {
                version: 2,
                rotation: 90,
                turns: 3,
                durationMs: 5000,
                startsAt: new Date(committedAt).toISOString(),
              },
            }
          : null,
      } satisfies TodayResponse,
    })
  })
  await page.goto('/')
  const wheel = page.getByTestId('lunch-wheel')
  await expect(wheel).toBeVisible()
  const angle = () =>
    wheel.evaluate((node) => Number.parseFloat(node.style.transform.slice(7)))
  await page.clock.runFor(drawAt - (await page.evaluate(() => Date.now())) - 25)
  await expect(wheel).toHaveAttribute('data-spin-phase', 'settled')
  expect(await angle()).toBe(0)
  await page.clock.runFor(90)
  await expect(page.getByTestId('spin-countdown')).toHaveText('LIVE')
  expect(await angle()).toBeGreaterThan(0)
  expect(await angle()).toBeLessThan(80)
  await expect(
    page.getByRole('group', { name: 'Winning restaurant' }),
  ).toHaveCount(0)
  // A worker outage must never produce a local winner. The countdown gives the actual state.
  await page.clock.runFor(5100)
  await expect(page.getByTestId('spin-countdown')).toHaveText('DUE')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  committedAt = drawAt + 5400
  await page.clock.runFor(300)
  hasResult = true
  const response = page.waitForResponse('**/api/v1/today')
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  )
  await response
  await page.clock.runFor(100)
  await expect(wheel).toHaveAttribute('data-spin-phase', 'live')
  await page.clock.runFor(5100)
  const dialog = page.getByRole('dialog', { name: 'The Wheel has spoken' })
  await expect(dialog).toContainText(winner.name)
  await dialog.getByRole('button', { name: 'Praise the Wheel' }).click()
  await expect(page.getByTestId('bet-cutoff-countdown')).toBeVisible()
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
