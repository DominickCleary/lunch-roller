import { calendarDateLabel } from './date-label'

export type Winner = { placeName: string; localDate: string }

/** Render the same artwork for the dialog, clipboard and download. */
export function paintWinnerImage(canvas: HTMLCanvasElement, winner: Winner) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Image rendering unavailable')
  const width = 840
  const nameFont = 'bold 68px Georgia, serif'
  ctx.font = nameFont
  const lines: string[] = []
  let line = ''
  for (const char of winner.placeName) {
    if (line && ctx.measureText(line + char).width > width - 104) {
      const space = line.lastIndexOf(' ')
      lines.push(space > 0 ? line.slice(0, space) : line)
      line = space > 0 ? line.slice(space + 1) : ''
    }
    line = (line + char).trimStart()
  }
  if (line) lines.push(line)

  const height = 328 + lines.length * 80
  canvas.width = width
  canvas.height = height
  const center = width / 2
  const background = ctx.createLinearGradient(0, 0, width, height)
  background.addColorStop(0, '#293a35')
  background.addColorStop(0.65, '#162724')
  background.addColorStop(1, '#101e1c')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#ad9462'
  ctx.lineWidth = 2
  ctx.strokeRect(12, 12, width - 24, height - 24)
  ctx.strokeStyle = '#536052'
  ctx.strokeRect(19, 19, width - 38, height - 38)

  // The wheel and pointer echo the mark on the result dialog.
  ctx.save()
  ctx.translate(center, 76)
  ctx.strokeStyle = '#f2d594'
  ctx.beginPath()
  ctx.arc(0, 0, 28, 0, 2 * Math.PI)
  for (let spoke = 0; spoke < 8; spoke++) {
    const angle = (spoke * Math.PI) / 4
    ctx.moveTo(6 * Math.cos(angle), 6 * Math.sin(angle))
    ctx.lineTo(26 * Math.cos(angle), 26 * Math.sin(angle))
  }
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(24, 0)
  ctx.lineTo(38, -7)
  ctx.lineTo(38, 7)
  ctx.fillStyle = '#f2d594'
  ctx.fill()
  ctx.restore()

  ctx.textAlign = 'center'
  ctx.fillStyle = '#d7c59f'
  ctx.font = 'bold 19px Arial, sans-serif'
  ctx.fillText('THE LUNCH DECREE', center, 146)
  ctx.fillStyle = '#f4efe2'
  ctx.font = '39px Georgia, serif'
  ctx.fillText('The Wheel has spoken', center, 200)
  ctx.fillStyle = '#f5d894'
  ctx.font = nameFont
  for (const [index, value] of lines.entries())
    ctx.fillText(value, center, 285 + index * 80)
  ctx.fillStyle = '#c9d4c8'
  ctx.font = '23px Arial, sans-serif'
  ctx.fillText('has been chosen.', center, height - 82)
  ctx.fillStyle = '#c6b99b'
  ctx.font = '20px Arial, sans-serif'
  ctx.fillText(calendarDateLabel(winner.localDate), center, height - 38)
}

export function winnerCanvas(winner: Winner) {
  const canvas = document.createElement('canvas')
  paintWinnerImage(canvas, winner)
  return canvas
}
