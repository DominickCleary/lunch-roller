'use client'

import type { DrawInfluencePosition } from '@lunch/contracts'
import { useState } from 'react'
import './draw-positions.css'

type PositionView = 'restaurants' | 'people'
type Totals = Pick<
  DrawInfluencePosition,
  'boosts' | 'reductions' | 'boostTokens' | 'reductionTokens'
>
const emptyTotals: Totals = {
  boosts: 0,
  reductions: 0,
  boostTokens: 0,
  reductionTokens: 0,
}
const statusLabel = {
  staged: 'Staged',
  locked: 'Locked',
  committed: 'Committed',
} as const

function addPosition(total: Totals, position: DrawInfluencePosition) {
  total.boosts += position.boosts
  total.reductions += position.reductions
  total.boostTokens += position.boostTokens
  total.reductionTokens += position.reductionTokens
}

const numbers = new Intl.NumberFormat('en-GB')

function unitCount(value: number) {
  return `${numbers.format(value)} ${value === 1 ? 'unit' : 'units'}`
}

function PositionBar({
  restaurant,
  direction,
  tokens,
  units,
  peak,
}: {
  restaurant: string
  direction: 'boost' | 'reduction'
  tokens: number
  units: number
  peak: number
}) {
  const amount = numbers.format(tokens)
  return (
    <td>
      <span className="position-series-label" aria-hidden="true">
        <strong>{amount}</strong>
        {units > 0 && <small> · {unitCount(units)}</small>}
      </span>
      <meter
        className={`position-series-track position-series-${direction}`}
        min={0}
        max={peak}
        value={tokens}
        aria-label={`${restaurant} ${direction} backing`}
        aria-valuetext={`${amount} tokens from ${unitCount(units)} of ${direction}`}
      />
    </td>
  )
}

export function DrawPositions({
  positions,
  localDate,
}: {
  positions: DrawInfluencePosition[]
  localDate: string
}) {
  const [view, setView] = useState<PositionView>('restaurants')
  const restaurants = new Map<string, Totals & { name: string }>()
  const people = new Map<string, string>()
  const cells = new Map<
    string,
    Totals & { statuses: Set<DrawInfluencePosition['status']> }
  >()

  for (const position of positions) {
    const restaurant = restaurants.get(position.placeId) ?? {
      name: position.placeName,
      ...emptyTotals,
    }
    addPosition(restaurant, position)
    restaurants.set(position.placeId, restaurant)
    people.set(position.participantId, position.participantName)

    const key = `${position.participantId}:${position.placeId}`
    const cell = cells.get(key) ?? {
      ...emptyTotals,
      statuses: new Set<DrawInfluencePosition['status']>(),
    }
    addPosition(cell, position)
    cell.statuses.add(position.status)
    cells.set(key, cell)
  }

  const restaurantRows = [...restaurants.entries()]
    .map(([id, restaurant]) => ({ id, ...restaurant }))
    .sort(
      (a, b) =>
        b.boostTokens + b.reductionTokens - a.boostTokens - a.reductionTokens ||
        a.name.localeCompare(b.name),
    )
  const peopleRows = [...people.entries()].sort((a, b) =>
    a[1].localeCompare(b[1]),
  )
  const peak = Math.max(
    1,
    ...restaurantRows.flatMap((row) => [row.boostTokens, row.reductionTokens]),
  )
  const status = positions.some((position) => position.status === 'staged')
    ? 'staged'
    : positions.some((position) => position.status === 'locked')
      ? 'locked'
      : 'committed'

  return (
    <section
      className="activity-panel draw-positions"
      aria-label="Draw influence positions"
    >
      <div className="activity-panel-heading">
        <div>
          <h3>Positions for the draw</h3>
          <p>
            Original token costs for the{' '}
            <time dateTime={localDate}>{localDate}</time> spin, after refunds.
          </p>
        </div>
        <span className={`position-state position-state-${status}`}>
          {statusLabel[status]}
        </span>
      </div>

      <fieldset
        className="position-view-switch"
        aria-label="Position comparison"
      >
        <button
          type="button"
          aria-pressed={view === 'restaurants'}
          onClick={() => setView('restaurants')}
        >
          By restaurant
        </button>
        <button
          type="button"
          aria-pressed={view === 'people'}
          onClick={() => setView('people')}
        >
          By person
        </button>
      </fieldset>

      {view === 'restaurants' ? (
        <table
          className="position-comparison"
          aria-label="Position tokens by restaurant"
        >
          <thead>
            <tr>
              <th scope="col">Restaurant</th>
              <th scope="col">Boost tokens</th>
              <th scope="col">Reduction tokens</th>
            </tr>
          </thead>
          <tbody>
            {restaurantRows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.name}</th>
                <PositionBar
                  restaurant={row.name}
                  direction="boost"
                  tokens={row.boostTokens}
                  units={row.boosts}
                  peak={peak}
                />
                <PositionBar
                  restaurant={row.name}
                  direction="reduction"
                  tokens={row.reductionTokens}
                  units={row.reductions}
                  peak={peak}
                />
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <p className="position-matrix-key">
            <span className="position-matrix-boost">+ Boost</span>
            <span className="position-matrix-reduction">− Reduction</span>
            <span>Tokens · units held</span>
          </p>
          <section
            className="position-matrix-scroll"
            aria-label="Person by restaurant backing matrix"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: A keyboard user can focus the matrix and scroll across restaurants.
            tabIndex={0}
          >
            <table className="position-matrix">
              <caption className="visually-hidden">
                Current backing by person and restaurant
              </caption>
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  {restaurantRows.map((restaurant) => (
                    <th scope="col" key={restaurant.id}>
                      {restaurant.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {peopleRows.map(([personId, personName]) => (
                  <tr key={personId}>
                    <th scope="row">{personName}</th>
                    {restaurantRows.map((restaurant) => {
                      const cell = cells.get(`${personId}:${restaurant.id}`)
                      if (!cell) {
                        return (
                          <td
                            key={restaurant.id}
                            className="position-matrix-empty"
                            aria-label={`${personName} at ${restaurant.name}: no active position`}
                          >
                            ·
                          </td>
                        )
                      }
                      const state = [...cell.statuses]
                        .map((status) => statusLabel[status])
                        .join(', ')
                      return (
                        <td
                          key={restaurant.id}
                          aria-label={`${personName} at ${restaurant.name}: ${numbers.format(cell.boostTokens)} boost tokens from ${unitCount(cell.boosts)}; ${numbers.format(cell.reductionTokens)} reduction tokens from ${unitCount(cell.reductions)}; ${state}`}
                        >
                          {cell.boosts > 0 && (
                            <span className="position-matrix-boost">
                              +{numbers.format(cell.boostTokens)}{' '}
                              <small>· {unitCount(cell.boosts)}</small>
                            </span>
                          )}
                          {cell.reductions > 0 && (
                            <span className="position-matrix-reduction">
                              −{numbers.format(cell.reductionTokens)}{' '}
                              <small>· {unitCount(cell.reductions)}</small>
                            </span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </section>
  )
}
