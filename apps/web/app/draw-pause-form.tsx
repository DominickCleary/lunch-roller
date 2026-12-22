import type { TodayResponse } from '@lunch/contracts'
import { useState } from 'react'

export function DrawPauseForm({
  today,
  busy,
  onSave,
}: {
  today: TodayResponse
  busy: boolean
  onSave: (resumeDate: string | null) => void
}) {
  const { pause, schedule } = today
  const [date, setDate] = useState(pause?.resumeDate ?? '')
  const tomorrow = new Date(`${today.localDate}T00:00:00Z`)
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onSave(date)
      }}
    >
      <h4>Pause for a break</h4>
      {pause && (
        <p role="status">
          Wheel paused until {pause.resumeDate}. Next roll on{' '}
          {pause.nextDrawDate} at {schedule.time}.
        </p>
      )}
      <p className="muted" id="pause-help">
        Pause rolls, bets and wheel purchases now. Skipped rolls refund open
        bets and staged influence. The wheel reopens at midnight on the date you
        choose and rolls on its usual schedule.
      </p>
      <label>
        Resume date ({schedule.timezone})
        <input
          type="date"
          required
          aria-describedby="pause-help"
          min={tomorrow.toISOString().slice(0, 10)}
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </label>
      <div className="inline-form">
        <button
          type="submit"
          className="button button-dark"
          disabled={busy || !date || date === pause?.resumeDate}
        >
          {pause ? 'Update resume date' : 'Pause wheel'}
        </button>
        {pause && (
          <button
            type="button"
            className="button button-light"
            disabled={busy}
            onClick={() => onSave(null)}
          >
            Resume now
          </button>
        )}
      </div>
    </form>
  )
}
