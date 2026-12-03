import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { CHARACTERS } from '../characters'
import type { StadiumId } from '../net'
import { BALL_R, type Game, type GPlayer } from './game'
import {
  CLIP_MATCH,
  loadAnimationClips,
  loadCharacterAsset,
  makeFallback,
  preloadCharacters,
  type AnimationKey,
} from './render/assets'
import { StadiumManager } from './render/stadiums'
import { makeLabel, makeSoccerBallTexture } from './render/textures'
import { EffectsManager } from './render/vfx'

export { preloadCharacters }

const CHAR_LIGHT = { hemi: 1.8, sun: 1.2 }
const TEAM_COLOR = { A: 0x6ee2ff, B: 0xff6b57 }

interface LobbySlotInfo {
  team: 'A' | 'B'
  indexInTeam: number
  teamCount: number
  phase: number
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
  animHold: number
  runScale: number
}

export class View {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private stadium: StadiumManager
  private vfx: EffectsManager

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
  private star: THREE.Group

  private zoom = 0
  private zoomActive = false

  private lobbyBallY = 3.2
  private lobbyBallVy = 0
  private lobbyBallColor = 0xffffff
  private lobbyCheerT = 0
  private lobbySwingT = new Map<string, number>()
  private lobbySlots = new Map<string, LobbySlotInfo>()

  private views = new Map<string, PlayerView>()
  private clock = 0

