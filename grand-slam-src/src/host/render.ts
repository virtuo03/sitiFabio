import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { CharacterDef } from '../characters'
import { COURT, type Game, type GPlayer } from './game'

const TEAM_COLOR = { A: 0x4fd5ff, B: 0xff5d73 }
const gltfCache = new Map<string, Promise<GLTF | null>>()
const loader = new GLTFLoader()

/** Carica un .glb solo se esiste davvero (evita errori quando il file manca). */
function loadModel(url: string): Promise<GLTF | null> {
  let p = gltfCache.get(url)
  if (!p) {
    p = (async () => {
      try {
        const head = await fetch(url, { method: 'HEAD' })
        const type = head.headers.get('content-type') ?? ''
        if (!head.ok || type.includes('text/html')) return null
        return await loader.loadAsync(url)
      } catch {
        return null
      }
    })()
    gltfCache.set(url, p)
  }
  return p
}

// Nomi delle animazioni cercati nel tuo modello (non importa maiuscole/minuscole)
const CLIP_MATCH: Record<'idle' | 'run' | 'swing', RegExp> = {
  idle: /idle|stand|wait/i,
  run: /run|walk|move|jog/i,
  swing: /swing|hit|serve|attack|racket|racquet/i,
}

interface PlayerView {
  root: THREE.Group
  body: THREE.Group
  arm: THREE.Group | null
  fallback: THREE.Group | null
  mixer: THREE.AnimationMixer | null
  actions: Partial<Record<'idle' | 'run' | 'swing', THREE.AnimationAction>>
  current: 'idle' | 'run' | 'swing' | null
  label: THREE.Sprite
}

export class View {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 200)
  private ball: THREE.Mesh
  private ballShadow: THREE.Mesh
  private views = new Map<string, PlayerView>()
  private clock = 0

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    host.appendChild(this.renderer.domElement)

    this.scene.background = new THREE.Color(0x120f1c)
    this.scene.fog = new THREE.Fog(0x120f1c, 35, 70)

    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a1f5c, 1.1))
    const sun = new THREE.DirectionalLight(0xffffff, 2.2)
    sun.position.set(-8, 18, 10)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 16, bottom: -16, near: 1, far: 50 })
    this.scene.add(sun)

    this.buildCourt()

    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 24, 18),
      new THREE.MeshStandardMaterial({ color: 0xe4f23a, emissive: 0x6b7300, roughness: 0.6 }),
    )
    this.ball.castShadow = true
    this.scene.add(this.ball)
    this.ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4 }),
    )
    this.ballShadow.rotation.x = -Math.PI / 2
    this.scene.add(this.ballShadow)

    addEventListener('resize', () => this.resize())
    this.resize()
  }

  private resize() {
    const w = this.host.clientWidth || innerWidth
    const h = this.host.clientHeight || innerHeight
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    const back = Math.max(1, 1.78 / this.camera.aspect)
    this.camera.position.set(0, 15 * back, 19 * back)
    this.camera.lookAt(0, 0, 0.5)
    this.camera.updateProjectionMatrix()
  }

  private buildCourt() {
    const mat = (c: number) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 })
    const plane = (w: number, l: number, c: number, y: number, x = 0, z = 0, shadow = false) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat(c))
      m.rotation.x = -Math.PI / 2
      m.position.set(x, y, z)
      m.receiveShadow = shadow
      this.scene.add(m)
    }
    plane(30, 34, 0x2a8a68, -0.01, 0, 0, true) // erba/area esterna
    plane(COURT.halfW * 2 + 3.2, COURT.halfL * 2 + 4.4, 0x2158b8, 0, 0, 0, true) // cemento
    plane(COURT.halfW * 2, COURT.halfL * 2, 0x2f6fd6, 0.005, 0, 0, true) // campo

    const line = (w: number, l: number, x: number, z: number) => plane(w, l, 0xffffff, 0.012, x, z)
    const t = 0.08
    line(t, COURT.halfL * 2, -COURT.halfW, 0)
    line(t, COURT.halfL * 2, COURT.halfW, 0)
    line(COURT.halfW * 2, t, 0, -COURT.halfL)
    line(COURT.halfW * 2, t, 0, COURT.halfL)
    line(t, COURT.halfL * 1.45, 0, 0) // linea centrale servizio (stilizzata)

    const netMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
    const net = new THREE.Mesh(new THREE.PlaneGeometry(COURT.halfW * 2 + 1.2, COURT.net), netMat)
    net.position.set(0, COURT.net / 2, 0)
    net.castShadow = true
    this.scene.add(net)
    const band = new THREE.Mesh(new THREE.BoxGeometry(COURT.halfW * 2 + 1.2, 0.07, 0.05), mat(0xffffff))
    band.position.set(0, COURT.net, 0)
    this.scene.add(band)
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 8), mat(0x222222))
      post.position.set(s * (COURT.halfW + 0.6), 0.55, 0)
      post.castShadow = true
      this.scene.add(post)
    }
  }

  // ── Personaggi ───────────────────────────────────────────
  addPlayer(p: GPlayer) {
    const root = new THREE.Group()
    const body = new THREE.Group()
    root.add(body)

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 0.92, 32),
      new THREE.MeshBasicMaterial({ color: TEAM_COLOR[p.team], transparent: true, opacity: 0.9 }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.03
    root.add(ring)

    const label = makeLabel(p.name, TEAM_COLOR[p.team])
    label.position.y = 2.7 * p.char.scale
    root.add(label)

    const fb = makeFallback(p.char)
    body.add(fb.group)
    this.scene.add(root)

    const v: PlayerView = { root, body, arm: fb.arm, fallback: fb.group, mixer: null, actions: {}, current: null, label }
    this.views.set(p.id, v)

    loadModel(p.char.model).then((gltf) => {
      if (!gltf || !this.views.has(p.id)) return
      const model = cloneSkinned(gltf.scene)
      model.scale.setScalar(p.char.scale)
      model.rotation.y = p.char.yaw
      model.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true
          o.receiveShadow = true
        }
      })
      if (v.fallback) body.remove(v.fallback)
      v.fallback = null
      v.arm = null
      body.add(model)
      v.mixer = new THREE.AnimationMixer(model)
      for (const key of ['idle', 'run', 'swing'] as const) {
        const clip = gltf.animations.find((c) => CLIP_MATCH[key].test(c.name))
        if (clip) {
          const a = v.mixer.clipAction(clip)
          if (key === 'swing') {
            a.setLoop(THREE.LoopOnce, 1)
            a.clampWhenFinished = true
          }
          v.actions[key] = a
        }
      }
    })
  }

  clearPlayers() {
    for (const v of this.views.values()) this.scene.remove(v.root)
    this.views.clear()
  }

  render(game: Game | null, dt: number) {
    this.clock += dt
    if (game) {
      for (const p of game.players) {
        const v = this.views.get(p.id)
        if (v) this.updatePlayer(v, p)
        if (v?.mixer) v.mixer.update(dt)
      }
      const b = game.ball
      this.ball.position.set(b.x, b.y, b.z)
      this.ballShadow.position.set(b.x, 0.02, b.z)
      const s = Math.max(0.4, 1.3 - b.y * 0.18)
      this.ballShadow.scale.set(s, s, s)
    } else {
      this.ball.position.set(0, 1.2 + Math.sin(this.clock * 2) * 0.3, 0)
      this.ballShadow.position.set(0, 0.02, 0)
    }
    this.renderer.render(this.scene, this.camera)
  }

  private updatePlayer(v: PlayerView, p: GPlayer) {
    v.root.position.set(p.x, 0, p.z)
    v.body.rotation.y = p.team === 'A' ? Math.PI : 0 // guardano sempre la rete
    const moving = p.speed > 0.6
    const want: 'idle' | 'run' | 'swing' = p.swingT > 0 && v.actions.swing ? 'swing' : moving ? 'run' : 'idle'

    if (v.mixer) {
      if (want !== v.current) {
        const next = v.actions[want] ?? v.actions.idle
        const prev = v.current ? v.actions[v.current] : undefined
        if (next && next !== prev) {
          next.reset().fadeIn(0.12).play()
          prev?.fadeOut(0.12)
        }
        v.current = want
      }
    } else if (v.fallback) {
      v.body.position.y = moving ? Math.abs(Math.sin(this.clock * 14)) * 0.08 : 0
      if (v.arm) {
        const k = p.swingT > 0 ? 1 - p.swingT / 0.35 : 0
        v.arm.rotation.x = p.swingT > 0 ? -Math.PI / 2 + Math.sin(k * Math.PI) * 2.4 : -0.5
      }
    }
  }
}

