import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { CHARACTERS, type CharacterDef } from '../characters'
import type { ShotKind } from '../net'
import { BALL_R, COURT, type Game, type GPlayer } from './game'

// Illuminazione dei personaggi: alza/abbassa per più o meno contrasto.
const CHAR_LIGHT = { hemi: 1.8, sun: 1.2 }

const TEAM_COLOR = { A: 0x6ee2ff, B: 0xff6b57 }
const gltfCache = new Map<string, Promise<GLTF | null>>()
// Progresso di download per file, usato dalla barra di caricamento dell'host.
const progressHooks = new Map<string, (fraction: number) => void>()
const onFileProgress = (url: string) => (e: ProgressEvent) => {
  if (e.lengthComputable && e.total > 0) progressHooks.get(url)?.(Math.min(0.99, e.loaded / e.total))
}

const fbxCache = new Map<string, Promise<THREE.Group | null>>()
const animationCache = new Map<string, Promise<THREE.AnimationClip[]>>()
const loader = new GLTFLoader()
const fbxLoader = new FBXLoader()

const TRAIL_LEN = 18

type ModelAsset = { scene: THREE.Group | THREE.Object3D; animations: THREE.AnimationClip[] }
type AnimationKey = 'idle' | 'run' | 'swing'

interface Particle {
  mesh: THREE.Mesh
  vx: number
  vy: number
  vz: number
  life: number
  maxLife: number
}

interface CrowdMember {
  x: number
  y: number
  z: number
  phase: number
}

interface LobbySlotInfo {
  team: 'A' | 'B'
  indexInTeam: number
  teamCount: number
  phase: number
}

