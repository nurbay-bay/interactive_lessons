/**
 * 3D view of the field and the robot (three.js). It only shows a recorded frame; the physics is in
 * sim.ts. Field x → scene x, field y → scene z, centimetres. Draws only when something changes.
 */
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TRACKS, WHEELS, type Build, type Field } from './field.ts'
import type { Color, Port } from './program.ts'
import { BODY_RADIUS, SENSOR_FORWARD, type Frame } from './sim.ts'

const HEX: Record<Color, string> = { white: '#f4f6f6', black: '#1c2021', red: '#e0483c', green: '#2fa35a', blue: '#2f6fd6', yellow: '#f2c230' }
const WALL_H = 9

function floorTexture(field: Field): THREE.CanvasTexture {
  const k = 5 // pixels per centimetre
  const canvas = document.createElement('canvas')
  canvas.width = field.width * k
  canvas.height = field.height * k
  const g = canvas.getContext('2d')!
  g.scale(k, k)
  g.fillStyle = HEX.white
  g.fillRect(0, 0, field.width, field.height)
  g.strokeStyle = '#dde4e4'
  g.lineWidth = 0.25
  // a 10 cm grid helps to estimate distances
  for (let x = 10; x < field.width; x += 10) g.strokeRect(x, 0, 0, field.height)
  for (let y = 10; y < field.height; y += 10) g.strokeRect(0, y, field.width, 0)
  for (const z of field.zones) {
    g.fillStyle = HEX[z.color]
    g.fillRect(z.x, z.y, z.w, z.h)
  }
  if (field.light) {
    g.fillStyle = 'rgba(0,0,0,0.12)'
    const c = field.light.cross
    for (let y = c.y + 2; y < c.y + c.h; y += 10) g.fillRect(c.x, y, c.w, 5) // zebra
  }
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const line of field.lines) {
    g.strokeStyle = HEX[line.color ?? 'black']
    g.lineWidth = line.width ?? 3
    g.beginPath()
    line.points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.stroke()
  }
  if (field.ring) {
    g.strokeStyle = HEX.black
    g.lineWidth = 1.2
    g.beginPath()
    g.arc(field.ring.x, field.ring.y, field.ring.r, 0, Math.PI * 2)
    g.stroke()
  }
  g.fillStyle = '#7b8a8a'
  g.font = '4px system-ui'
  g.fillText('10 см', 11.5, field.height - 2)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

type Mat = THREE.MeshStandardMaterial
const mat = (color: THREE.ColorRepresentation): Mat => new THREE.MeshStandardMaterial({ color, roughness: 0.65 })
function box(w: number, h: number, d: number, m: Mat, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
  mesh.position.set(x, y, z)
  return mesh
}
function cylinder(r: number, h: number, m: Mat, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), m)
  mesh.position.set(x, y, z)
  return mesh
}

