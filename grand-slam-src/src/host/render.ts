import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { CharacterDef } from '../characters'
import { COURT, type Game, type GPlayer } from './game'

const TEAM_COLOR = { A: 0x6ee2ff, B: 0xff6b57 }
const gltfCache = new Map<string, Promise<GLTF | null>>()
const fbxCache = new Map<string, Promise<THREE.Group | null>>()
const animationCache = new Map<string, Promise<THREE.AnimationClip[]>>()
const loader = new GLTFLoader()
const fbxLoader = new FBXLoader()

type ModelAsset = { scene: THREE.Group | THREE.Object3D; animations: THREE.AnimationClip[] }
type AnimationKey = 'idle' | 'run' | 'swing'

/** Carica i GLB già usati dagli altri personaggi. */
function loadGltf(url: string): Promise<GLTF | null> {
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

/** Carica e mette in cache un FBX (modello o animazione Mixamo). */
function loadFbx(url: string): Promise<THREE.Group | null> {
  let p = fbxCache.get(url)
  if (!p) {
    p = fbxLoader.loadAsync(url).catch((error) => {
      console.warn(`[FBX] Impossibile caricare ${url}`, error)
      return null
    })
    fbxCache.set(url, p)
  }
  return p
}

/** Restituisce modello e animazioni incorporate, indipendentemente dal formato. */
async function loadCharacterAsset(url: string): Promise<ModelAsset | null> {
  if (/\.fbx(?:$|\?)/i.test(url)) {
    const fbx = await loadFbx(url)
    return fbx ? { scene: fbx, animations: fbx.animations ?? [] } : null
  }
  const gltf = await loadGltf(url)
  return gltf ? { scene: gltf.scene, animations: gltf.animations ?? [] } : null
}

/** Carica i clip FBX separati scaricati da Mixamo (Without Skin). */
function loadAnimationClips(url: string): Promise<THREE.AnimationClip[]> {
  let p = animationCache.get(url)
  if (!p) {
    p = (async () => {
      try {
        if (/\.fbx(?:$|\?)/i.test(url)) {
          const fbx = await loadFbx(url)
          return fbx?.animations ?? []
        }
        const gltf = await loadGltf(url)
        return gltf?.animations ?? []
      } catch (error) {
        console.warn(`[ANIMATION] Impossibile caricare ${url}`, error)
        return []
      }
    })()
    animationCache.set(url, p)
  }
  return p
}

// Nomi delle animazioni cercati nel tuo modello (non importa maiuscole/minuscole)
const CLIP_MATCH: Record<AnimationKey, RegExp> = {
  idle: /idle|stand|wait/i,
  run: /run|walk|move|jog/i,
  // Nel calcio-tennis il vecchio slot swing viene usato per il calcio.
  swing: /kick|shot|volley|shoot|swing|hit|serve|attack/i,
}

interface PlayerView {
  root: THREE.Group
  body: THREE.Group
  arm: THREE.Group | null
  fallback: THREE.Group | null
  mixer: THREE.AnimationMixer | null
  actions: Partial<Record<AnimationKey, THREE.AnimationAction>>
  current: AnimationKey | null
  label: THREE.Sprite
}

export class View {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 200)
  private ball: THREE.Group
  private ballShadow: THREE.Mesh
  private views = new Map<string, PlayerView>()
  private clock = 0

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    host.appendChild(this.renderer.domElement)

    // Sfondo carta grezza coordinato al CSS (#EFECE6)
    this.scene.background = new THREE.Color(0xefece6)
    this.scene.fog = new THREE.Fog(0xefece6, 42, 85)

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xe5dfd3, 1.35))
    const sun = new THREE.DirectionalLight(0xffffff, 1.6)
    sun.position.set(-8, 20, 11)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 16, bottom: -16, near: 1, far: 50 })
    this.scene.add(sun)

    this.buildCourt()

    // Palla cartoon con contorno nero netto
    this.ball = new THREE.Group()
    const ballCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.21, 24, 18),
      new THREE.MeshBasicMaterial({ color: 0xffe047 }),
    )
    const ballOutline = new THREE.Mesh(
      new THREE.SphereGeometry(0.245, 24, 18),
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide }),
    )
    this.ball.add(ballCore, ballOutline)
    this.scene.add(this.ball)

    // Ombra a terra netta stile fumetto
    this.ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.22, 20),
      new THREE.MeshBasicMaterial({ color: 0x111111 }),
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
    const flat = (c: number) => new THREE.MeshBasicMaterial({ color: c })
    const lit = (c: number) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 })

    const plane = (w: number, l: number, mat: THREE.Material, y: number, x = 0, z = 0, shadow = false) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat)
      m.rotation.x = -Math.PI / 2
      m.position.set(x, y, z)
      m.receiveShadow = shadow
      this.scene.add(m)
      return m
    }

    const totalW = COURT.halfW * 2 + 3.4
    const totalL = COURT.halfL * 2 + 4.6

    // 1. Ombra dura offset sotto l'intera pedana del campo (effetto neo-brutalista)
    plane(totalW, totalL, flat(0x111111), -0.02, 0.35, 0.35)

    // 2. Bordo nero esterno della pedana
    plane(totalW + 0.24, totalL + 0.24, flat(0x111111), -0.01, 0, 0)

    // 3. Area esterna (out) color bianco / crema chiaro
    plane(totalW, totalL, lit(0xffffff), 0, 0, 0, true)

    // 4. Superficie campo verde lime pop (#B8F246)
    plane(COURT.halfW * 2, COURT.halfL * 2, lit(0xb8f246), 0.005, 0, 0, true)

    // 5. Righe del campo nere piene (stile disegno a inchiostro)
    const inkLine = (w: number, l: number, x: number, z: number) => plane(w, l, flat(0x111111), 0.012, x, z)
    const t = 0.11
    const serviceZ = COURT.halfL * 0.56

    // Perimetro esterno
    inkLine(t, COURT.halfL * 2 + t, -COURT.halfW, 0)
    inkLine(t, COURT.halfL * 2 + t, COURT.halfW, 0)
    inkLine(COURT.halfW * 2 + t, t, 0, -COURT.halfL)
    inkLine(COURT.halfW * 2 + t, t, 0, COURT.halfL)

    // Linee di servizio e linea centrale
    inkLine(COURT.halfW * 2, t * 0.85, 0, -serviceZ)
    inkLine(COURT.halfW * 2, t * 0.85, 0, serviceZ)
    inkLine(t * 0.85, serviceZ * 2, 0, 0)

    // Tacche centrali sulle linee di fondo
    inkLine(t * 0.85, 0.35, 0, -COURT.halfL + 0.17)
    inkLine(t * 0.85, 0.35, 0, COURT.halfL - 0.17)

    // 6. Rete stile fumetto con maglia a quadri e nastro superiore bordato di nero
    const netW = COURT.halfW * 2 + 1.1
    const netTex = makeNetTexture()
    const netMat = new THREE.MeshBasicMaterial({
      map: netTex,
      transparent: true,
      side: THREE.DoubleSide,
    })
    const net = new THREE.Mesh(new THREE.PlaneGeometry(netW, COURT.net), netMat)
    net.position.set(0, COURT.net / 2, 0)
    this.scene.add(net)

    // Nastro superiore bianco con bordo nero
    const bandOutline = new THREE.Mesh(new THREE.BoxGeometry(netW + 0.06, 0.12, 0.09), flat(0x111111))
    bandOutline.position.set(0, COURT.net, 0)
    this.scene.add(bandOutline)

    const band = new THREE.Mesh(new THREE.BoxGeometry(netW, 0.075, 0.1), flat(0xffffff))
    band.position.set(0, COURT.net, 0)
    this.scene.add(band)

    // Pali della rete neri spessi con tappo giallo
    for (const s of [-1, 1]) {
      const px = s * (COURT.halfW + 0.55)
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 1.12, 12), flat(0x111111))
      post.position.set(px, 0.56, 0)
      this.scene.add(post)

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.1, 12), flat(0xffe047))
      cap.position.set(px, 1.12, 0)
      this.scene.add(cap)
    }
  }

  // ── Personaggi ───────────────────────────────────────────
  addPlayer(p: GPlayer) {
    const root = new THREE.Group()
    const body = new THREE.Group()
    root.add(body)

    // Cerchio a terra bicolore con bordo nero
    const ringOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.96, 32),
      new THREE.MeshBasicMaterial({ color: 0x111111 }),
    )
    ringOuter.rotation.x = -Math.PI / 2
    ringOuter.position.y = 0.02
    root.add(ringOuter)

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.73, 0.91, 32),
      new THREE.MeshBasicMaterial({ color: TEAM_COLOR[p.team] }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.025
    root.add(ring)

    const label = makeLabel(p.name, TEAM_COLOR[p.team])
    label.position.y = 2.75 * p.char.scale
    root.add(label)

    const fb = makeFallback(p.char)
    body.add(fb.group)
    this.scene.add(root)

    const v: PlayerView = { root, body, arm: fb.arm, fallback: fb.group, mixer: null, actions: {}, current: null, label }
    this.views.set(p.id, v)

    // Il modello può essere GLB (personaggi esistenti) oppure FBX (Ugo/Mixamo).
    // Le animazioni possono essere incorporate nel modello o caricate da FBX separati.
    Promise.all([
      loadCharacterAsset(p.char.model),
      Promise.all(
        Object.entries(p.char.animationUrls ?? {}).map(async ([key, url]) => ({
          key: key as AnimationKey,
          clips: await loadAnimationClips(url),
        })),
      ),
    ]).then(([asset, externalAnimations]) => {
      if (!asset || !this.views.has(p.id)) return
      const model = cloneSkinned(asset.scene)

      model.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const mesh = o as THREE.Mesh
          mesh.castShadow = true
          mesh.receiveShadow = true
          mesh.frustumCulled = false

          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const m of mats) {
            if (!m) continue
            m.side = THREE.DoubleSide
            if (m.transparent && m.opacity === 0) {
              m.transparent = false
              m.opacity = 1
            }
          }
        }
      })

      // Normalizza automaticamente altezza (1.9m * p.char.scale) e appoggia i piedi a terra (y = 0)
      model.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(model)
      const size = box.getSize(new THREE.Vector3())
      const maxDim = Math.max(size.x, size.y, size.z)
      const normScale = maxDim > 0 ? (1.9 / maxDim) * p.char.scale : p.char.scale

      const wrapper = new THREE.Group()
      model.scale.setScalar(normScale)
      model.updateMatrixWorld(true)
      const scaledBox = new THREE.Box3().setFromObject(model)
      const center = scaledBox.getCenter(new THREE.Vector3())
      model.position.set(-center.x, -scaledBox.min.y, -center.z)

      wrapper.add(model)
      wrapper.rotation.y = p.char.yaw

      if (v.fallback) body.remove(v.fallback)
      v.fallback = null
      v.arm = null
      body.add(wrapper)

      v.mixer = new THREE.AnimationMixer(model)

      // Prima cerchiamo clip eventualmente incorporate nel modello.
      const clipsByKey: Partial<Record<AnimationKey, THREE.AnimationClip>> = {}
      for (const key of ['idle', 'run', 'swing'] as const) {
        const clip = asset.animations.find((c) => CLIP_MATCH[key].test(c.name))
        if (clip) clipsByKey[key] = clip
      }

      // I clip esterni Mixamo hanno priorità sui clip incorporati.
      for (const item of externalAnimations) {
        const clip = item.clips[0]
        if (clip) {
          const namedClip = clip.clone()
          namedClip.name = item.key
          clipsByKey[item.key] = namedClip
        }
      }

      for (const key of ['idle', 'run', 'swing'] as const) {
        const clip = clipsByKey[key]
        if (!clip) continue
        const action = v.mixer.clipAction(clip)
        if (key === 'swing') {
          action.setLoop(THREE.LoopOnce, 1)
          action.clampWhenFinished = true
        }
        v.actions[key] = action
      }

      if (!v.actions.idle && v.actions.run) {
        v.actions.idle = v.actions.run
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
      const s = Math.max(0.45, 1.25 - b.y * 0.16)
      this.ballShadow.scale.set(s, s, s)
    } else {
      this.ball.position.set(0, 1.2 + Math.sin(this.clock * 2) * 0.3, 0)
      this.ballShadow.position.set(0, 0.02, 0)
    }
    this.renderer.render(this.scene, this.camera)
  }

  private updatePlayer(v: PlayerView, p: GPlayer) {
    v.root.position.set(p.x, 0, p.z)
    v.body.rotation.y = p.team === 'A' ? Math.PI : 0

    // Isteresi sull'animazione: entra in corsa sopra 1.1 m/s, esce sotto 0.45 m/s
    const isRunning = v.current === 'run'
    const moving = isRunning ? p.speed > 0.45 : p.speed > 1.1
    const want: 'idle' | 'run' | 'swing' = p.swingT > 0 && v.actions.swing ? 'swing' : moving ? 'run' : 'idle'

    if (v.mixer) {
      if (want === 'run' && v.actions.run) {
        v.actions.run.timeScale = Math.max(0.65, Math.min(1.25, p.speed / (p.char.speed * 0.75)))
      }

      if (want !== v.current) {
        const next = v.actions[want] ?? v.actions.idle
        const prev = v.current ? v.actions[v.current] : undefined
        if (next && next !== prev) {
          next.reset().fadeIn(0.22).play()
          prev?.fadeOut(0.22)
        }
        v.current = want
      }
    } else if (v.fallback) {
      v.body.position.y = moving ? Math.abs(Math.sin(this.clock * 14)) * 0.08 : 0
      if (v.arm) {
        const k = p.swingT > 0 ? 1 - p.swingT / 0.35 : 0
        const dir = p.team === 'A' ? p.swingSide : -p.swingSide
        v.arm.position.x = 0.5 * dir
        v.arm.rotation.x = p.swingT > 0 ? -Math.PI / 2 + Math.sin(k * Math.PI) * 2.4 : -0.5
        v.arm.rotation.y = p.swingT > 0 ? dir * Math.cos(k * Math.PI) * 0.9 : 0
      }
    }
  }
}

