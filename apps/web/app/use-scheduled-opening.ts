'use client'

import { type RefObject, useEffect, useEffectEvent, useState } from 'react'
import { openingRotation } from '../lib/wheel-animation'

/** Present the opening turn on the server clock while the committed draw is in transit. */
export function useScheduledOpening(
  wheelRef: RefObject<HTMLDivElement | null>,
  clientDueAt: number | null,
  durationMs: number,
  colorAt: (angle: number) => string,
) {
  const [openingAt, setOpeningAt] = useState<number | null>(null)
  const pointerColor = useEffectEvent(colorAt)
  useEffect(() => {
    const wheel = wheelRef.current
    if (clientDueAt === null || !wheel) return
    const deadline = clientDueAt
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let timer: number
    let frame: number
    let previousTransform: string | null = null
    const stop = () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      if (previousTransform !== null) {
        wheel.style.transform = previousTransform
        previousTransform = null
      }
      wheel.parentElement?.style.removeProperty('--opening-pointer')
      setOpeningAt(null)
    }
    const paint = () => {
      const elapsed = performance.now() - deadline
      if (document.hidden || reduced.matches || elapsed >= durationMs) {
        stop()
      } else if (elapsed < 0) {
        timer = window.setTimeout(paint, Math.min(30_000, -elapsed))
      } else {
        if (previousTransform === null) {
          previousTransform = wheel.style.transform
          setOpeningAt(deadline)
        }
        const angle = openingRotation(elapsed)
        wheel.style.transform = `rotate(${angle}deg)`
        wheel.parentElement?.style.setProperty(
          '--opening-pointer',
          pointerColor(angle),
        )
        frame = requestAnimationFrame(paint)
      }
    }
    const resume = () => {
      stop()
      paint()
    }
    paint()
    document.addEventListener('visibilitychange', resume)
    reduced.addEventListener('change', resume)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', resume)
      reduced.removeEventListener('change', resume)
    }
  }, [clientDueAt, durationMs, wheelRef])
  return clientDueAt !== null && openingAt === clientDueAt
}