/** the robot, facing -z; the shape follows the garage choices */
function robotModel(build: Build) {
  const group = new THREE.Group()
  const radius = BODY_RADIUS[build.track]
  const wheel = WHEELS[build.wheel] / 2
  const track = TRACKS[build.track]
  const body = mat(build.paint)
  const dark = mat('#30383a')
  const light = mat('#e9eeee')
  const y = wheel + 1.2

  group.add(box(track - 2.4, 3.6, radius * 1.5, body, 0, y, 0))
  group.add(box(track - 4, 2.2, radius, light, 0, y + 2.9, 1))
  const screen = box(track - 6, 0.3, 3.4, mat('#10201f'), 0, y + 4.15, 0)
  group.add(screen)
  const led = cylinder(0.8, 0.5, mat('#99a5a5'), 0, y + 4.2, 3.4)
  group.add(led)

  const wheels: THREE.Object3D[] = []
  for (const s of [-1, 1]) {
    const w = new THREE.Group()
    w.position.set((s * track) / 2, wheel, 0)
    const tyre = cylinder(wheel, 2, dark)
    tyre.rotation.z = Math.PI / 2
    const spoke = box(2.2, wheel * 1.4, 0.7, light)
    w.add(tyre, spoke)
    wheels.push(w)
    group.add(w)
  }
  group.add(new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), dark).translateY(1).translateZ(radius - 2))

  let arm: THREE.Object3D | undefined
  const colorPorts = (['C', 'D', 'E', 'F'] as Port[]).filter((p) => build.sensors[p] === 'color')
  for (const p of ['C', 'D', 'E', 'F'] as Port[]) {
    const kind = build.sensors[p]
    if (kind === 'color') {
      const side = colorPorts.length < 2 ? 0 : (colorPorts.indexOf(p) - (colorPorts.length - 1) / 2) * 5
      group.add(box(2.4, 2.6, 2.4, dark, side, 2.4, -SENSOR_FORWARD), box(1.4, 0.4, 1.4, mat('#8fd8d6'), side, 1, -SENSOR_FORWARD))
      group.add(box(1, 0.8, 3, dark, side, y - 1.4, -SENSOR_FORWARD + 2))
    } else if (kind === 'distance') {
      group.add(box(7, 3, 2, light, 0, y + 1.2, -radius * 0.75))
      for (const s of [-1.8, 1.8]) {
        const eye = cylinder(1.1, 0.6, dark, s, y + 1.2, -radius * 0.75 - 1.2)
        eye.rotation.x = Math.PI / 2
        group.add(eye)
      }
    } else if (kind === 'force') {
      group.add(box(track, 1.2, 1.2, mat('#e0483c'), 0, 2.6, -radius + 0.4), box(1, 1, 3, dark, 0, 2.8, -radius + 2))
    } else if (kind === 'motor') {
      arm = new THREE.Group()
      arm.position.set(track / 2 - 0.6, y + 3, 2)
      const hub = cylinder(1.8, 2.4, light)
      hub.rotation.z = Math.PI / 2
      arm.add(hub, box(1, 1.2, 8, mat('#f2c230'), 1.4, 0, -3))
      group.add(arm)
    }
  }
  return { group, wheels, arm, led: led.material as Mat }
}

type Api = { show: (frame: Frame) => void; view: (top: boolean) => void }