// ── Texture rete a maglia nera ─────────────────────────────
function makeNetTexture() {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 64
  const g = cv.getContext('2d')!
  g.fillStyle = 'rgba(255, 255, 255, 0.45)'
  g.fillRect(0, 0, cv.width, cv.height)
  g.strokeStyle = '#111111'
  g.lineWidth = 3
  for (let x = 0; x <= cv.width; x += 16) {
    g.beginPath()
    g.moveTo(x, 0)
    g.lineTo(x, cv.height)
    g.stroke()
  }
  for (let y = 0; y <= cv.height; y += 16) {
    g.beginPath()
    g.moveTo(0, y)
    g.lineTo(cv.width, y)
    g.stroke()
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// ── Helper contorno nero cartoon su mesh 3D ───────────────
function withOutline(mesh: THREE.Mesh, thickness = 1.07) {
  const wrap = new THREE.Group()
  const outline = new THREE.Mesh(
    mesh.geometry,
    new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide }),
  )
  outline.scale.setScalar(thickness)
  wrap.add(mesh, outline)
  return wrap
}

// ── Omino provvisorio stile cartoon con contorno nero ─────
function makeFallback(c: CharacterDef) {
  const group = new THREE.Group()
  const col = new THREE.MeshBasicMaterial({ color: c.color })
  const skin = new THREE.MeshBasicMaterial({ color: 0xffe4c4 })
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const dark = new THREE.MeshBasicMaterial({ color: 0x111111 })

  const torso = withOutline(new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.75, 6, 14), col), 1.08)
  torso.position.y = 0.95

  const head = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 16), skin), 1.09)
  head.position.y = 1.75
  group.add(torso, head)

  // Occhietti cartoon bianchi con pupilla nera
  for (const s of [-1, 1]) {
    const sclera = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), white), 1.18)
    sclera.position.set(s * 0.11, 1.78, 0.27)
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), dark)
    pupil.position.set(s * 0.11, 1.78, 0.33)
    group.add(sclera, pupil)
  }

  const cap = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.35, 0.12, 20), col), 1.08)
  cap.position.y = 1.98
  group.add(cap)

  const arm = new THREE.Group()
  arm.position.set(0.5, 1.3, 0)
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 8), dark)
  handle.rotation.x = Math.PI / 2
  handle.position.z = 0.3
  const frame = withOutline(new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 8, 20), white), 1.15)
  frame.position.z = 0.7
  frame.scale.set(0.85, 1.1, 1)
  arm.add(handle, frame)
  arm.rotation.x = -0.5
  group.add(arm)

  group.scale.setScalar(c.scale)
  return { group, arm }
}

// ── Targhetta nome stile card neo-brutalista ──────────────
function makeLabel(text: string, color: number) {
  const cv = document.createElement('canvas')
  cv.width = 340
  cv.height = 88
  const g = cv.getContext('2d')!
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  const draw = () => {
    g.clearRect(0, 0, cv.width, cv.height)

    // Ombra dura offset
    g.fillStyle = '#111111'
    g.beginPath()
    g.roundRect(12, 14, 316, 62, 31)
    g.fill()

    // Sfondo colorato squadra + bordo nero
    g.fillStyle = '#' + color.toString(16).padStart(6, '0')
    g.strokeStyle = '#111111'
    g.lineWidth = 5
    g.beginPath()
    g.roundRect(6, 8, 316, 62, 31)
    g.fill()
    g.stroke()

    g.fillStyle = '#111111'
    g.font = '400 34px "Anton", "Arial Black", sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text.toUpperCase().slice(0, 12), 164, 41)
    tex.needsUpdate = true
  }
  draw()
  document.fonts?.ready.then(draw)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }))
  s.scale.set(2.7, 0.7, 1)
  s.renderOrder = 10
  return s
}