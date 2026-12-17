'use client'

import { useState } from 'react'
import { type Winner, winnerCanvas } from '../lib/winner-image'
import './copy-winner.css'

export function CopyWinner({ winner }: { winner: Winner }) {
  const [state, setState] = useState<'idle' | 'copying' | 'copied' | 'failed'>(
    'idle',
  )

  async function copy() {
    setState('copying')
    try {
      const canvas = winnerCanvas(winner)
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')
        throw new Error('Clipboard unavailable')
      const png = new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) =>
            blob ? resolve(blob) : reject(new Error('PNG unavailable')),
          'image/png',
        ),
      )
      // Start the clipboard write within the click gesture, even if encoding is asynchronous.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      setState('copied')
    } catch {
      setState('failed')
    }
  }

  return (
    <div className="winner-share">
      <button
        type="button"
        className="winner-copy"
        onClick={copy}
        disabled={state === 'copying'}
        aria-label="Copy winner image"
        title="Copy winner image"
      >
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        >
          {state === 'copied' ? (
            <path d="m4 12 5 5L20 6" />
          ) : (
            <>
              <rect x="8" y="8" width="12" height="13" rx="2" />
              <path d="M15 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3" />
            </>
          )}
        </svg>
        <span>{state === 'copied' ? 'Copied' : 'Copy image'}</span>
      </button>
      <span
        className={state === 'failed' ? 'winner-copy-error' : 'visually-hidden'}
        role="status"
      >
        {state === 'copied' && 'Winner image copied.'}
        {state === 'failed' && (
          <>
            Clipboard unavailable.{' '}
            <button
              type="button"
              onClick={() => {
                const link = document.createElement('a')
                link.href = winnerCanvas(winner).toDataURL('image/png')
                link.download = `lunch-winner-${winner.localDate}.png`
                link.click()
              }}
            >
              Download image
            </button>
          </>
        )}
      </span>
    </div>
  )
}