function createScene(host: HTMLElement, field: Field, build: Build): Api & { dispose: () => void } {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  host.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 3000)
  scene.add(new THREE.HemisphereLight('#ffffff', '#8c9a9a', 2.2))
  const sun = new THREE.DirectionalLight('#ffffff', 1.1)
  sun.position.set(field.width, 220, field.height * 1.5)
  scene.add(sun)

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(field.width, field.height), new THREE.MeshStandardMaterial({ map: floorTexture(field), roughness: 0.9 }))
  floor.rotation.x = -Math.PI / 2
  floor.position.set(field.width / 2, 0, field.height / 2)
  scene.add(floor)

  const wallMat = mat('#7d9a9a')
  const border = mat('#b9c8c8')
  const wall = ([x1, y1, x2, y2]: number[], m: Mat, h: number) => {
    const len = Math.hypot(x2 - x1, y2 - y1)
    const mesh = box(len + 1.6, h, 1.6, m, (x1 + x2) / 2, h / 2, (y1 + y2) / 2)
    mesh.rotation.y = -Math.atan2(y2 - y1, x2 - x1)
    scene.add(mesh)
  }
  const { width: w, height: h } = field
  for (const e of [[0, 0, w, 0], [w, 0, w, h], [w, h, 0, h], [0, h, 0, 0]]) wall(e, border, 3)
  for (const e of field.walls) wall(e, wallMat, WALL_H)

  const pins = field.pins.map(([x, y]) => {
    const g = new THREE.Group()
    g.add(cylinder(2.4, 8, mat('#f4f6f6'), 0, 4, 0), cylinder(2.5, 2, mat('#e0483c'), 0, 6, 0))
    g.position.set(x, 0, y)
    scene.add(g)
    return g
  })

  let signal: Mat | undefined
  let panel: Mat | undefined
  if (field.light) {
    const s = field.light.stop
    panel = new THREE.MeshStandardMaterial({ color: '#99a5a5' })
    const plate = box(s.w, 0.2, s.h, panel, s.x + s.w / 2, 0.12, s.y + s.h / 2)
    scene.add(plate)
    signal = mat('#99a5a5')
    const c = field.light.cross
    scene.add(cylinder(0.8, 24, mat('#30383a'), c.x - 3, 12, c.y - 2), box(5, 7, 5, mat('#30383a'), c.x - 3, 25, c.y - 2))
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(2.8, 16, 12), signal).translateX(c.x - 3).translateY(25).translateZ(c.y + 0.6))
  }

  const robot = robotModel(build)
  scene.add(robot.group)

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(field.width / 2, 0, field.height / 2)
  controls.maxPolarAngle = Math.PI / 2.1
  controls.minDistance = 40
  controls.maxDistance = 800

  let queued = 0
  const draw = () => {
    if (!queued)
      queued = requestAnimationFrame(() => {
        queued = 0
        renderer.render(scene, camera)
      })
  }
  controls.addEventListener('change', draw)

  let top = false
  const view = (next: boolean) => {
    top = next
    const fov = Math.tan((camera.fov * Math.PI) / 360)
    // far enough for the whole field in both directions of the canvas
    const fit = Math.max(field.width / 2 / (fov * camera.aspect), field.height / 2 / fov) * 1.12
    const tilt = top ? 0.001 : 0.72
    camera.position.set(field.width / 2, fit * Math.cos(tilt), field.height / 2 + fit * Math.sin(tilt))
    controls.target.set(field.width / 2, 0, field.height / 2)
    controls.update()
    draw()
  }

  const resize = new ResizeObserver(() => {
    const width = host.clientWidth
    const height = host.clientHeight
    if (!width || !height) return
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    view(top)
  })
  resize.observe(host)

  let travelled = 0
  let last: Frame | undefined
  const show = (f: Frame) => {
    robot.group.position.set(f.x, 0, f.y)
    robot.group.rotation.y = (-f.angle * Math.PI) / 180
    if (last) travelled += Math.hypot(f.x - last.x, f.y - last.y)
    if (f.t === 0) travelled = 0
    last = f
    for (const wh of robot.wheels) wh.rotation.x = -travelled / (WHEELS[build.wheel] / 2)
    if (robot.arm) robot.arm.rotation.x = (-f.arm * Math.PI) / 180
    robot.led.color.set(f.led ? HEX[f.led] : '#99a5a5')
    robot.led.emissive.set(f.led ? HEX[f.led] : '#000000')
    f.pins.forEach(([x, y], i) => pins[i]?.position.set(x, 0, y))
    if (f.light && signal && panel) {
      signal.color.set(HEX[f.light])
      signal.emissive.set(HEX[f.light])
      panel.color.set(HEX[f.light])
    }
    draw()
  }

  return {
    show,
    view,
    dispose() {
      cancelAnimationFrame(queued)
      resize.disconnect()
      controls.dispose()
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
        const m = mesh.material as (Mat & { map?: THREE.Texture | null }) | undefined
        m?.map?.dispose()
        m?.dispose()
      })
      renderer.dispose()
      renderer.forceContextLoss() // browsers allow only a handful of 3D canvases at once
      renderer.domElement.remove()
    },
  }
}

export function Scene(props: { field: Field; build: Build; frame: Frame; top: boolean; fallback: string }) {
  const { field, build, frame, top, fallback } = props
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const latest = useRef(frame)
  const [failed, setFailed] = useState(false)
  const fieldKey = JSON.stringify(field)
  const buildKey = JSON.stringify(build)

  useEffect(() => {
    try {
      const scene = createScene(host.current!, JSON.parse(fieldKey) as Field, JSON.parse(buildKey) as Build)
      api.current = scene
      scene.show(latest.current)
      return () => {
        api.current = null
        scene.dispose()
      }
    } catch (e) {
      console.warn('3D is not available', e)
      setFailed(true)
    }
  }, [fieldKey, buildKey])
  useEffect(() => {
    latest.current = frame
    api.current?.show(frame)
  }, [frame])
  useEffect(() => api.current?.view(top), [top])

  return (
    <div ref={host} className="rb-scene">
      {failed && <p className="error">{fallback}</p>}
    </div>
  )
}
