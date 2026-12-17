import { expect, it } from 'vitest'
import {
  resolveWheelColors,
  wheelChance,
  wheelLabelColor,
  wheelSliceColor,
} from './wheel-colors'

it('separates automatic neighbours on both sides of the seam as the wheel grows', () => {
  for (let count = 2; count <= 35; count++) {
    const options = Array.from({ length: count }, () => ({
      probability: 1 / count,
    }))
    const colors = resolveWheelColors(options)
    if (count <= 12) expect(new Set(colors).size).toBe(count)
    for (const [index, color] of colors.entries()) {
      expect(color).not.toBe(colors[(index + 1) % count])
      const midpoint = ((index + 0.5) * 360) / count
      expect(wheelSliceColor(options, 90 - midpoint, colors)).toBe(color)
    }
    expect(resolveWheelColors(options)).toEqual(colors)
  }
})

it('keeps fixed colours and separates visible neighbours across zero-sized segments', () => {
  const options = [
    { probability: 0.25, wheelColor: '#346CDB' },
    { probability: 0.25 },
    { probability: 0, wheelColor: '#ffffff' },
    { probability: 0.25, wheelColor: '#ffba49' },
    { probability: 0.25 },
  ]
  const colors = resolveWheelColors(options)
  expect(colors[0]).toBe('#346CDB')
  expect(colors[2]).toBe('#ffffff')
  expect(colors[3]).toBe('#ffba49')
  for (const index of [1, 4]) {
    expect(['#346cdb', '#ffba49']).not.toContain(colors[index]!.toLowerCase())
  }
  expect(wheelChance(0.000002)).toBe('<0.1%')
  expect(wheelChance(0.999999)).toBe('>99.9%')
  expect(wheelChance(1 / 3)).toBe('33.3%')
})

it('keeps parchment or ink labels readable on the palette and custom mid-tones', () => {
  const luminance = (hex: string) =>
    [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
      const offset = index * 2 + 1
      const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
      return (
        sum +
        weight *
          (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
      )
    }, 0)
  const automatic = resolveWheelColors(
    Array.from({ length: 12 }, () => ({ probability: 1 / 12 })),
  )
  const greys = Array.from(
    { length: 256 },
    (_, value) => '#' + value.toString(16).padStart(2, '0').repeat(3),
  )
  expect(wheelLabelColor('#001122')).toBe('#fbf3e1')
  expect(wheelLabelColor('#ffba49')).toBe('#171d1a')
  for (const fill of [...automatic, ...greys]) {
    const background = luminance(fill)
    const text = luminance(wheelLabelColor(fill))
    expect(
      (Math.max(background, text) + 0.05) / (Math.min(background, text) + 0.05),
    ).toBeGreaterThanOrEqual(4.5)
  }
})
