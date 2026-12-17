import './env'
import { desc, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { localClock, nextBettingDate } from '@lunch/domain'
import { createDatabase } from './index'
import { GameService } from './operations'
import { draws, places, settings, wheelEvents } from './schema'

const testDatabaseUrl = process.env.TEST_DATABASE_URL
if (!testDatabaseUrl)
  throw new Error(
    'Set TEST_DATABASE_URL to a disposable migrated and seeded database before running integration tests.',
  )

const database = createDatabase(testDatabaseUrl)
const game = new GameService(database)
const suffix = crypto.randomUUID()
const fixtureNames = [
  `wheel-event-${suffix}-one`,
  `wheel-event-${suffix}-two`,
  `wheel-event-${suffix}-three`,
]
let originalSettings: typeof settings.$inferSelect
let originalEventIds = new Set<string>()
const fixturePlaceIds: string[] = []
let previouslyActiveIds: string[] = []

async function eventsForPlace(placeId: string) {
  return database.db
    .select()
    .from(wheelEvents)
    .where(eq(wheelEvents.placeId, placeId))
    .orderBy(desc(wheelEvents.createdAt))
}

async function latestEvent(placeId: string) {
  const [event] = await eventsForPlace(placeId)
  if (!event) throw new Error(`No wheel event was recorded for ${placeId}.`)
  return event
}

async function expectedSpinDate(createdAt: Date) {
  const [configuration] = await database.db
    .select()
    .from(settings)
    .where(eq(settings.id, 1))
  if (!configuration) throw new Error('Game settings are not initialized.')
  const schedule = await game.getSchedule()
  const localDate = localClock(createdAt, schedule.timezone).localDate
  const [todayDraw] = await database.db
    .select({ id: draws.id })
    .from(draws)
    .where(eq(draws.localDate, localDate))
  return nextBettingDate(
    createdAt,
    schedule,
    Boolean(todayDraw),
    configuration.skipDrawDate,
  )
}

beforeAll(async () => {
  const [configuration] = await database.db
    .select()
    .from(settings)
    .where(eq(settings.id, 1))
  if (!configuration)
    throw new Error('Migrate and initialize the disposable database first.')
  originalSettings = configuration
  previouslyActiveIds = (
    await database.db
      .select({ id: places.id })
      .from(places)
      .where(eq(places.active, true))
  ).map((place) => place.id)
  if (previouslyActiveIds.length)
    await database.db
      .update(places)
      .set({ active: false })
      .where(inArray(places.id, previouslyActiveIds))
  const existingEvents = await database.db
    .select({ id: wheelEvents.id })
    .from(wheelEvents)
  originalEventIds = new Set(existingEvents.map((event) => event.id))
  for (const name of fixtureNames) {
    const place = await game.savePlace({ name })
    fixturePlaceIds.push(place.id)
  }
})

afterAll(async () => {
  try {
    if (originalSettings)
      await database.db
        .update(settings)
        .set({
          timezone: originalSettings.timezone,
          spinTime: originalSettings.spinTime,
          weekdays: originalSettings.weekdays,
          skipDrawDate: originalSettings.skipDrawDate,
        })
        .where(eq(settings.id, 1))
    if (previouslyActiveIds.length)
      await database.db
        .update(places)
        .set({ active: true })
        .where(inArray(places.id, previouslyActiveIds))
    const events = await database.db
      .select({ id: wheelEvents.id })
      .from(wheelEvents)
    const fixtureEventIds = events
      .map((event) => event.id)
      .filter((id) => !originalEventIds.has(id))
    if (fixtureEventIds.length)
      await database.db
        .delete(wheelEvents)
        .where(inArray(wheelEvents.id, fixtureEventIds))
    if (fixturePlaceIds.length)
      await database.db
        .delete(places)
        .where(inArray(places.id, fixturePlaceIds))
  } finally {
    await database.close()
  }
})

it('records only committed wheel management changes against the affected spin', async () => {
  const placeId = fixturePlaceIds[0]!
  const added = await latestEvent(placeId)
  expect(added).toMatchObject({
    kind: 'place-added',
    placeName: fixtureNames[0],
    description: `Added ${fixtureNames[0]} to the wheel.`,
    drawLocalDate: await expectedSpinDate(added.createdAt),
  })
  const currentSchedule = await game.getSchedule()
  const changedSchedule = {
    timezone: 'UTC',
    time: currentSchedule.time === '23:59' ? '23:58' : '23:59',
    weekdays: [1, 2, 3, 4, 5, 6, 7],
  }
  await game.setSchedule(changedSchedule)
  const scheduleEvent = await database.db
    .select()
    .from(wheelEvents)
    .where(eq(wheelEvents.kind, 'schedule-changed'))
    .orderBy(desc(wheelEvents.createdAt))
    .limit(1)
    .then(([event]) => event)
  if (!scheduleEvent) throw new Error('The schedule change was not recorded.')
  expect(scheduleEvent.drawLocalDate).toBe(
    await expectedSpinDate(scheduleEvent.createdAt),
  )
  const eventCountAfterSchedule = (
    await database.db.select({ id: wheelEvents.id }).from(wheelEvents)
  ).length

  await game.setSchedule(changedSchedule)
  expect(
    (await database.db.select({ id: wheelEvents.id }).from(wheelEvents)).length,
  ).toBe(eventCountAfterSchedule)
  await expect(
    game.setSchedule({ ...changedSchedule, time: '25:00' }),
  ).rejects.toThrow()
  expect(await game.getSchedule()).toEqual(changedSchedule)
  expect(
    (await database.db.select({ id: wheelEvents.id }).from(wheelEvents)).length,
  ).toBe(eventCountAfterSchedule)

  const originalPlace = (await game.listPlaces(true)).find(
    (place) => place.id === placeId,
  )
  if (!originalPlace) throw new Error('The fixture restaurant was not saved.')
  const countAfterAdd = (await eventsForPlace(placeId)).length

  await game.savePlace(
    {
      name: fixtureNames[0],
      healthLevel: originalPlace.healthLevel,
      wheelColor: originalPlace.wheelColor,
    },
    placeId,
  )
  expect((await eventsForPlace(placeId)).length).toBe(countAfterAdd)

  const renamed = `${fixtureNames[0]} updated`
  await game.savePlace(
    { name: renamed, healthLevel: 'healthy', wheelColor: '#123ABC' },
    placeId,
  )
  const event = await latestEvent(placeId)
  expect(event).toMatchObject({
    kind: 'place-updated',
    placeName: renamed,
  })
  expect(event.description).toContain(fixtureNames[0])
  expect(event.description).toContain('health rating changed to healthy')
  expect(event.description).toContain('wheel colour changed')

  const countBeforeArchive = (await eventsForPlace(placeId)).length
  await game.savePlace({ active: false }, placeId)
  expect(await latestEvent(placeId)).toMatchObject({
    kind: 'place-updated',
    description: `Removed ${renamed} from the wheel.`,
  })
  await game.savePlace({ active: true }, placeId)
  expect(await latestEvent(placeId)).toMatchObject({
    kind: 'place-added',
    description: `Added ${renamed} to the wheel.`,
  })
  const countAfterRestore = (await eventsForPlace(placeId)).length
  expect(countAfterRestore).toBe(countBeforeArchive + 2)

  const beforePlaces = await game.listPlaces()
  const target = beforePlaces.find((place) => place.id === placeId)
  if (!target) throw new Error('The fixture restaurant is not active.')
  const changedWeight = Math.exp(target.logWeight) * 2
  await game.setPlaceWeight({ placeId, weight: changedWeight })
  expect(await latestEvent(placeId)).toMatchObject({ kind: 'odds-changed' })
  const countAfterWeightChange = (await eventsForPlace(placeId)).length
  const updatedPlace = (await game.listPlaces()).find(
    (place) => place.id === placeId,
  )
  if (!updatedPlace) throw new Error('The fixture restaurant is not active.')
  await game.setPlaceWeight({
    placeId,
    weight: Math.exp(updatedPlace.logWeight),
  })
  expect((await eventsForPlace(placeId)).length).toBe(countAfterWeightChange)

  const currentOdds = await game.listRestaurantOdds()
  const targetOdds = currentOdds.places.find(
    (place) => place.placeId === placeId,
  )
  if (!targetOdds) throw new Error('The fixture restaurant has no live odds.')
  const changedPercent = targetOdds.percent * 0.8
  const remainingScale = (100 - changedPercent) / (100 - targetOdds.percent)
  const updatedOdds = currentOdds.places.map((place) => ({
    placeId: place.placeId,
    percent:
      place.placeId === placeId
        ? changedPercent
        : place.percent * remainingScale,
  }))
  await game.setRestaurantOdds({ places: currentOdds.places })
  expect((await eventsForPlace(placeId)).length).toBe(countAfterWeightChange)
  await game.setRestaurantOdds({ places: updatedOdds })
  const oddsEvent = await database.db
    .select()
    .from(wheelEvents)
    .where(eq(wheelEvents.kind, 'odds-changed'))
    .orderBy(desc(wheelEvents.createdAt))
    .limit(1)
    .then(([entry]) => entry)
  if (!oddsEvent) throw new Error('The percentage edit was not recorded.')
  expect(oddsEvent.description).toMatch(
    /Restaurant odds (changed|were reapplied)/,
  )
  expect(oddsEvent.drawLocalDate).toBe(
    await expectedSpinDate(oddsEvent.createdAt),
  )
  const countAfterOddsChange = (
    await database.db.select({ id: wheelEvents.id }).from(wheelEvents)
  ).length
  await game.setRestaurantOdds({
    places: (await game.listRestaurantOdds()).places,
  })
  expect(
    (await database.db.select({ id: wheelEvents.id }).from(wheelEvents)).length,
  ).toBe(countAfterOddsChange)

  await expect(
    game.setRestaurantOdds({ places: [{ placeId, percent: 99 }] }),
  ).rejects.toThrow()
  expect(
    (await database.db.select({ id: wheelEvents.id }).from(wheelEvents)).length,
  ).toBe(countAfterOddsChange)

  const activePlaceIds = (
    await database.db
      .select({ id: places.id })
      .from(places)
      .where(eq(places.active, true))
  ).map((place) => place.id)
  await database.db.update(places).set({ active: false })
  await database.db
    .update(places)
    .set({ active: true })
    .where(eq(places.id, placeId))
  const onePlaceWeight = (await game.listPlaces()).find(
    (place) => place.id === placeId,
  )!.logWeight
  await game.setPlaceWeight({
    placeId,
    weight: Math.exp(onePlaceWeight) * 2,
  })
  const onePlaceEvent = await latestEvent(placeId)
  expect(onePlaceEvent.kind).toBe('odds-changed')
  expect(onePlaceEvent.description).toContain('chance from 100.00% to 100.00%')
  expect(onePlaceEvent.description).toContain('relative weight from')
  await database.db
    .update(places)
    .set({ active: true })
    .where(inArray(places.id, activePlaceIds))

  const skipTime = new Date('2301-06-07T10:00:00.000Z')
  await game.setSchedule({
    timezone: 'UTC',
    time: '11:30',
    weekdays: [1, 2, 3, 4, 5, 6, 7],
  })
  const skipped = await game.setDrawSkip(true, skipTime)
  const skipEvent = await database.db
    .select()
    .from(wheelEvents)
    .where(eq(wheelEvents.kind, 'spin-skipped'))
    .orderBy(desc(wheelEvents.createdAt))
    .limit(1)
    .then(([entry]) => entry)
  expect(skipEvent?.drawLocalDate).toBe(skipped.localDate)
  expect(skipEvent?.description).toContain(skipped.localDate!)
  const eventCountAfterSkip = (
    await database.db.select({ id: wheelEvents.id }).from(wheelEvents)
  ).length

  await expect(
    game.setDrawSkip(false, new Date('2301-06-07T11:30:00.000Z')),
  ).rejects.toMatchObject({ code: 'DRAW_SKIP_NOT_CANCELLABLE' })
  expect((await game.getDrawSkip(skipTime)).localDate).toBe(skipped.localDate)
  expect(
    (await database.db.select({ id: wheelEvents.id }).from(wheelEvents)).length,
  ).toBe(eventCountAfterSkip)

  await game.setDrawSkip(false, new Date('2301-06-07T11:29:00.000Z'))
  const cancelEvent = await database.db
    .select()
    .from(wheelEvents)
    .where(eq(wheelEvents.kind, 'skip-cancelled'))
    .orderBy(desc(wheelEvents.createdAt))
    .limit(1)
    .then(([entry]) => entry)
  expect(cancelEvent).toMatchObject({
    drawLocalDate: skipped.localDate,
    description: `The spin scheduled for ${skipped.localDate} was restored.`,
  })
})
