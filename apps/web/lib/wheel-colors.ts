import type { Draw } from '@lunch/contracts'

const wheelColors = [
  '#cda655', // brass
  '#2e6962', // deep verdigris
  '#a75444', // terracotta
  '#416780', // slate blue
  '#98a66f', // sage
  '#83465b', // mulberry
  '#d5b889', // sandstone
  '#608f91', // patinated copper
  '#b77b4f', // burnished copper
  '#695575', // plum
  '#626d3f', // olive
  '#bd8275', // rose clay
] as const

export const defaultWheelColor = wheelColors[0]

type WheelOption = { probability: number; wheelColor?: string | null }

function rgb(hex: string) {
  return [1, 3, 5].map((start) =>
    Number.parseInt(hex.slice(start, start + 2), 16),
  )
}

const candidates = wheelColors.map((hex) => ({ hex, channels: rgb(hex) }))

function distanceToNearest(channels: number[], others: number[][]) {
  if (!others.length) return 3 * 255 ** 2 + 1
  return Math.min(
    ...others.map((other) =>
      channels.reduce(
        (distance, value, channel) => distance + (value - other[channel]!) ** 2,
        0,
      ),
    ),
  )
}

/** Allocate colours in circular wheel order, including both sides of any fixed colour. */
export function resolveWheelColors(options: readonly WheelOption[]): string[] {
  const colors = options.map((option) => option.wheelColor ?? '')
  const visible = options.flatMap((option, i) =>
    option.probability > 0 ? [i] : [],
  )
  const uses = new Map<string, number>()
  for (const index of visible) {
    const color = colors[index]?.toLowerCase()
    if (color) uses.set(color, (uses.get(color) ?? 0) + 1)
  }
  for (const [position, index] of visible.entries()) {
    if (colors[index]) continue
    const neighbors = [
      visible[(position + visible.length - 1) % visible.length]!,
      visible[(position + 1) % visible.length]!,
    ].flatMap((neighbor) => (colors[neighbor] ? [rgb(colors[neighbor]!)] : []))
    const usedChannels = [...uses.keys()].map(rgb)
    const choices = candidates.map(({ hex, channels }) => ({
      hex,
      uses: uses.get(hex) ?? 0,
      distance: distanceToNearest(channels, neighbors),
      variety: distanceToNearest(channels, usedChannels),
    }))
    // Keep neighbours distinct, then maximize variety across the whole wheel.
    const distinct = choices.filter((choice) => choice.distance >= 68 ** 2)
    const best = distinct.length
      ? distinct.sort(
          (a, b) =>
            a.uses - b.uses || b.variety - a.variety || b.distance - a.distance,
        )[0]!
      : choices.sort((a, b) => b.distance - a.distance)[0]!
    colors[index] = best.hex
    uses.set(best.hex, best.uses + 1)
  }
  return colors.map((color, i) => color || wheelColors[i % wheelColors.length]!)
}

export function wheelColorsByPlace(
  options: readonly (WheelOption & { placeId: string })[],
  colors = resolveWheelColors(options),
) {
  return new Map(options.map((place, i) => [place.placeId, colors[i]!]))
}

function luminance(color: string) {
  const [r, g, b] = rgb(color).map((value) => {
    const channel = value / 255
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

const ink = '#171d1a'
const parchment = '#fbf3e1'
const minimumLightFill = (luminance(ink) + 0.05) * 4.5 - 0.05
const maximumDarkFill = (luminance(parchment) + 0.05) / 4.5 - 0.05

export function wheelLabelColor(background: string) {
  const lightness = luminance(background)
  if (lightness >= minimumLightFill) return ink
  if (lightness <= maximumDarkFill) return parchment
  // Some custom mid-tones need full black or white to keep small odds legible.
  return lightness >= 0.175 ? '#000000' : '#ffffff'
}

const percent = new Intl.NumberFormat('en-GB', {
  style: 'percent',
  maximumFractionDigits: 1,
})
export function wheelChance(probability: number) {
  if (probability > 0 && probability < 0.001) return '<0.1%'
  if (probability < 1 && probability > 0.999) return '>99.9%'
  return percent.format(probability)
}

export function wheelSliceColor(
  options: readonly WheelOption[],
  rotation: number,
  palette: readonly string[] = resolveWheelColors(options),
) {
  if (!options.length) return '#d9ddd1'
  const angle = (((90 - (rotation % 360)) % 360) + 360) % 360
  let end = 0
  for (let index = 0; index < options.length; index += 1) {
    end += (options[index]?.probability ?? 0) * 360
    if (angle < end || index === options.length - 1)
      return palette[index] ?? '#d9ddd1'
  }
  return palette[0] ?? '#d9ddd1'
}

/** Keep the current winner under the pointer as live slices resize. */
export function wheelRestingRotation(
  options: readonly Pick<Draw['snapshot'][number], 'placeId' | 'probability'>[],
  winnerId: string | undefined,
) {
  let before = 0
  for (const option of options) {
    if (option.placeId === winnerId && option.probability > 0)
      return (
        (((90 - (before + option.probability / 2) * 360) % 360) + 360) % 360
      )
    before += option.probability
  }
  return 0
}