/** Carica i GLB già usati dagli altri personaggi. */
function loadGltf(url: string): Promise<GLTF | null> {
  let p = gltfCache.get(url)
  if (!p) {
    p = (async () => {
      try {
        const head = await fetch(url, { method: 'HEAD' })
        const type = head.headers.get('content-type') ?? ''
        if (!head.ok || type.includes('text/html')) return null
        return await loader.loadAsync(url, onFileProgress(url))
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
    p = fbxLoader.loadAsync(url, onFileProgress(url)).catch((error) => {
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

/**
 * Scarica in anticipo modelli e animazioni di tutti i personaggi (finiscono nella cache,
 * quindi addPlayer() poi non aspetta). onProgress riceve un valore da 0 a 1.
 * Un file che non si carica non blocca nulla: viene contato come completato.
 */
export async function preloadCharacters(onProgress: (fraction: number) => void): Promise<void> {
  const urls = new Set<string>()
  for (const c of CHARACTERS) {
    urls.add(c.model)
    Object.values(c.animationUrls ?? {}).forEach((u) => u && urls.add(u))
  }
  const fractions = new Map<string, number>()
  const report = () => {
    let sum = 0
    urls.forEach((u) => (sum += fractions.get(u) ?? 0))
    onProgress(urls.size ? sum / urls.size : 1)
  }
  report()
  await Promise.all(
    [...urls].map(async (url) => {
      progressHooks.set(url, (f) => {
        fractions.set(url, f)
        report()
      })
      try {
        if (/\.fbx(?:$|\?)/i.test(url)) await loadFbx(url)
        else await loadGltf(url)
      } finally {
        progressHooks.delete(url)
        fractions.set(url, 1)
        report()
      }
    }),
  )
}

const CLIP_MATCH: Record<AnimationKey, RegExp> = {
  idle: /idle|stand|wait/i,
  run: /run|walk|move|jog/i,
  swing: /kick|shot|volley|shoot|swing|hit|serve|attack/i,
}

interface PlayerView {
  root: THREE.Group
  body: THREE.Group
  leg: THREE.Group | null
  fallback: THREE.Group | null
  mixer: THREE.AnimationMixer | null
  actions: Partial<Record<AnimationKey, THREE.AnimationAction>>
  current: AnimationKey | null
  label: THREE.Sprite
  ring: THREE.Mesh
  ringOuter: THREE.Mesh
  floatShadow: THREE.Mesh
  charged: boolean
  animHold: number // tempo minimo prima di cambiare idle<->run
  runScale: number
}

export class View {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 200)
  private cameraB = new THREE.PerspectiveCamera(42, 8 / 9, 0.1, 200)
  private baseCamPos = new THREE.Vector3(0, 14.2, 20.5)
  private splitCamPosA = new THREE.Vector3(0, 12.6, 19.2)
  private splitCamPosB = new THREE.Vector3(0, 12.6, -19.2)
  private viewW = innerWidth
  private viewH = innerHeight
  private ball: THREE.Group
  private ballCore: THREE.Mesh
  private ballShadow: THREE.Mesh

  // Stella bonus sul campo
  private star: THREE.Group

  // Zoom cinematografico sul punto decisivo
  private zoom = 0
  private zoomActive = false

  // Cerchio di rimbalzo previsto a terra
  private targetGroup: THREE.Group
  private targetOuterRing: THREE.Mesh
  private targetInnerDisc: THREE.Mesh

  // Scia dinamica della palla
  private trailPoints: THREE.Vector3[] = []
  private trailMesh: THREE.Mesh
  private trailGeo: THREE.BufferGeometry
  private trailMat: THREE.MeshBasicMaterial

  // Stadio: pubblico animato e tabellone 3D
  private crowdBodyMesh: THREE.InstancedMesh | null = null
  private crowdHeadMesh: THREE.InstancedMesh | null = null
  private crowdOutlineMesh: THREE.InstancedMesh | null = null
  private crowdData: CrowdMember[] = []
  private crowdDummy = new THREE.Object3D()

  private scoreboardCanvas: HTMLCanvasElement | null = null
  private scoreboardTex: THREE.CanvasTexture | null = null
  private lastBoardKey = ''

  // Screen shake e particelle
  private shakeTime = 0
  private shakeIntensity = 0
  private particles: Particle[] = []
  private particleGeo = new THREE.SphereGeometry(0.075, 8, 8)

  // Stato animazione lobby (personaggi sospesi ai lati + palleggi)
  private lobbyBallY = 3.2
  private lobbyBallVy = 0
  private lobbyBallColor = 0xffffff
  private lobbyCheerT = 0
  private lobbySwingT = new Map<string, number>()
  private lobbySlots = new Map<string, LobbySlotInfo>()

  private views = new Map<string, PlayerView>()
  private clock = 0

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    host.appendChild(this.renderer.domElement)

    // Luci per i personaggi (lo stadio usa MeshBasicMaterial e non ne è influenzato).
    // Valori tarabili: in three r155+ servono intensità ~π per eguagliare il colore pieno.
    const hemi = new THREE.HemisphereLight(0xffffff, 0xb9c98a, CHAR_LIGHT.hemi)
    const sun = new THREE.DirectionalLight(0xfff4e0, CHAR_LIGHT.sun)
    sun.position.set(-6, 12, 10)
    this.scene.add(hemi, sun)

    // Sfondo carta grezza coordinato al CSS (#EFECE6)
    this.scene.background = new THREE.Color(0xefece6)
    this.scene.fog = new THREE.Fog(0xefece6, 55, 110)

    this.buildCourt()

    // Pallone da calcio cartoon a pentagoni bianco/nero con contorno nero netto
    this.ball = new THREE.Group()
    const soccerTex = makeSoccerBallTexture()
    const ballCore = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R, 28, 22),
      new THREE.MeshBasicMaterial({ map: soccerTex, color: 0xffffff }),
    )
    const ballOutline = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R * 1.15, 28, 22),
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide }),
    )
    this.ballCore = ballCore
    this.ball.add(ballCore, ballOutline)
    this.scene.add(this.ball)

    // Ombra a terra netta stile fumetto
    this.ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(BALL_R * 1.1, 20),
      new THREE.MeshBasicMaterial({ color: 0x111111 }),
    )
    this.ballShadow.rotation.x = -Math.PI / 2
    this.scene.add(this.ballShadow)

    // Stella bonus: stella piatta gialla con contorno nero, gira e ondeggia sul campo
    this.star = new THREE.Group()
    const starShape = (outer: number, inner: number) => {
      const sh = new THREE.Shape()
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? outer : inner
        const a = (Math.PI / 5) * i - Math.PI / 2
        const x = Math.cos(a) * r
        const y = Math.sin(a) * r
        if (i === 0) sh.moveTo(x, y)
        else sh.lineTo(x, y)
      }
      sh.closePath()
      return sh
    }
    const starInk = new THREE.Mesh(new THREE.ShapeGeometry(starShape(0.92, 0.42)), new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide }))
    const starFill = new THREE.Mesh(new THREE.ShapeGeometry(starShape(0.72, 0.32)), new THREE.MeshBasicMaterial({ color: 0xffe047, side: THREE.DoubleSide }))
    starFill.position.z = 0.01
    this.star.add(starInk, starFill)
    this.star.rotation.x = -Math.PI / 2
    this.star.visible = false
    this.scene.add(this.star)

    // Cerchio di rimbalzo a terra (Target Ring)
    this.targetGroup = new THREE.Group()
    this.targetGroup.visible = false
    this.targetGroup.position.y = 0.018

    const targetBorder = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.56, 32),
      new THREE.MeshBasicMaterial({ color: 0x111111 }),
    )
    targetBorder.rotation.x = -Math.PI / 2

    this.targetOuterRing = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.53, 32),
      new THREE.MeshBasicMaterial({ color: 0xff5d73 }),
    )
    this.targetOuterRing.rotation.x = -Math.PI / 2
    this.targetOuterRing.position.y = 0.002

    this.targetInnerDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.32, 24),
      new THREE.MeshBasicMaterial({ color: 0xffe047, transparent: true, opacity: 0.72 }),
    )
    this.targetInnerDisc.rotation.x = -Math.PI / 2
    this.targetInnerDisc.position.y = 0.003

    this.targetGroup.add(targetBorder, this.targetOuterRing, this.targetInnerDisc)
    this.scene.add(this.targetGroup)

    // Scia della palla (Ribbon Mesh)
    this.trailGeo = new THREE.BufferGeometry()
    const positions = new Float32Array(TRAIL_LEN * 2 * 3)
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const indices: number[] = []
    for (let i = 0; i < TRAIL_LEN - 1; i++) {
      const a = i * 2
      const b = a + 1
      const c = a + 2
      const d = a + 3
      indices.push(a, b, c, b, d, c)
    }
    this.trailGeo.setIndex(indices)

    this.trailMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    this.trailMesh = new THREE.Mesh(this.trailGeo, this.trailMat)
    this.trailMesh.frustumCulled = false
    this.scene.add(this.trailMesh)

    addEventListener('resize', () => this.resize())
    this.resize()
  }

  /** Attiva micro-scossa della telecamera */
  triggerShake(intensity = 0.25, duration = 0.16) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity)
    this.shakeTime = Math.max(this.shakeTime, duration)
  }

  /** Emette particelle cartoon (impatto piede/palla o rimbalzo sul campo) */
  spawnParticles(x: number, y: number, z: number, color: number, count = 12, speed = 4.5) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 })
      const mesh = new THREE.Mesh(this.particleGeo, mat)
      mesh.position.set(x, y, z)
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5
      const horiz = speed * (0.45 + Math.random() * 0.75)
      this.scene.add(mesh)
      this.particles.push({
        mesh,
        vx: Math.cos(angle) * horiz,
        vy: 1.8 + Math.random() * speed * 0.75,
        vz: Math.sin(angle) * horiz,
        life: 0,
        maxLife: 0.26 + Math.random() * 0.16,
      })
    }
  }

  private resize() {
    const w = this.host.clientWidth || innerWidth
    const h = this.host.clientHeight || innerHeight
    this.viewW = w
    this.viewH = h
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    const back = Math.max(1, 1.78 / this.camera.aspect)
    this.baseCamPos.set(0, 14.2 * back, 20.5 * back)
    this.camera.position.copy(this.baseCamPos)
    this.camera.lookAt(0, 0.7, -0.4)
    this.camera.updateProjectionMatrix()

    const halfAspect = Math.max(0.4, (w * 0.5) / h)
    const splitBack = Math.max(1, 1.08 / halfAspect)
    this.splitCamPosA.set(0, 12.6 * splitBack, 19.2 * splitBack)
    this.splitCamPosB.set(0, 12.6 * splitBack, -19.2 * splitBack)
    this.cameraB.aspect = halfAspect
    this.cameraB.position.copy(this.splitCamPosB)
    this.cameraB.lookAt(0, 0.7, 0.4)
    this.cameraB.updateProjectionMatrix()
  }

  private buildCourt() {
    const flat = (c: number) => new THREE.MeshBasicMaterial({ color: c })

    const plane = (w: number, l: number, mat: THREE.Material, y: number, x = 0, z = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat)
      m.rotation.x = -Math.PI / 2
      m.position.set(x, y, z)
      this.scene.add(m)
      return m
    }

    const darken = (c: number, factor: number) => new THREE.Color(c).multiplyScalar(factor).getHex()

    const inkBox = (
      w: number,
      h: number,
      d: number,
      color: number,
      x: number,
      y: number,
      z: number,
      border = 0.045,
      shadedFaces = false,
    ) => {
      const g = new THREE.Group()
      const mat = shadedFaces
        ? [
          flat(darken(color, 0.76)), // +X
          flat(darken(color, 0.76)), // -X
          flat(color), // +Y (top tread)
          flat(darken(color, 0.65)), // -Y
          flat(darken(color, 0.7)), // +Z
          flat(darken(color, 0.7)), // -Z
        ]
        : flat(color)
      const fill = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
      const out = new THREE.Mesh(
        new THREE.BoxGeometry(w + border, h + border, d + border),
        new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide }),
      )
      g.add(fill, out)
      g.position.set(x, y, z)
      this.scene.add(g)
      return g
    }

    const totalW = COURT.halfW * 2 + 3.4
    const totalL = COURT.halfL * 2 + 4.6

    // 1. Ombra dura offset sotto l'intera pedana del campo (effetto neo-brutalista)
    plane(totalW, totalL, flat(0x111111), -0.02, 0.35, 0.35)

    // 2. Bordo nero esterno della pedana
    plane(totalW + 0.24, totalL + 0.24, flat(0x111111), -0.01, 0, 0)

    // 3. Area esterna (out) color bianco / crema chiaro
    plane(totalW, totalL, flat(0xf7f5f0), 0, 0, 0)

    // 4. Superficie campo verde lime pop (#B8F246)
    plane(COURT.halfW * 2, COURT.halfL * 2, flat(0xb8f246), 0.005, 0, 0)

    // 5. Righe del campo nere piene (stile disegno a inchiostro)
    const inkLine = (w: number, l: number, x: number, z: number) => plane(w, l, flat(0x111111), 0.012, x, z)
    const t = 0.11
    const serviceZ = COURT.halfL * 0.56

    // Perimetro esterno
    inkLine(t, COURT.halfL * 2 + t, -COURT.halfW, 0)
    inkLine(t, COURT.halfL * 2 + t, COURT.halfW, 0)
    inkLine(COURT.halfW * 2 + t, t, 0, -COURT.halfL)
    inkLine(COURT.halfW * 2 + t, t, 0, COURT.halfL)

    // Linee di battuta e linea centrale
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

    // ── 7. STADIO: MURETTI PERIMETRALI & SPONSOR POP ─────────
    const wallH = 0.85
    const wallT = 0.34
    const halfArenaW = totalW / 2 + 0.45
    const halfArenaL = totalL / 2 + 0.45

    // Muretto di fondo (lato Rosso) e due muretti laterali
    inkBox(halfArenaW * 2 + wallT, wallH, wallT, 0xffffff, 0, wallH / 2, -halfArenaL)
    inkBox(wallT, wallH, halfArenaL * 2, 0xffffff, -halfArenaW, wallH / 2, 0)
    inkBox(wallT, wallH, halfArenaL * 2, 0xffffff, halfArenaW, wallH / 2, 0)

    // Cartelloni sponsor frontali UGOAL
    const banners = [
      { text: 'UGOAL', bg: '#FFE047', x: -3.8 },
      { text: 'CALCIO TENNIS', bg: '#6EE2FF', x: 0 },
      { text: 'GOOOAL!', bg: '#FF6B57', x: 3.8 },
    ]
    for (const b of banners) {
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(3.4, 0.64),
        new THREE.MeshBasicMaterial({ map: makeBannerTexture(b.text, b.bg) }),
      )
      panel.position.set(b.x, 0.44, -halfArenaL + wallT / 2 + 0.02)
      this.scene.add(panel)
    }

    // ── 8. TRIBUNE A GRADONI (3 lati: fondo + sinistro + destro) ──
    const tiers = 3
    const stepH = 0.65
    const stepD = 0.95
    const tierColors = [0xf2c92e, 0x4bc5e8, 0xe85846]
    const leftTiers = [0x6ee2ff, 0x38b6e0, 0x6ee2ff]
    const rightTiers = [0xff6b57, 0xd94432, 0xff6b57]
    this.crowdData = []

    const stepEdge = (w: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.045, d), flat(0x111111))
      m.position.set(x, y, z)
      this.scene.add(m)
    }

    for (let i = 0; i < tiers; i++) {
      const y = wallH + i * stepH + stepH / 2
      const topY = wallH + (i + 1) * stepH
      const offset = i * stepD + stepD / 2

      // Gradinata di fondo
      const backZ = -halfArenaL - offset
      const backW = halfArenaW * 2 + (i + 1) * stepD * 2
      inkBox(backW, stepH, stepD, tierColors[i % tierColors.length], 0, y, backZ, 0.035, true)
      stepEdge(backW, 0.045, 0, topY, backZ + stepD / 2)
      stepEdge(backW, 0.045, 0, topY, backZ - stepD / 2)

      for (let sx = -backW / 2 + 0.85; sx <= backW / 2 - 0.85; sx += 0.95) {
        if (Math.random() > 0.14) {
          this.crowdData.push({
            x: sx + (Math.random() - 0.5) * 0.2,
            y: wallH + (i + 1) * stepH,
            z: backZ,
            phase: Math.random() * Math.PI * 2,
          })
        }
      }

      // Gradinate laterali (Sinistra Blu, Destra Rosso)
      for (const side of [-1, 1]) {
        const sideX = side * (halfArenaW + offset)
        const sideL = halfArenaL * 2
        const sideColor = side === -1 ? leftTiers[i % leftTiers.length] : rightTiers[i % rightTiers.length]
        inkBox(stepD, stepH, sideL, sideColor, sideX, y, 0, 0.035, true)
        stepEdge(0.045, sideL, sideX - side * (stepD / 2), topY, 0)
        stepEdge(0.045, sideL, sideX + side * (stepD / 2), topY, 0)

        for (let sz = -halfArenaL + 0.9; sz <= halfArenaL - 0.9; sz += 1.05) {
          if (Math.random() > 0.16) {
            this.crowdData.push({
              x: sideX,
              y: wallH + (i + 1) * stepH,
              z: sz + (Math.random() - 0.5) * 0.2,
              phase: Math.random() * Math.PI * 2,
            })
          }
        }
      }
    }

    // ── 9. PUBBLICO ANIMATO (InstancedMesh) ──────────────────
    const count = this.crowdData.length
    const bodyGeo = new THREE.CapsuleGeometry(0.18, 0.28, 4, 8)
    const headGeo = new THREE.SphereGeometry(0.16, 10, 10)
    const outGeo = new THREE.CapsuleGeometry(0.215, 0.31, 4, 8)

    this.crowdBodyMesh = new THREE.InstancedMesh(bodyGeo, flat(0xffffff), count)
    this.crowdHeadMesh = new THREE.InstancedMesh(headGeo, flat(0xf7cfa4), count)
    this.crowdOutlineMesh = new THREE.InstancedMesh(
      outGeo,
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide }),
      count,
    )

    const shirtPalette = [0xf2c92e, 0x9ee02b, 0x4bc5e8, 0xe85846, 0xf7f5f0, 0xa86be8]
    const col = new THREE.Color()

    for (let i = 0; i < count; i++) {
      const c = this.crowdData[i]
      col.setHex(shirtPalette[i % shirtPalette.length])
      this.crowdBodyMesh.setColorAt(i, col)

      this.crowdDummy.position.set(c.x, c.y + 0.28, c.z)
      this.crowdDummy.updateMatrix()
      this.crowdBodyMesh.setMatrixAt(i, this.crowdDummy.matrix)
      this.crowdOutlineMesh.setMatrixAt(i, this.crowdDummy.matrix)

      this.crowdDummy.position.set(c.x, c.y + 0.64, c.z)
      this.crowdDummy.updateMatrix()
      this.crowdHeadMesh.setMatrixAt(i, this.crowdDummy.matrix)
    }
    this.scene.add(this.crowdBodyMesh, this.crowdHeadMesh, this.crowdOutlineMesh)

    // ── 10. TABELLONE SEGNAPUNTI 3D GIGANTE SUL FONDO ───────
    const boardZ = -halfArenaL - tiers * stepD - 0.55
    const boardY = 4.65
    inkBox(0.32, 3.6, 0.32, 0x111111, -2.5, 2.2, boardZ)
    inkBox(0.32, 3.6, 0.32, 0x111111, 2.5, 2.2, boardZ)
    inkBox(6.8, 2.45, 0.42, 0x111111, 0, boardY, boardZ, 0.1)

    this.scoreboardCanvas = document.createElement('canvas')
    this.scoreboardCanvas.width = 640
    this.scoreboardCanvas.height = 230
    this.scoreboardTex = new THREE.CanvasTexture(this.scoreboardCanvas)
    this.scoreboardTex.colorSpace = THREE.SRGBColorSpace

    const screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(6.4, 2.15),
      new THREE.MeshBasicMaterial({ map: this.scoreboardTex }),
    )
    screenMesh.position.set(0, boardY, boardZ + 0.23)
    this.scene.add(screenMesh)
    this.drawScoreboard(null)

    // ── 11. SEGGIOLONE ARBITRO, PANCHINE & CESTA PALLONI ────
    const chairX = -COURT.halfW - 1.15
    inkBox(0.1, 1.85, 0.1, 0x111111, chairX - 0.25, 0.92, -0.3)
    inkBox(0.1, 1.85, 0.1, 0x111111, chairX + 0.25, 0.92, -0.3)
    inkBox(0.1, 1.85, 0.1, 0x111111, chairX - 0.25, 0.92, 0.3)
    inkBox(0.1, 1.85, 0.1, 0x111111, chairX + 0.25, 0.92, 0.3)
    inkBox(0.68, 0.12, 0.68, 0xf2c92e, chairX, 1.85, 0)
    inkBox(0.68, 0.55, 0.12, 0xf2c92e, chairX, 2.15, -0.28)

    inkBox(0.65, 0.42, 2.2, 0x4bc5e8, COURT.halfW + 1.1, 0.21, 3.2)
    inkBox(0.65, 0.42, 2.2, 0xe85846, COURT.halfW + 1.1, 0.21, -3.2)
    inkBox(0.45, 0.55, 0.45, 0x9ee02b, chairX, 0.28, 1.15)

    // ── 12. TORRI FARO AGLI ANGOLI CON PANNELLO ACCESO ───────
    const lightCorners = [
      [-halfArenaW - 2.9, -halfArenaL - 2.9],
      [halfArenaW + 2.9, -halfArenaL - 2.9],
      [-halfArenaW - 3.6, halfArenaL - 3.5],
      [halfArenaW + 3.6, halfArenaL - 3.5],
    ]
    for (const [lx, lz] of lightCorners) {
      inkBox(0.28, 7.6, 0.28, 0x262626, lx, 3.8, lz)
      const head = inkBox(1.45, 0.68, 0.36, 0x262626, lx, 7.75, lz)
      head.lookAt(0, 0, 0)

      // Vetro luminoso rivolto verso il campo
      const lamp = new THREE.Mesh(
        new THREE.PlaneGeometry(1.26, 0.48),
        new THREE.MeshBasicMaterial({ color: 0xfff8c9 }),
      )
      lamp.position.set(0, 0, 0.19)
      head.add(lamp)
    }
  }

  private drawScoreboard(game: Game | null) {
    if (!this.scoreboardCanvas || !this.scoreboardTex) return
    const key = game
      ? `${game.games.A}-${game.games.B}|${game.scoreText().join('-')}|${game.server}|${game.message}|${game.matchPoint() ?? ''}`
      : 'LOBBY'
    if (key === this.lastBoardKey) return
    this.lastBoardKey = key

    const cv = this.scoreboardCanvas
    const g = cv.getContext('2d')!
    g.fillStyle = '#141414'
    g.fillRect(0, 0, cv.width, cv.height)

    g.strokeStyle = '#FFE047'
    g.lineWidth = 6
    g.strokeRect(10, 10, cv.width - 20, cv.height - 20)

    if (!game) {
      g.fillStyle = '#B8F246'
      g.font = '800 66px "Barlow Condensed", "Arial Black", sans-serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('UGOAL', cv.width / 2, cv.height / 2 - 14)

      g.fillStyle = '#FFFFFF'
      g.font = '700 22px "Archivo", sans-serif'
      g.fillText('IN ATTESA DEI GIOCATORI IN CAMPO', cv.width / 2, cv.height / 2 + 38)
      this.scoreboardTex.needsUpdate = true
      return
    }

    const [pa, pb] = game.scoreText()

    g.fillStyle = '#9E9A90'
    g.font = '700 18px "Archivo", sans-serif'
    g.textAlign = 'center'
    g.fillText('SET', 435, 34)
    g.fillText('PUNTI', 555, 34)

    const drawRow = (y: number, label: string, color: string, games: number, pts: string, serving: boolean) => {
      g.fillStyle = color
      g.fillRect(26, y - 26, 14, 52)

      g.fillStyle = '#FFFFFF'
      g.font = '800 36px "Barlow Condensed", "Arial Black", sans-serif'
      g.textAlign = 'left'
      g.textBaseline = 'middle'
      g.fillText(`${label}${serving ? '  ●' : ''}`, 54, y + 2)

      g.fillStyle = '#242424'
      g.fillRect(392, y - 25, 86, 50)
      g.fillStyle = '#FFE047'
      g.textAlign = 'center'
      g.fillText(String(games), 435, y + 2)

      g.fillStyle = '#ffffff'
      g.fillRect(500, y - 25, 110, 50)
      g.fillStyle = '#111111'
      g.fillText(pts, 555, y + 2)
    }

    drawRow(82, 'SQUADRA BLU', '#6EE2FF', game.games.A, pa, game.server === 'A')
    drawRow(152, 'SQUADRA ROSSA', '#FF6B57', game.games.B, pb, game.server === 'B')

    if (game.message) {
      g.fillStyle = '#FFE047'
      g.font = '800 26px "Barlow Condensed", "Arial Black", sans-serif'
      g.textAlign = 'center'
      g.fillText(game.message.toUpperCase(), cv.width / 2, 202)
    } else if (game.matchPoint()) {
      g.fillStyle = '#FF6B57'
      g.font = '800 26px "Barlow Condensed", "Arial Black", sans-serif'
      g.textAlign = 'center'
      g.fillText('MATCH POINT', cv.width / 2, 202)
    }

    this.scoreboardTex.needsUpdate = true
  }

  // ── Personaggi ───────────────────────────────────────────
  addPlayer(p: GPlayer) {
    const root = new THREE.Group()
    const body = new THREE.Group()
    root.add(body)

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

    // Ombra sospesa sotto i piedi (usata nell'anteprima 3D della lobby)
    const floatShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 28),
      new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.34 }),
    )
    floatShadow.rotation.x = -Math.PI / 2
    floatShadow.position.y = -0.26
    floatShadow.visible = false
    root.add(floatShadow)

    const label = makeLabel(p.name, TEAM_COLOR[p.team])
    label.position.y = 2.75 * p.char.scale
    root.add(label)

    const fb = makeFallback(p.char)
    body.add(fb.group)
    this.scene.add(root)

    const v: PlayerView = {
      root,
      body,
      leg: fb.leg,
      fallback: fb.group,
      mixer: null,
      actions: {},
      current: null,
      label,
      ring,
      ringOuter,
      floatShadow,
      charged: false,
      animHold: 0,
      runScale: 1,
    }
    this.views.set(p.id, v)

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
          mesh.frustumCulled = false

          const toLit = (m: THREE.Material | null) => {
            if (!m) return m
            const mat = m as THREE.MeshStandardMaterial
            const transparent = mat.transparent && mat.opacity === 0 ? false : mat.transparent
            const opacity = mat.transparent && mat.opacity === 0 ? 1 : mat.opacity

            if (mat.map) {
              mat.map.colorSpace = THREE.SRGBColorSpace
              if (mat.map.image) mat.map.needsUpdate = true
            }

            return new THREE.MeshLambertMaterial({
              color: mat.map ? new THREE.Color(0xffffff) : (mat.color ? mat.color.clone() : new THREE.Color(0xffffff)),
              map: mat.map ?? null,
              vertexColors: Boolean(mesh.geometry?.attributes?.color) && !mat.map,
              transparent,
              opacity,
              alphaTest: mat.alphaTest,
              side: THREE.DoubleSide,
            })
          }

          mesh.material = Array.isArray(mesh.material)
            ? (mesh.material.map(toLit) as THREE.Material[])
            : (toLit(mesh.material) as THREE.Material)
        }
      })

      const strayLights: THREE.Object3D[] = []
      model.traverse((o) => {
        if ((o as THREE.Light).isLight) strayLights.push(o)
      })
      strayLights.forEach((l) => l.parent?.remove(l))
      if (strayLights.length) console.warn(`[UGOAL] Rimosse ${strayLights.length} luci dal modello di ${p.char.name}`)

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
      v.leg = null
      body.add(wrapper)

      v.mixer = new THREE.AnimationMixer(model)

      const clipsByKey: Partial<Record<AnimationKey, THREE.AnimationClip>> = {}
      for (const key of ['idle', 'run', 'swing'] as const) {
        const clip = asset.animations.find((c) => CLIP_MATCH[key].test(c.name))
        if (clip) clipsByKey[key] = clip
      }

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
    this.lobbySwingT.clear()
    this.lobbySlots.clear()
    this.trailPoints = []
  }

  /** Sincronizza i personaggi presenti in lobby sospesi ai lati dello schermo (Blu a sx, Rosso a dx) */
  syncLobbyPlayers(players: { id: string; name: string; character: string; team: 'A' | 'B' }[]) {
    const activeIds = new Set(players.map((p) => p.id))
    for (const [id, v] of this.views.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(v.root)
        this.views.delete(id)
        this.lobbySwingT.delete(id)
        this.lobbySlots.delete(id)
      }
    }

    const byTeam = { A: players.filter((p) => p.team === 'A'), B: players.filter((p) => p.team === 'B') }
    for (const team of ['A', 'B'] as const) {
      const list = byTeam[team]
      list.forEach((p, idx) => {
        if (!this.views.has(p.id)) {
          this.addPlayer({
            id: p.id,
            name: p.name,
            char: CHARACTERS.find((c) => c.id === p.character) ?? CHARACTERS[0],
            team: p.team,
            bot: false,
            cpu: null,
            x: 0,
            z: 0,
            speed: 0,
            inX: 0,
            inY: 0,
            swingT: 0,
            swingSide: 1,
            cooldown: 0,
            charge: 0,
            reactT: 0,
            jx: 0,
            jz: 0,
            tx: 0,
            tz: 0,
            queued: null,
          })
        }
        const prev = this.lobbySlots.get(p.id)
        this.lobbySlots.set(p.id, {
          team,
          indexInTeam: idx,
          teamCount: list.length,
          phase: prev?.phase ?? (team === 'A' ? 0 : Math.PI) + idx * 1.4,
        })
        const v = this.views.get(p.id)!
          ; (v.ring.material as THREE.MeshBasicMaterial).color.setHex(TEAM_COLOR[team])
      })
    }
  }

  /** Trigger visivo quando un giocatore palleggia in lobby */
  triggerLobbyJuggle(playerId: string, team: 'A' | 'B') {
    this.lobbySwingT.set(playerId, 0.42)
    // Salta più in alto per svettare bene sopra la lobby card centrale
    this.lobbyBallVy = Math.min(11.5, Math.max(7.2, this.lobbyBallVy + 5.6))
    this.lobbyBallColor = TEAM_COLOR[team]
    this.lobbyCheerT = 1.2
    this.spawnParticles(0, Math.max(this.lobbyBallY, 3.8), 0, TEAM_COLOR[team], 16, 5.2)

    const v = this.views.get(playerId)
    if (v) {
      this.spawnParticles(v.root.position.x, v.root.position.y + 0.9, v.root.position.z, TEAM_COLOR[team], 12, 3.4)
    }
  }

  private updateTrail(pos: THREE.Vector3, active: boolean, kind: ShotKind, perfect: boolean, isServe: boolean) {
    if (!active) {
      this.trailPoints = []
      this.trailMesh.visible = false
      return
    }

    this.trailPoints.unshift(pos.clone())
    if (this.trailPoints.length > TRAIL_LEN) this.trailPoints.pop()

    if (this.trailPoints.length < 2) {
      this.trailMesh.visible = false
      return
    }

    this.trailMesh.visible = true
    let maxWidth = 0.16
    if (kind === 'super') {
      this.trailMat.color.setHex(0xff7a1a)
      this.trailMat.opacity = 0.95
      maxWidth = 0.34
    } else if (kind === 'smash') {
      this.trailMat.color.setHex(0xff6b57)
      this.trailMat.opacity = 0.9
      maxWidth = 0.26
    } else if (kind === 'lob') {
      this.trailMat.color.setHex(0xb8f246)
      this.trailMat.opacity = 0.8
    } else if (kind === 'drop') {
      this.trailMat.color.setHex(0x6ee2ff)
      this.trailMat.opacity = 0.8
    } else if (perfect) {
      this.trailMat.color.setHex(0xffc94d)
      this.trailMat.opacity = 0.88
      maxWidth = 0.24
    } else if (isServe) {
      this.trailMat.color.setHex(0x4fd5ff)
      this.trailMat.opacity = 0.72
    } else {
      this.trailMat.color.setHex(0xffffff)
      this.trailMat.opacity = 0.62
    }

    const attr = this.trailGeo.getAttribute('position') as THREE.BufferAttribute

    for (let i = 0; i < TRAIL_LEN; i++) {
      const pt = this.trailPoints[Math.min(i, this.trailPoints.length - 1)]
      const t = 1 - i / (TRAIL_LEN - 1)
      const halfW = maxWidth * t * t
      attr.setXYZ(i * 2, pt.x - halfW, pt.y, pt.z)
      attr.setXYZ(i * 2 + 1, pt.x + halfW, pt.y, pt.z)
    }
    attr.needsUpdate = true
  }

  private updateTargetRing(game: Game | null) {
    const pred = game?.predictedBounce() ?? null
    if (!pred) {
      this.targetGroup.visible = false
      return
    }

    this.targetGroup.visible = true
    this.targetGroup.position.set(pred.x, 0.018, pred.z)

    const inBounds = Math.abs(pred.x) <= COURT.halfW && Math.abs(pred.z) <= COURT.halfL
    const ringMat = this.targetOuterRing.material as THREE.MeshBasicMaterial
    const discMat = this.targetInnerDisc.material as THREE.MeshBasicMaterial

    ringMat.color.setHex(inBounds ? 0xff5d73 : 0x111111)
    discMat.color.setHex(inBounds ? 0xffe047 : 0xff5d73)

    const urgency = Math.max(0.25, Math.min(1.35, 1.35 - pred.timeLeft * 1.1))
    this.targetInnerDisc.scale.setScalar(urgency)
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i]
      pt.life += dt
      if (pt.life >= pt.maxLife) {
        this.scene.remove(pt.mesh)
          ; (pt.mesh.material as THREE.Material).dispose()
        this.particles.splice(i, 1)
        continue
      }
      pt.vy -= 14 * dt
      pt.mesh.position.x += pt.vx * dt
      pt.mesh.position.y = Math.max(0.03, pt.mesh.position.y + pt.vy * dt)
      pt.mesh.position.z += pt.vz * dt

      const k = 1 - pt.life / pt.maxLife
      pt.mesh.scale.setScalar(k)
        ; (pt.mesh.material as THREE.MeshBasicMaterial).opacity = k
    }
  }

  private getShakeOffset(): THREE.Vector3 {
    if (this.shakeTime <= 0) return new THREE.Vector3()
    const k = this.shakeTime / 0.16
    const mag = this.shakeIntensity * k
    return new THREE.Vector3(
      (Math.random() - 0.5) * mag * 2,
      (Math.random() - 0.5) * mag * 2,
      (Math.random() - 0.5) * mag,
    )
  }

  private stepShakeTimer(dt: number) {
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt)
      if (this.shakeTime === 0) this.shakeIntensity = 0
    }
  }

  private updateCrowd(game: Game | null, dt = 0.016) {
    if (!this.crowdBodyMesh || !this.crowdHeadMesh || !this.crowdOutlineMesh) return
    this.lobbyCheerT = Math.max(0, this.lobbyCheerT - dt)
    const cheering = game?.phase === 'point' || game?.phase === 'ended' || this.lobbyCheerT > 0
    const freq = cheering ? 14 : 4.5
    const amp = cheering ? 0.22 : 0.05

    for (let i = 0; i < this.crowdData.length; i++) {
      const c = this.crowdData[i]
      const bounce = Math.abs(Math.sin(this.clock * freq + c.phase)) * amp

      this.crowdDummy.position.set(c.x, c.y + 0.28 + bounce, c.z)
      this.crowdDummy.updateMatrix()
      this.crowdBodyMesh.setMatrixAt(i, this.crowdDummy.matrix)
      this.crowdOutlineMesh.setMatrixAt(i, this.crowdDummy.matrix)

      this.crowdDummy.position.set(c.x, c.y + 0.64 + bounce * 1.15, c.z)
      this.crowdDummy.updateMatrix()
      this.crowdHeadMesh.setMatrixAt(i, this.crowdDummy.matrix)
    }

    this.crowdBodyMesh.instanceMatrix.needsUpdate = true
    this.crowdHeadMesh.instanceMatrix.needsUpdate = true
    this.crowdOutlineMesh.instanceMatrix.needsUpdate = true
  }

  /** `dt` è il tempo di gioco (rallentato nello slow-mo), `realDt` quello reale, usato per lo zoom. */
  render(game: Game | null, dt: number, realDt = dt) {
    this.clock += dt
    this.updateParticles(dt)
    this.stepShakeTimer(dt)
    const shake = this.getShakeOffset()
    this.updateCrowd(game, dt)
    this.drawScoreboard(game)

    if (game) {
      const animDt = game.hitStop > 0 ? 0 : dt
      for (const p of game.players) {
        const v = this.views.get(p.id)
        if (v) this.updatePlayer(v, p, animDt)
        if (v?.mixer) v.mixer.update(animDt)
      }
      const b = game.ball
      this.ball.position.set(b.x, b.y, b.z)

      // Rotazione del pallone da calcio in volo e al rimbalzo
      this.ballCore.rotation.x += b.vz * animDt * 3.8
      this.ballCore.rotation.z -= b.vx * animDt * 3.8
      this.ballCore.rotation.y += (Math.abs(b.vx) + Math.abs(b.vz)) * animDt * 0.6

      this.ballShadow.position.set(b.x, 0.02, b.z)
      const s = Math.max(0.45, 1.25 - b.y * 0.16)
      this.ballShadow.scale.set(s, s, s)

      const ballSpeed = Math.hypot(b.vx, b.vy, b.vz)
      const showTrail = (game.phase === 'rally' || game.phase === 'point') && ballSpeed > 1.2
      this.updateTrail(this.ball.position, showTrail, game.lastKind, game.lastPerfect, game.shotFeedback === 'Calcio d’inizio!')
      this.updateTargetRing(game)

      // Pallone infuocato sul super tiro (tinta arancio/giallo sulla texture)
      const fire = game.lastKind === 'super' && game.phase === 'rally'
        ; (this.ballCore.material as THREE.MeshBasicMaterial).color.setHex(fire ? (Math.sin(this.clock * 40) > 0 ? 0xff7a1a : 0xffe047) : 0xffffff)
      this.ball.scale.setScalar(fire ? 1.25 : 1)

      // stella bonus
      const pu = game.powerup
      this.star.visible = !!pu && (pu.ttl > 2 || Math.sin(this.clock * 18) > 0)
      if (pu) {
        this.star.position.set(pu.x, 0.05 + Math.sin(this.clock * 3) * 0.04, pu.z)
        this.star.rotation.z = this.clock * 1.6
      }

      // zoom sul punto decisivo (slow-mo): inquadra la palla
      const targetZoom = game.timeScale < 1 ? 1 : 0
      this.zoom += (targetZoom - this.zoom) * Math.min(1, realDt * 5)

      if (game.splitScreen) {
        // ── MODALITÀ SPLIT-SCREEN STILE WII (Sinistra = Blu, Destra = Rosso) ──
        const halfAspect = Math.max(0.4, (this.viewW * 0.5) / this.viewH)
        if (Math.abs(this.camera.aspect - halfAspect) > 0.001) {
          this.camera.aspect = halfAspect
          this.camera.updateProjectionMatrix()
        }
        if (Math.abs(this.cameraB.aspect - halfAspect) > 0.001) {
          this.cameraB.aspect = halfAspect
          this.cameraB.updateProjectionMatrix()
        }

        this.camera.position.copy(this.splitCamPosA).add(shake)
        this.cameraB.position.copy(this.splitCamPosB).add(shake)

        const lookA = new THREE.Vector3(0, 0.7, -0.4)
        const lookB = new THREE.Vector3(0, 0.7, 0.4)

        if (this.zoom > 0.002) {
          const ballTarget = new THREE.Vector3(b.x, Math.max(b.y, 0.5), b.z)
          lookA.lerp(ballTarget, 0.55 * this.zoom)
          lookB.lerp(ballTarget, 0.55 * this.zoom)
          const fov = 42 - 8 * this.zoom
          if (Math.abs(this.camera.fov - fov) > 0.01) {
            this.camera.fov = fov
            this.camera.updateProjectionMatrix()
            this.cameraB.fov = fov
            this.cameraB.updateProjectionMatrix()
          }
          this.zoomActive = true
        } else if (this.zoomActive) {
          this.zoomActive = false
          this.camera.fov = 42
          this.camera.updateProjectionMatrix()
          this.cameraB.fov = 42
          this.cameraB.updateProjectionMatrix()
        }

        this.camera.lookAt(lookA)
        this.cameraB.lookAt(lookB)

        const w = this.viewW
        const h = this.viewH
        const halfW = Math.floor(w * 0.5)

        this.renderer.setScissorTest(true)

        // Metà sinistra: Squadra Blu (A)
        this.renderer.setViewport(0, 0, halfW, h)
        this.renderer.setScissor(0, 0, halfW, h)
        this.renderer.render(this.scene, this.camera)

        // Metà destra: Squadra Rossa (B)
        this.renderer.setViewport(halfW, 0, w - halfW, h)
        this.renderer.setScissor(halfW, 0, w - halfW, h)
        this.renderer.render(this.scene, this.cameraB)

        this.renderer.setScissorTest(false)
        this.renderer.setViewport(0, 0, w, h)
        return
      }

      // Ripristina l'aspect ratio intero in modalità singola / lobby
      const fullAspect = this.viewW / this.viewH
      if (Math.abs(this.camera.aspect - fullAspect) > 0.001) {
        this.camera.aspect = fullAspect
        this.camera.updateProjectionMatrix()
      }

      // ── MODALITÀ SCHERMO INTERO (1vCPU / 2vCPU) ───────────
      this.camera.position.copy(this.baseCamPos).add(shake)
      if (this.zoom > 0.002) {
        const look = new THREE.Vector3(0, 0.7, -0.4).lerp(new THREE.Vector3(b.x, Math.max(b.y, 0.5), b.z), 0.55 * this.zoom)
        const fov = 42 - 8 * this.zoom
        if (Math.abs(this.camera.fov - fov) > 0.01) {
          this.camera.fov = fov
          this.camera.updateProjectionMatrix()
        }
        this.camera.lookAt(look)
        this.zoomActive = true
      } else if (this.zoomActive) {
        this.zoomActive = false
        this.camera.fov = 42
        this.camera.updateProjectionMatrix()
        this.camera.lookAt(0, 0.7, -0.4)
      }
    } else {
      this.camera.position.copy(this.baseCamPos).add(shake)
      // Personaggi sospesi ai lati della card in stile schermata selezione
      this.camera.updateMatrixWorld()
      const dist = 10.5
      const halfVisH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * dist
      const halfVisW = halfVisH * this.camera.aspect
      const sideX = Math.max(3.6, halfVisW * 0.70)

      for (const [id, v] of this.views.entries()) {
        const slot = this.lobbySlots.get(id)
        if (!slot) continue

        const st = Math.max(0, (this.lobbySwingT.get(id) ?? 0) - dt)
        this.lobbySwingT.set(id, st)

        const isBlue = slot.team === 'A'
        const xSign = isBlue ? -1 : 1
        // Se ci sono 2 giocatori nella stessa squadra, li impila in verticale ai lati
        const yBase =
          slot.teamCount === 1
            ? -0.75
            : slot.indexInTeam === 0
              ? 0.55
              : -2.05

        const hover = Math.sin(this.clock * 2.6 + slot.phase) * 0.14
        const kickLift = st > 0 ? Math.sin((1 - st / 0.42) * Math.PI) * 0.25 : 0

        // Posizionamento in spazio camera così restano sempre ai lati della TV su qualsiasi aspect ratio
        const worldPos = new THREE.Vector3(xSign * sideX, yBase + hover + kickLift, -dist)
        this.camera.localToWorld(worldPos)
        v.root.position.copy(worldPos)
        v.root.scale.setScalar(0.95)

        // Rende visibile l'ombra morbida sotto i piedi sospesi e scala in base all'altezza
        v.floatShadow.visible = true
        v.floatShadow.position.y = -0.24 - hover * 0.65 - kickLift * 0.7
        const shadowScale = Math.max(0.65, 1.05 - (hover + kickLift) * 0.9)
        v.floatShadow.scale.setScalar(shadowScale)
        v.ring.position.y = -0.22 - hover * 0.65 - kickLift * 0.7
        v.ringOuter.position.y = -0.225 - hover * 0.65 - kickLift * 0.7

        // Orienta il personaggio verso lo spettatore, leggermente girato verso il centro dello schermo
        v.body.rotation.y = (isBlue ? 0.34 : -0.34) + Math.sin(this.clock * 1.4 + slot.phase) * 0.08

        const want: AnimationKey = st > 0 && v.actions.swing ? 'swing' : 'idle'
        if (v.mixer) {
          if (want !== v.current) {
            const next = v.actions[want] ?? v.actions.idle
            const prev = v.current ? v.actions[v.current] : undefined
            if (next && next !== prev) {
              next.reset().fadeIn(0.18).play()
              prev?.fadeOut(0.18)
            }
            v.current = want
          }
          v.mixer.update(dt)
        } else if (v.fallback) {
          v.body.position.y = Math.abs(Math.sin(this.clock * 4)) * 0.03
          if (v.leg) {
            const k = st > 0 ? 1 - st / 0.42 : 0
            v.leg.rotation.x = st > 0 ? Math.sin(k * Math.PI) * -1.4 : 0
          }
        }
      }

      // Posiziona la palla in alto al centro (nello spazio libero sopra la card della lobby)
      if (this.lobbyBallVy !== 0 || this.lobbyBallY > 0.05) {
        this.lobbyBallVy -= 11 * dt
        this.lobbyBallY += this.lobbyBallVy * dt
        if (this.lobbyBallY <= 0) {
          this.lobbyBallY = 0
          this.lobbyBallVy = Math.abs(this.lobbyBallVy) * 0.65
          if (this.lobbyBallVy < 1.2) {
            this.lobbyBallVy = 0
            this.lobbyBallColor = 0xffffff
          }
        }
        this.ballCore.rotation.x += dt * 5
        this.ballCore.rotation.z -= dt * 3.5
      } else {
        this.ballCore.rotation.y += dt * 1.4
      }

      const idleBob = this.lobbyBallVy === 0 ? Math.sin(this.clock * 2.4) * 0.14 : 0
      const ballWorldPos = new THREE.Vector3(0, 2.35 + this.lobbyBallY * 0.38 + idleBob, -dist)
      this.camera.localToWorld(ballWorldPos)
      this.ball.position.copy(ballWorldPos)
      this.ball.scale.setScalar(1.35)

      this.ballShadow.visible = false
      this.updateTrail(this.ball.position, this.lobbyBallVy !== 0, 'normal', false, false)
      this.targetGroup.visible = false
      this.star.visible = false
        ; (this.ballCore.material as THREE.MeshBasicMaterial).color.setHex(this.lobbyBallColor)
    }

    this.renderer.setScissorTest(false)
    this.renderer.setViewport(0, 0, this.viewW, this.viewH)
    this.renderer.render(this.scene, this.camera)
  }

  private updatePlayer(v: PlayerView, p: GPlayer, dt: number) {
    v.root.scale.setScalar(1)
    v.floatShadow.visible = false
    v.ring.position.y = 0.025
    v.ringOuter.position.y = 0.02
    v.root.position.set(p.x, 0, p.z)
    const charged = p.charge >= 1
    if (charged !== v.charged) {
      v.charged = charged
        ; (v.ring.material as THREE.MeshBasicMaterial).color.setHex(charged ? 0xffe047 : TEAM_COLOR[p.team])
      if (!charged) v.ring.scale.setScalar(1)
    }
    if (charged) v.ring.scale.setScalar(1 + Math.abs(Math.sin(this.clock * 8)) * 0.18)
    v.body.rotation.y = p.team === 'A' ? Math.PI : 0

    // Isteresi sull'animazione: entra in corsa sopra 1.1 m/s, esce sotto 0.45 m/s,
    // e dopo ogni cambio idle<->run si resta nello stato almeno 0.3 s (niente flicker).
    v.animHold = Math.max(0, v.animHold - dt)
    const isRunning = v.current === 'run'
    let moving = isRunning ? p.speed > 0.45 : p.speed > 1.1
    if (v.animHold > 0 && (v.current === 'run' || v.current === 'idle')) moving = isRunning
    const want: 'idle' | 'run' | 'swing' = p.swingT > 0 && v.actions.swing ? 'swing' : moving ? 'run' : 'idle'
    if (want !== v.current && (want === 'idle' || want === 'run') && (v.current === 'idle' || v.current === 'run')) v.animHold = 0.3

    if (v.mixer) {
      if (want === 'run' && v.actions.run) {
        const target = Math.max(0.65, Math.min(1.25, p.speed / (p.char.speed * 0.75)))
        v.runScale += (target - v.runScale) * (1 - Math.exp(-dt * 6))
        v.actions.run.timeScale = v.runScale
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
      if (v.leg) {
        const k = p.swingT > 0 ? 1 - p.swingT / 0.35 : 0
        const dir = p.team === 'A' ? p.swingSide : -p.swingSide
        v.leg.position.x = 0.18 * dir
        v.leg.rotation.x = p.swingT > 0 ? Math.sin(k * Math.PI) * -1.4 : 0
      }
    }
  }
}

