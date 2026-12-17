'use client'

import { type CSSProperties, useEffect, useRef } from 'react'
import { paintWinnerImage, type Winner } from '../lib/winner-image'
import { CopyWinner } from './copy-winner'
import './winner-celebration.css'

const colours = ['#e7ce8c', '#a33832', '#d7d4c8', '#9c8049', '#737f86']

export function WinnerCelebration({
  winner,
  onClose,
}: {
  winner: Winner
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const artwork = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (artwork.current) paintWinnerImage(artwork.current, winner)
  }, [winner])
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="winner-dialog"
      aria-labelledby="winner-heading"
      aria-describedby="winner-verdict"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="winner-confetti" aria-hidden="true">
        {Array.from({ length: 60 }, (_, index) => ({
          id: `confetti-${index}`,
          index,
        })).map(({ id, index }) => (
          <i
            key={id}
            style={
              {
                '--x': `${(index * 37) % 101}vw`,
                '--drift': `${((index * 19) % 41) - 20}vw`,
                '--delay': `${((index * 13) % 23) / 10}s`,
                '--duration': `${3 + ((index * 7) % 16) / 10}s`,
                '--turn': `${(index % 2 ? 1 : -1) * (360 + index * 17)}deg`,
                background: colours[index % colours.length],
              } as CSSProperties
            }
          />
        ))}
      </div>
      <div className="winner-card">
        <h2 id="winner-heading" className="visually-hidden">
          The Wheel has spoken
        </h2>
        <p id="winner-verdict" className="visually-hidden">
          {winner.placeName} has been chosen.
        </p>
        <canvas
          role="img"
          aria-label={`Lunch winner for ${winner.localDate}: ${winner.placeName}`}
          ref={artwork}
          className="winner-artwork"
        />
        <div className="winner-actions">
          <button
            type="button"
            className="button button-dark"
            onClick={onClose}
          >
            Praise the Wheel
          </button>
          <CopyWinner winner={winner} />
        </div>
      </div>
    </dialog>
  )
}
