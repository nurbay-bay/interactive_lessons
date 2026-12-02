import { useEffect, useRef } from 'react'
import type { TurtleCmd } from './runner'

const SIZE = 400 // CSS size of the canvas
const WORLD = 640 // turtle coordinates visible: -320..320, close to a real turtle window

/** Replays recorded turtle commands with animation (speed 0 = instant, as in Python). */
export function TurtleCanvas({ commands, runId }: { commands: TurtleCmd[]; runId: number }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const ratio = window.devicePixelRatio || 1
    canvas.width = SIZE * ratio
    canvas.height = SIZE * ratio
    const k = (SIZE / WORLD) * ratio
    ctx.setTransform(k, 0, 0, k, (SIZE / 2) * ratio, (SIZE / 2) * ratio) // origin in the centre
    let bg = 'white'
    const done: TurtleCmd[] = []
    const turtles = new Map<unknown, { x: number; y: number; h: number; visible: boolean }>()
    let i = 0
    let frame = 0
    let partial = 0 // progress 0..1 of the current line

    const draw = (cmd: TurtleCmd, t = 1) => {
      const y = (v: unknown) => -Number(v) // turtle y grows up, canvas y grows down
      if (cmd.op === 'line') {
        const x1 = Number(cmd.x1), y1 = Number(cmd.y1)
        const x2 = x1 + (Number(cmd.x2) - x1) * t, y2 = y1 + (Number(cmd.y2) - y1) * t
        ctx.strokeStyle = String(cmd.color)
        ctx.lineWidth = Number(cmd.width) || 1
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(x1, y(y1))
        ctx.lineTo(x2, y(y2))
        ctx.stroke()
      } else if (cmd.op === 'fill') {
        const pts = cmd.points as [number, number][]
        ctx.fillStyle = String(cmd.color)
        ctx.beginPath()
        pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, y(py)) : ctx.moveTo(px, y(py))))
        ctx.closePath()
        ctx.fill()
      } else if (cmd.op === 'dot') {
        ctx.fillStyle = String(cmd.color)
        ctx.beginPath()
        ctx.arc(Number(cmd.x), y(cmd.y), Number(cmd.size) / 2, 0, Math.PI * 2)
        ctx.fill()
      } else if (cmd.op === 'text') {
        ctx.fillStyle = String(cmd.color)
        ctx.font = `${Number(cmd.size) || 12}px sans-serif`
        ctx.textAlign = (cmd.align as CanvasTextAlign) || 'left'
        ctx.fillText(String(cmd.text), Number(cmd.x), y(cmd.y))
      }
    }

    const redraw = () => {
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.restore()
      // fills first are drawn in order with everything else, like the real turtle
      for (const c of done) draw(c)
      if (i < commands.length && commands[i].op === 'line' && partial > 0) draw(commands[i], partial)
      for (const t of turtles.values()) {
        if (!t.visible) continue
        ctx.save()
        ctx.translate(t.x, -t.y)
        ctx.rotate((-t.h * Math.PI) / 180)
        ctx.fillStyle = '#0e9aa7'
        ctx.beginPath()
        ctx.moveTo(10, 0)
        ctx.lineTo(-6, 6)
        ctx.lineTo(-3, 0)
        ctx.lineTo(-6, -6)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
    }

    const step = () => {
      let budget = 1 // lines per frame at normal speed; speed 0 draws everything at once
      while (i < commands.length && budget > 0) {
        const c = commands[i]
        const t = turtles.get(c.id) ?? { x: 0, y: 0, h: 0, visible: true }
        turtles.set(c.id, t)
        const speed = Number(c.speed ?? 3)
        if (c.op === 'bg') bg = String(c.color)
        if (c.op === 'new') t.visible = c.visible !== false
        if (c.op === 'visible') t.visible = Boolean(c.visible)
        if (c.op === 'turn') t.h = Number(c.h)
        if (c.op === 'move') Object.assign(t, { x: Number(c.x), y: Number(c.y) })
        if (c.op === 'line') {
          if (speed === 0) partial = 1
          else partial += Math.min(1, speed / 6)
          if (partial < 1) {
            t.x = Number(c.x1) + (Number(c.x2) - Number(c.x1)) * partial
            t.y = Number(c.y1) + (Number(c.y2) - Number(c.y1)) * partial
            break
          }
          partial = 0
          Object.assign(t, { x: Number(c.x2), y: Number(c.y2) })
          budget -= speed === 0 ? 0 : 1
        }
        if (['line', 'fill', 'dot', 'text'].includes(c.op)) done.push(c)
        i++
      }
      redraw()
      if (i < commands.length) frame = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(frame)
  }, [commands, runId])

  return <canvas ref={ref} className="turtle-canvas" style={{ width: SIZE, height: SIZE }} />
}