// ── Texture pallone da calcio a pentagoni bianco/nero ──────
function makeSoccerBallTexture() {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 256
  const g = cv.getContext('2d')!

  g.fillStyle = '#FFFFFF'
  g.fillRect(0, 0, cv.width, cv.height)

  g.strokeStyle = '#111111'
  g.lineWidth = 3

  const drawPentagon = (cx: number, cy: number, r: number, fill: boolean) => {
    g.beginPath()
    for (let i = 0; i < 5; i++) {
      const ang = (i * 2 * Math.PI) / 5 - Math.PI / 2
      const x = cx + Math.cos(ang) * r
      const y = cy + Math.sin(ang) * r
      if (i === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.closePath()
    if (fill) {
      g.fillStyle = '#111111'
      g.fill()
    }
    g.stroke()
  }

  const cols = 6
  const rows = 3
  const cellW = cv.width / cols
  const cellH = cv.height / rows

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col <= cols; col++) {
      const offsetX = row % 2 === 1 ? cellW * 0.5 : 0
      const cx = col * cellW + offsetX
      const cy = (row + 0.5) * cellH
      drawPentagon(cx, cy, 22, true)
      drawPentagon(cx, cy, 42, false)
    }
  }

  const tex = new THREE.CanvasTexture(cv)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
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

// ── Texture cartelloni sponsor stadio ──────────────────────
function makeBannerTexture(text: string, bg: string) {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 100
  const g = cv.getContext('2d')!
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  const draw = () => {
    g.fillStyle = bg
    g.fillRect(0, 0, cv.width, cv.height)
    g.strokeStyle = '#111111'
    g.lineWidth = 10
    g.strokeRect(5, 5, cv.width - 10, cv.height - 10)
    g.fillStyle = '#111111'
    g.font = '800 56px "Barlow Condensed", "Arial Black", sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, cv.width / 2, cv.height / 2 + 3)
    tex.needsUpdate = true
  }
  draw()
  document.fonts?.ready.then(draw)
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

// ── Omino provvisorio stile cartoon con contorno nero (senza racchetta) ─────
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

  // Scarpino / gamba per il calcio
  const leg = new THREE.Group()
  leg.position.set(0.18, 0.55, 0)
  const shoe = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.38), dark), 1.12)
  shoe.position.set(0, -0.45, 0.08)
  leg.add(shoe)
  group.add(leg)

  group.scale.setScalar(c.scale)
  return { group, leg }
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
    g.font = '800 36px "Barlow Condensed", "Arial Black", sans-serif'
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