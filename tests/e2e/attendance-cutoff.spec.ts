import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { createDatabase, GameService } from '../../packages/db/src/index'

const testDatabaseUrl = process.env.TEST_DATABASE_URL
if (!testDatabaseUrl)
  throw new Error(
    'Set TEST_DATABASE_URL to a disposable migrated and seeded database before running E2E tests.',
  )

const origin = new URL(process.env.APP_ORIGIN ?? 'http://localhost:3000').origin
const suffix = randomUUID().slice(0, 8)
const memberName = `LR-ATTENDANCE-${suffix} Member`
const otherName = `LR-ATTENDANCE-${suffix} Other`
let placeName = ''
let drawDate = ''
const pledge = `I followed the wheel for ${suffix}.`
const database = createDatabase(testDatabaseUrl)
const game = new GameService(database)
let originalSchedule: Awaited<ReturnType<GameService['getSchedule']>>
let originalPreferences: Awaited<ReturnType<GameService['getPreferences']>>
let originalEconomy: Awaited<ReturnType<GameService['getEconomy']>>
let originalPlaces: Array<{
  id: string
  active: boolean
  logWeight: number
}>
let previousDrawId = ''
let memberId = ''
let otherId = ''
let originalMarketIds = new Set<string>()

function isoWeekday(date: Date) {
  return ((date.getUTCDay() + 6) % 7) + 1
}

async function setParticipant(
  page: import('@playwright/test').Page,
  id: string,
) {
  await page.addInitScript(
    (participantId) =>
      localStorage.setItem('lunch-roller.participant-id', participantId),
    id,
  )
}

test.beforeAll(async () => {
  originalSchedule = await game.getSchedule()
  originalPreferences = await game.getPreferences()
  originalEconomy = await game.getEconomy()
  originalPlaces = await database.client`
    SELECT id, active, log_weight AS "logWeight"
    FROM places
  `
  const markets = await database.client`SELECT id FROM betting_markets`
  originalMarketIds = new Set(markets.map((market) => market.id as string))

  const now = new Date()
  const yesterday = new Date(now)
  yesterday.setUTCDate(yesterday.getUTCDate() - 1)
  drawDate = yesterday.toISOString().slice(0, 10)
  await game.setPreferences({
    ...originalPreferences,
    bettingCloseMinutes: 10,
    checkInPledge: pledge,
  })
  await game.setEconomy({ ...originalEconomy, attendanceReward: 10 })
  await game.setSchedule({
    timezone: 'UTC',
    time: '00:00',
    weekdays: [isoWeekday(yesterday)],
  })

  memberId = (await game.saveParticipant({ name: memberName })).id
  otherId = (await game.saveParticipant({ name: otherName })).id
  const draw = await game.drawIfDue(new Date(`${drawDate}T00:01:00.000Z`))
  if (!draw) throw new Error('Could not create the previous-day draw fixture.')
  previousDrawId = draw.id
  placeName = draw.placeName
})

test.afterAll(async () => {
  try {
    if (memberId || otherId)
      await database.client`
        DELETE FROM token_ledger
        WHERE participant_id IN ${database.client(
          [memberId, otherId].filter(Boolean),
        )}
      `
    if (previousDrawId) {
      await database.client`
        DELETE FROM attendance
        WHERE draw_id = ${previousDrawId}::uuid
      `
      await database.client`
        UPDATE notification_outbox
        SET sent_at = now(), locked_until = null, lease_token = null,
            last_error = 'attendance-cutoff-test-cleanup'
        WHERE draw_id = ${previousDrawId}::uuid AND sent_at IS NULL
      `
      await database.client`
        DELETE FROM notification_outbox WHERE draw_id = ${previousDrawId}::uuid
      `
      await database.client`DELETE FROM draws WHERE id = ${previousDrawId}::uuid`
    }
    if (originalPlaces.length) {
      for (const place of originalPlaces)
        await database.client`
          UPDATE places
          SET active = ${place.active}, log_weight = ${place.logWeight}
          WHERE id = ${place.id}::uuid
        `
    }
    if (memberId || otherId)
      await database.client`
        DELETE FROM participants
        WHERE id IN ${database.client([memberId, otherId].filter(Boolean))}
      `
    await database.client`
      DELETE FROM betting_markets AS market
      WHERE NOT (market.id::text = ANY(${[...originalMarketIds]}::text[]))
        AND NOT EXISTS (SELECT 1 FROM bets WHERE bets.market_id = market.id)
        AND NOT EXISTS (
          SELECT 1 FROM influence_lots WHERE influence_lots.market_id = market.id
        )
    `
    if (originalEconomy) await game.setEconomy(originalEconomy)
    if (originalPreferences) await game.setPreferences(originalPreferences)
    if (originalSchedule) await game.setSchedule(originalSchedule)
  } finally {
    await database.close()
  }
})

