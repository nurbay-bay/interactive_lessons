/**
 * 3D view of the field and the robot (three.js). It only shows a recorded frame; the physics is in
 * sim.ts. Field x → scene x, field y → scene z, centimetres. Draws only when something changes.
 */
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { BODY_RADIUS, motors, TRACKS, type Build, type Field, type MotorPart, type Part } from './field.ts'
import type { Color } from './program.ts'
import type { Frame } from './sim.ts'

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

const rad = (deg: number) => (deg * Math.PI) / 180

/** one part around its own centre, looking -z; `spin` is what a motor turns */
function partModel(p: Part): { group: THREE.Group; spin?: (deg: number) => void } {
  if (p.kind === 'motor') return motorModel(p)
  const group = new THREE.Group()
  const dark = mat('#30383a')
  if (p.kind === 'box') group.add(box(p.w, p.h, p.l, mat(p.color)))
  else if (p.kind === 'color') group.add(box(2.4, 2.6, 2.4, dark, 0, 0.6, 0), box(1.4, 0.4, 1.4, mat('#8fd8d6'), 0, -0.8, 0))
  else if (p.kind === 'distance') {
    group.add(box(7, 3, 2, mat('#e9eeee'), 0, 0, 1.2))
    for (const s of [-1.8, 1.8]) {
      const eye = cylinder(1.1, 0.6, dark, s, 0, 0)
      eye.rotation.x = Math.PI / 2
      group.add(eye)
    }
  } else group.add(box(11, 1.2, 1.2, mat('#e0483c')), box(2, 1.6, 1.6, dark, 0, 0, 1.2))
  return { group }
}

function motorModel(p: MotorPart): { group: THREE.Group; spin: (deg: number) => void } {
  const group = new THREE.Group()
  const rotor = new THREE.Group()
  const light = mat('#e9eeee')
  const flat = p.axis === 'up'
  const wheel = p.attach === 'wheel'
  // the motor body sits inwards of a wheel, so the two do not overlap
  const inward = wheel && !flat ? (p.x < 0 ? 2.4 : -2.4) : 0
  group.add(box(2.8, 2.8, 3.8, light, inward, flat ? -2 : 0, 0))
  if (wheel) {
    const tyre = cylinder(p.size / 2, 2, mat('#30383a'))
    if (!flat) tyre.rotation.z = Math.PI / 2
    rotor.add(tyre, box(flat ? p.size * 0.7 : 2.2, flat ? 2.2 : p.size * 0.7, 0.7, light))
  } else {
    const hub = cylinder(1.6, 1.6, mat('#7d9a9a'))
    if (!flat) hub.rotation.z = Math.PI / 2
    rotor.add(hub)
    if (p.attach === 'beam') rotor.add(box(1.6, 1.4, p.size, mat('#f2c230'), flat ? 0 : p.x < 0 ? -1.4 : 1.4, flat ? 1 : 0, -p.size / 2))
  }
  group.add(rotor)
  const spin = (deg: number) => {
    if (flat) rotor.rotation.y = -rad(deg)
    else rotor.rotation.x = -rad(deg)
  }
  return { group, spin }
}

/** the robot, facing -z (robot y forward → scene -z); the shape follows the garage */
function robotModel(build: Build) {
  const group = new THREE.Group()
  const radius = BODY_RADIUS[build.track]
  const width = TRACKS[build.track] - 2.4
  const y = 4
  group.add(box(width, 3.6, radius * 1.5, mat(build.paint), 0, y, 0))
  group.add(box(width - 1.6, 2.2, radius, mat('#e9eeee'), 0, y + 2.9, 1))
  group.add(box(width - 3.6, 0.3, 3.4, mat('#10201f'), 0, y + 4.15, 0))
  const led = cylinder(0.8, 0.5, mat('#99a5a5'), 0, y + 4.2, 3.4)
  group.add(led)
  group.add(new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), mat('#30383a')).translateY(1).translateZ(radius - 2))

  const spins: ((deg: number) => void)[] = []
  const byPort = motors(build).sort((a, b) => a.port.localeCompare(b.port)) // the order of Frame.motors
  for (const p of build.parts) {
    const model = partModel(p)
    model.group.position.set(p.x, p.z, -p.y)
    model.group.rotation.y = -rad(p.yaw)
    group.add(model.group)
    if (p.kind === 'motor' && model.spin) spins[byPort.indexOf(p)] = model.spin
  }
  return { group, spins, led: led.material as Mat }
}

