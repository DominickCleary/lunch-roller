'use client'

import type { HealthLevel, Place } from '@lunch/contracts'
import { useState } from 'react'
import { defaultWheelColor } from '../lib/wheel-colors'
import { HealthSelect } from './health-label'
import './place-controls.css'

export function PlaceNameControl({
  place,
  editing,
  name,
  busy,
  onChange,
  onSave,
}: {
  place: Place
  editing: boolean
  name: string
  busy: boolean
  onChange: (name: string) => void
  onSave: () => Promise<void>
}) {
  return editing ? (
    <form
      className="inline-form"
      onSubmit={(event) => {
        event.preventDefault()
        void onSave()
      }}
    >
      <input
        aria-label={`Rename ${place.name}`}
        value={name}
        onChange={(event) => onChange(event.target.value)}
        maxLength={100}
      />
      <button
        type="submit"
        className="button button-light"
        disabled={busy || !name.trim()}
      >
        Save
      </button>
    </form>
  ) : (
    <span>
      {place.name} {!place.active && <small>archived</small>}
    </span>
  )
}

export function PlaceActionControls({
  place,
  busy,
  automaticColor,
  onRename,
  onUpdate,
}: {
  place: Place
  busy: boolean
  automaticColor?: string
  onRename: () => void
  onUpdate: (
    body: {
      healthLevel?: HealthLevel
      active?: boolean
      wheelColor?: string | null
    },
    notice: string,
  ) => Promise<void>
}) {
  return (
    <div className="table-actions">
      <HealthSelect
        label={`Health level for ${place.name}`}
        value={place.healthLevel}
        disabled={busy}
        onChange={(healthLevel) => {
          void onUpdate({ healthLevel }, 'Health level updated.')
        }}
      />
      <PlaceColourControl
        key={`${place.id}:${place.wheelColor ?? 'auto'}`}
        place={place}
        automaticColor={automaticColor}
        busy={busy}
        onSave={(wheelColor) =>
          onUpdate(
            { wheelColor },
            wheelColor
              ? 'Wheel colour saved.'
              : 'Automatic wheel colour restored.',
          )
        }
      />
      <button type="button" disabled={busy} onClick={onRename}>
        Rename
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void onUpdate(
            { active: !place.active },
            place.active ? 'Place archived.' : 'Place restored.',
          )
        }
      >
        {place.active ? 'Archive' : 'Restore'}
      </button>
    </div>
  )
}

function PlaceColourControl({
  place,
  automaticColor,
  busy,
  onSave,
}: {
  place: Place
  automaticColor?: string
  busy: boolean
  onSave: (value: string | null) => Promise<void>
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? place.wheelColor ?? automaticColor ?? defaultWheelColor
  return (
    <div className="place-colour-control">
      <label>
        <input
          type="color"
          aria-label={`Wheel colour for ${place.name}`}
          disabled={busy}
          value={value}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
        <span>
          Wheel colour <small>{draft ?? place.wheelColor ?? 'Automatic'}</small>
        </span>
      </label>
      {draft && draft.toLowerCase() !== place.wheelColor?.toLowerCase() && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void onSave(draft)}
        >
          Save colour
        </button>
      )}
      {place.wheelColor && (
        <button type="button" disabled={busy} onClick={() => void onSave(null)}>
          Use automatic
        </button>
      )}
    </div>
  )
}