test('check-in for the latest winner remains open until the next spin cutoff', async ({
  page,
  browser,
  request,
}) => {
  const todayResponse = await request.get('/api/v1/today')
  expect(todayResponse.ok()).toBe(true)
  const today = await todayResponse.json()
  expect(today.result).toBeNull()
  expect(today.status).toBe('not-scheduled')

  const firstStatusResponse = await request.get('/api/v1/attendance', {
    headers: { 'X-Participant-Id': memberId },
  })
  expect(firstStatusResponse.ok()).toBe(true)
  const firstStatus = await firstStatusResponse.json()
  expect(firstStatus).toMatchObject({
    drawId: previousDrawId,
    placeName,
    localDate: drawDate,
    checkedIn: false,
    open: true,
  })
  expect(Date.parse(firstStatus.closesAt)).toBe(
    Date.parse(`${drawDate}T00:00:00Z`) + 7 * 86400_000 - 10 * 60_000,
  )

  const isolatedContext = await browser.newContext()
  const otherPage = await isolatedContext.newPage()
  try {
    await setParticipant(otherPage, otherId)
    await otherPage.goto(origin)
    await expect(otherPage.locator('.member-status')).toContainText(otherName)
    await expect(otherPage.getByTestId('check-in')).toBeEnabled()

    await setParticipant(page, memberId)
    await page.goto(origin)
    await expect(page.locator('.member-status')).toContainText(memberName)
    await expect(
      page.getByText(placeName, { exact: true }).first(),
    ).toBeVisible()
    const checkIn = page.getByTestId('check-in')
    await expect(checkIn).toBeEnabled()
    await checkIn.click()
    const dialog = page.getByRole('dialog', {
      name: 'Swear your pledge to the Wheel',
    })
    await expect(dialog.getByTestId('check-in-pledge')).toHaveText(pledge)
    await dialog.getByRole('button', { name: 'I swear it' }).click()
    await expect(page.getByTestId('check-in-confirmation')).toBeVisible()
    await expect(checkIn).toBeDisabled()

    const persistedStatusResponse = await request.get('/api/v1/attendance', {
      headers: { 'X-Participant-Id': memberId },
    })
    expect(await persistedStatusResponse.json()).toMatchObject({
      drawId: previousDrawId,
      placeName,
      checkedIn: true,
      open: true,
    })
    expect(
      (await game.wallet(memberId)).ledger.filter(
        (entry) => entry.kind === 'attendance',
      ),
    ).toHaveLength(1)
    const duplicate = await request.post('/api/v1/attendance', {
      data: { drawId: previousDrawId },
      headers: {
        'X-Participant-Id': memberId,
        Origin: origin,
        'Idempotency-Key': randomUUID(),
      },
    })
    expect(duplicate.status()).toBe(409)
    expect(
      (await game.wallet(memberId)).ledger.filter(
        (entry) => entry.kind === 'attendance',
      ),
    ).toHaveLength(1)

    const otherStatusResponse = await request.get('/api/v1/attendance', {
      headers: { 'X-Participant-Id': otherId },
    })
    expect(await otherStatusResponse.json()).toMatchObject({
      drawId: previousDrawId,
      checkedIn: false,
      open: true,
    })
    await page.reload()
    await expect(page.getByTestId('check-in-confirmation')).toBeVisible()
    await expect(page.getByTestId('check-in')).toBeDisabled()

    const now = new Date()
    await game.setSchedule({
      timezone: 'UTC',
      time: '00:00',
      weekdays: [isoWeekday(now)],
    })
    const closedStatusResponse = await request.get('/api/v1/attendance', {
      headers: { 'X-Participant-Id': otherId },
    })
    expect(await closedStatusResponse.json()).toMatchObject({
      drawId: previousDrawId,
      placeName,
      checkedIn: false,
      open: false,
    })
    await otherPage.reload()
    await expect(otherPage.locator('.member-status')).toContainText(otherName)
    await expect(
      otherPage.getByText(placeName, { exact: true }).first(),
    ).toBeVisible()
    await expect(otherPage.getByTestId('check-in')).toBeDisabled()

    const rejected = await request.post('/api/v1/attendance', {
      data: { drawId: previousDrawId },
      headers: {
        'X-Participant-Id': otherId,
        Origin: origin,
        'Idempotency-Key': randomUUID(),
      },
    })
    expect(rejected.status()).toBe(409)
  } finally {
    await isolatedContext.close()
  }
})