function dispose(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    mesh.geometry?.dispose()
    const m = mesh.material as (Mat & { map?: THREE.Texture | null }) | undefined
    m?.map?.dispose()
    m?.dispose()
  })
}

/** side or top view of the whole field, or close to the robot (while it is being built) */
export type View = 'side' | 'top' | 'robot'
type Api = { show: (frame: Frame) => void; view: (view: View) => void; build: (build: Build) => void }

function createScene(host: HTMLElement, field: Field): Api & { dispose: () => void } {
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

  let robot: ReturnType<typeof robotModel> | undefined

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(field.width / 2, 0, field.height / 2)
  controls.maxPolarAngle = Math.PI / 2.1
  controls.minDistance = 25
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

  let current: View = 'side'
  let last: Frame | undefined
  const view = (next: View) => {
    current = next
    if (next === 'robot') {
      const x = last?.x ?? field.start.x
      const y = last?.y ?? field.start.y
      const turn = rad(last?.angle ?? field.start.angle)
      // from the front-right of the robot
      camera.position.set(x + 38 * Math.sin(turn + 0.7), 34, y - 38 * Math.cos(turn + 0.7))
      controls.target.set(x, 4, y)
    } else {
      const fov = Math.tan((camera.fov * Math.PI) / 360)
      // far enough for the whole field in both directions of the canvas
      const fit = Math.max(field.width / 2 / (fov * camera.aspect), field.height / 2 / fov) * 1.12
      const tilt = next === 'top' ? 0.001 : 0.72
      camera.position.set(field.width / 2, fit * Math.cos(tilt), field.height / 2 + fit * Math.sin(tilt))
      controls.target.set(field.width / 2, 0, field.height / 2)
    }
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
    view(current)
  })
  resize.observe(host)

  const show = (f: Frame) => {
    last = f
    f.pins.forEach(([x, y], i) => pins[i]?.position.set(x, 0, y))
    if (f.light && signal && panel) {
      signal.color.set(HEX[f.light])
      signal.emissive.set(HEX[f.light])
      panel.color.set(HEX[f.light])
    }
    if (robot) {
      robot.group.position.set(f.x, 0, f.y)
      robot.group.rotation.y = -rad(f.angle)
      const { spins } = robot
      f.motors.forEach((deg, i) => spins[i]?.(deg))
      robot.led.color.set(f.led ? HEX[f.led] : '#99a5a5')
      robot.led.emissive.set(f.led ? HEX[f.led] : '#000000')
    }
    draw()
  }

  return {
    show,
    view,
    build(build: Build) {
      if (robot) {
        scene.remove(robot.group)
        dispose(robot.group)
      }
      robot = robotModel(build)
      scene.add(robot.group)
      if (last) show(last)
      else draw()
    },
    dispose() {
      cancelAnimationFrame(queued)
      resize.disconnect()
      controls.dispose()
      dispose(scene)
      renderer.dispose()
      renderer.forceContextLoss() // browsers allow only a handful of 3D canvases at once
      renderer.domElement.remove()
    },
  }
}

export function Scene(props: { field: Field; build: Build; frame: Frame; view: View; fallback: string }) {
  const { field, build, frame, view, fallback } = props
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const latest = useRef({ frame, build, view })
  const [failed, setFailed] = useState(false)
  const fieldKey = JSON.stringify(field)
  const buildKey = JSON.stringify(build)

  useEffect(() => {
    try {
      const scene = createScene(host.current!, JSON.parse(fieldKey) as Field)
      api.current = scene
      scene.build(latest.current.build)
      scene.show(latest.current.frame)
      scene.view(latest.current.view)
      return () => {
        api.current = null
        scene.dispose()
      }
    } catch (e) {
      console.warn('3D is not available', e)
      setFailed(true)
    }
  }, [fieldKey])
  useEffect(() => {
    latest.current.build = JSON.parse(buildKey) as Build
    api.current?.build(latest.current.build)
  }, [buildKey])
  useEffect(() => {
    latest.current.frame = frame
    api.current?.show(frame)
  }, [frame])
  useEffect(() => {
    latest.current.view = view
    api.current?.view(view)
  }, [view])

  return (
    <div ref={host} className="rb-scene">
      {failed && <p className="error">{fallback}</p>}
    </div>
  )
}