  constructor(private host: HTMLElement, initialStadium: StadiumId = 'arena') {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    host.appendChild(this.renderer.domElement)

    const hemi = new THREE.HemisphereLight(0xffffff, 0xb9c98a, CHAR_LIGHT.hemi)
    const sun = new THREE.DirectionalLight(0xfff4e0, CHAR_LIGHT.sun)
    sun.position.set(-6, 12, 10)
    this.scene.add(hemi, sun)

    this.stadium = new StadiumManager(this.scene, initialStadium)
    this.vfx = new EffectsManager(this.scene)

    // Pallone da calcio cartoon
    this.ball = new THREE.Group()
    const soccerTex = makeSoccerBallTexture()
    this.ballCore = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R, 28, 22),
      new THREE.MeshBasicMaterial({ map: soccerTex, color: 0xffffff }),
    )
    const ballOutline = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R * 1.15, 28, 22),
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide }),
    )
    this.ball.add(this.ballCore, ballOutline)
    this.scene.add(this.ball)

    this.ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(BALL_R * 1.1, 20),
      new THREE.MeshBasicMaterial({ color: 0x111111 }),
    )
    this.ballShadow.rotation.x = -Math.PI / 2
    this.scene.add(this.ballShadow)

    // Stella bonus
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
    const starInk = new THREE.Mesh(
      new THREE.ShapeGeometry(starShape(0.92, 0.42)),
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide }),
    )
    const starFill = new THREE.Mesh(
      new THREE.ShapeGeometry(starShape(0.72, 0.32)),
      new THREE.MeshBasicMaterial({ color: 0xffe047, side: THREE.DoubleSide }),
    )
    starFill.position.z = 0.01
    this.star.add(starInk, starFill)
    this.star.rotation.x = -Math.PI / 2
    this.star.visible = false
    this.scene.add(this.star)

    addEventListener('resize', () => this.resize())
    this.resize()
  }

  setStadium(id: StadiumId) {
    this.stadium.setStadium(id)
  }

  triggerShake(intensity = 0.25, duration = 0.16) {
    this.vfx.triggerShake(intensity, duration)
  }

  spawnParticles(x: number, y: number, z: number, color: number, count = 12, speed = 4.5) {
    this.vfx.spawnParticles(x, y, z, color, count, speed)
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
              color: mat.map ? new THREE.Color(0xffffff) : mat.color ? mat.color.clone() : new THREE.Color(0xffffff),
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
    this.vfx.clearTrail()
  }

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
        ;(v.ring.material as THREE.MeshBasicMaterial).color.setHex(TEAM_COLOR[team])
      })
    }
  }

  triggerLobbyJuggle(playerId: string, team: 'A' | 'B') {
    this.lobbySwingT.set(playerId, 0.42)
    this.lobbyBallVy = Math.min(11.5, Math.max(7.2, this.lobbyBallVy + 5.6))
    this.lobbyBallColor = TEAM_COLOR[team]
    this.lobbyCheerT = 1.2
    this.vfx.spawnParticles(0, Math.max(this.lobbyBallY, 3.8), 0, TEAM_COLOR[team], 16, 5.2)

    const v = this.views.get(playerId)
    if (v) {
      this.vfx.spawnParticles(v.root.position.x, v.root.position.y + 0.9, v.root.position.z, TEAM_COLOR[team], 12, 3.4)
    }
  }

  render(game: Game | null, dt: number, realDt = dt) {
    this.clock += dt
    const shake = this.vfx.step(dt)

    this.lobbyCheerT = Math.max(0, this.lobbyCheerT - dt)
    const cheering = game?.phase === 'point' || game?.phase === 'ended' || this.lobbyCheerT > 0
    this.stadium.updateCrowd(this.clock, cheering)
    this.stadium.drawScoreboard(game)

    if (game) {
      const animDt = game.hitStop > 0 ? 0 : dt
      for (const p of game.players) {
        const v = this.views.get(p.id)
        if (v) this.updatePlayer(v, p, animDt)
        if (v?.mixer) v.mixer.update(animDt)
      }
      const b = game.ball
      this.ball.position.set(b.x, b.y, b.z)

      this.ballCore.rotation.x += b.vz * animDt * 3.8
      this.ballCore.rotation.z -= b.vx * animDt * 3.8
      this.ballCore.rotation.y += (Math.abs(b.vx) + Math.abs(b.vz)) * animDt * 0.6

      this.ballShadow.visible = true
      this.ballShadow.position.set(b.x, 0.02, b.z)
      const s = Math.max(0.45, 1.25 - b.y * 0.16)
      this.ballShadow.scale.set(s, s, s)

      const ballSpeed = Math.hypot(b.vx, b.vy, b.vz)
      const showTrail = (game.phase === 'rally' || game.phase === 'point') && ballSpeed > 1.2
      this.vfx.updateTrail(this.ball.position, showTrail, game.lastKind, game.lastPerfect, game.shotFeedback === 'Calcio d’inizio!')
      this.vfx.updateTargetRing(game)

      const fire = game.lastKind === 'super' && game.phase === 'rally'
      ;(this.ballCore.material as THREE.MeshBasicMaterial).color.setHex(
        fire ? (Math.sin(this.clock * 40) > 0 ? 0xff7a1a : 0xffe047) : 0xffffff,
      )
      this.ball.scale.setScalar(fire ? 1.25 : 1)

      const pu = game.powerup
      this.star.visible = !!pu && (pu.ttl > 2 || Math.sin(this.clock * 18) > 0)
      if (pu) {
        this.star.position.set(pu.x, 0.05 + Math.sin(this.clock * 3) * 0.04, pu.z)
        this.star.rotation.z = this.clock * 1.6
      }

      const targetZoom = game.timeScale < 1 ? 1 : 0
      this.zoom += (targetZoom - this.zoom) * Math.min(1, realDt * 5)

      if (game.splitScreen) {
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

        this.renderer.setViewport(0, 0, halfW, h)
        this.renderer.setScissor(0, 0, halfW, h)
        this.renderer.render(this.scene, this.camera)

        this.renderer.setViewport(halfW, 0, w - halfW, h)
        this.renderer.setScissor(halfW, 0, w - halfW, h)
        this.renderer.render(this.scene, this.cameraB)

        this.renderer.setScissorTest(false)
        this.renderer.setViewport(0, 0, w, h)
        return
      }

      const fullAspect = this.viewW / this.viewH
      if (Math.abs(this.camera.aspect - fullAspect) > 0.001) {
        this.camera.aspect = fullAspect
        this.camera.updateProjectionMatrix()
      }

      this.camera.position.copy(this.baseCamPos).add(shake)
      if (this.zoom > 0.002) {
        const look = new THREE.Vector3(0, 0.7, -0.4).lerp(
          new THREE.Vector3(b.x, Math.max(b.y, 0.5), b.z),
          0.55 * this.zoom,
        )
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
      const fullAspect = this.viewW / this.viewH
      if (Math.abs(this.camera.aspect - fullAspect) > 0.001) {
        this.camera.aspect = fullAspect
        this.camera.updateProjectionMatrix()
      }

      this.camera.position.copy(this.baseCamPos).add(shake)
      this.camera.updateMatrixWorld()
      const dist = 10.5
      const halfVisH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * dist
      const halfVisW = halfVisH * this.camera.aspect
      const sideX = Math.max(3.6, halfVisW * 0.7)

      for (const [id, v] of this.views.entries()) {
        const slot = this.lobbySlots.get(id)
        if (!slot) continue

        const st = Math.max(0, (this.lobbySwingT.get(id) ?? 0) - dt)
        this.lobbySwingT.set(id, st)

        const isBlue = slot.team === 'A'
        const xSign = isBlue ? -1 : 1
        const yBase = slot.teamCount === 1 ? -0.75 : slot.indexInTeam === 0 ? 0.55 : -2.05

        const hover = Math.sin(this.clock * 2.6 + slot.phase) * 0.14
        const kickLift = st > 0 ? Math.sin((1 - st / 0.42) * Math.PI) * 0.25 : 0

        const worldPos = new THREE.Vector3(xSign * sideX, yBase + hover + kickLift, -dist)
        this.camera.localToWorld(worldPos)
        v.root.position.copy(worldPos)
        v.root.scale.setScalar(0.95)

        v.floatShadow.visible = true
        v.floatShadow.position.y = -0.24 - hover * 0.65 - kickLift * 0.7
        const shadowScale = Math.max(0.65, 1.05 - (hover + kickLift) * 0.9)
        v.floatShadow.scale.setScalar(shadowScale)
        v.ring.position.y = -0.22 - hover * 0.65 - kickLift * 0.7
        v.ringOuter.position.y = -0.225 - hover * 0.65 - kickLift * 0.7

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
      this.vfx.updateTrail(this.ball.position, this.lobbyBallVy !== 0, 'normal', false, false)
      this.vfx.hideTargetRing()
      this.star.visible = false
      ;(this.ballCore.material as THREE.MeshBasicMaterial).color.setHex(this.lobbyBallColor)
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
      ;(v.ring.material as THREE.MeshBasicMaterial).color.setHex(charged ? 0xffe047 : TEAM_COLOR[p.team])
      if (!charged) v.ring.scale.setScalar(1)
    }
    if (charged) v.ring.scale.setScalar(1 + Math.abs(Math.sin(this.clock * 8)) * 0.18)
    v.body.rotation.y = p.team === 'A' ? Math.PI : 0

    v.animHold = Math.max(0, v.animHold - dt)
    const isRunning = v.current === 'run'
    let moving = isRunning ? p.speed > 0.45 : p.speed > 1.1
    if (v.animHold > 0 && (v.current === 'run' || v.current === 'idle')) moving = isRunning
    const want: 'idle' | 'run' | 'swing' = p.swingT > 0 && v.actions.swing ? 'swing' : moving ? 'run' : 'idle'
    if (want !== v.current && (want === 'idle' || want === 'run') && (v.current === 'idle' || v.current === 'run')) {
      v.animHold = 0.3
    }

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