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
  expect(wheelLabelColor('#001122')).toBe('#ffffff')
  expect(wheelLabelColor('#ffba49')).toBe('#000000')
  expect(wheelChance(0.000002)).toBe('<0.1%')
  expect(wheelChance(0.999999)).toBe('>99.9%')
  expect(wheelChance(1 / 3)).toBe('33.3%')
})