// ── Omino provvisorio (usato finché non metti il tuo .glb) ───
function makeFallback(c: CharacterDef) {
  const group = new THREE.Group()
  const col = new THREE.MeshStandardMaterial({ color: c.color, roughness: 0.6 })
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff })
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1a1a })

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.75, 6, 14), col)
  torso.position.y = 0.95
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 16), new THREE.MeshStandardMaterial({ color: 0xf2c9a0 }))
  head.position.y = 1.75
  group.add(torso, head)

  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), dark)
    eye.position.set(s * 0.12, 1.78, 0.28)
    group.add(eye)
  }
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.35, 0.12, 20), col)
  cap.position.y = 1.98
  group.add(cap)

  const arm = new THREE.Group()
  arm.position.set(0.5, 1.3, 0)
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8), dark)
  handle.rotation.x = Math.PI / 2
  handle.position.z = 0.3
  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 8, 20), white)
  frame.position.z = 0.7
  frame.scale.set(0.85, 1.1, 1)
  arm.add(handle, frame)
  arm.rotation.x = -0.5
  group.add(arm)

  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true
  })
  group.scale.setScalar(c.scale)
  return { group, arm }
}

function makeLabel(text: string, color: number) {
  const cv = document.createElement('canvas')
  cv.width = 320
  cv.height = 80
  const g = cv.getContext('2d')!
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  const draw = () => {
    g.clearRect(0, 0, cv.width, cv.height)
    g.fillStyle = '#' + color.toString(16).padStart(6, '0')
    g.beginPath()
    g.roundRect(4, 8, 312, 64, 32)
    g.fill()
    g.fillStyle = '#fff'
    g.font = '700 30px "Unbounded", "Arial Black", sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text.slice(0, 12), 160, 42)
    tex.needsUpdate = true
  }
  draw()
  document.fonts?.ready.then(draw) // il font web arriva dopo: ridisegna quando è pronto
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }))
  s.scale.set(2.6, 0.65, 1)
  s.renderOrder = 10
  return s
}
