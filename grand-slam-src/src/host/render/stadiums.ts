import * as THREE from 'three'
import type { StadiumId } from '../../net'
import { COURT, type Game } from '../game'
import {
  makeBannerTexture,
  makeBuildingWindowsTexture,
  makeChainLinkTexture,
  makeCheckerboardTexture,
  makeContainerTexture,
  makeHazardStripeTexture,
  makeNetTexture,
  withOutline,
} from './textures'

interface CrowdMember {
  x: number
  y: number
  z: number
  phase: number
}

interface FloatingProp {
  obj: THREE.Object3D
  baseY: number
  phase: number
  rotSpeed: number
}

export class StadiumManager {
  private group = new THREE.Group()
  private currentId: StadiumId

  private crowdBodyMesh: THREE.InstancedMesh | null = null
  private crowdHeadMesh: THREE.InstancedMesh | null = null
  private crowdOutlineMesh: THREE.InstancedMesh | null = null
  private crowdData: CrowdMember[] = []
  private crowdDummy = new THREE.Object3D()

  private floatingProps: FloatingProp[] = []

  private scoreboardCanvas: HTMLCanvasElement | null = null
  private scoreboardTex: THREE.CanvasTexture | null = null
  private lastBoardKey = ''

  constructor(private scene: THREE.Scene, initialStadium: StadiumId = 'arena') {
    this.scene.add(this.group)
    this.currentId = initialStadium
    this.build(initialStadium)
  }

  setStadium(id: StadiumId) {
    if (this.currentId === id) return
    this.currentId = id
    this.clear()
    this.build(id)
  }

  private clear() {
    this.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
      for (const m of mats) {
        const basic = m as THREE.MeshBasicMaterial
        if (basic.map) basic.map.dispose()
        m.dispose()
      }
    })
    this.group.clear()
    this.crowdBodyMesh = null
    this.crowdHeadMesh = null
    this.crowdOutlineMesh = null
    this.crowdData = []
    this.floatingProps = []
    this.scoreboardCanvas = null
    this.scoreboardTex = null
    this.lastBoardKey = ''
  }

  private build(id: StadiumId) {
    if (id === 'rooftop') {
      this.buildRooftop()
    } else if (id === 'arcade') {
      this.buildArcade()
    } else if (id === 'harbor') {
      this.buildHarbor()
    } else {
      this.buildArena()
    }
  }

  private createHelpers() {
    const flat = (c: number) => new THREE.MeshBasicMaterial({ color: c })

    const plane = (w: number, l: number, mat: THREE.Material, y: number, x = 0, z = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat)
      m.rotation.x = -Math.PI / 2
      m.position.set(x, y, z)
      this.group.add(m)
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
            flat(darken(color, 0.76)),
            flat(darken(color, 0.76)),
            flat(color),
            flat(darken(color, 0.65)),
            flat(darken(color, 0.7)),
            flat(darken(color, 0.7)),
          ]
        : flat(color)
      const fill = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
      const out = new THREE.Mesh(
        new THREE.BoxGeometry(w + border, h + border, d + border),
        new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide }),
      )
      g.add(fill, out)
      g.position.set(x, y, z)
      this.group.add(g)
      return g
    }

    const buildCourtLinesAndNet = (lineColor: number, postCapColor: number) => {
      const inkLine = (w: number, l: number, x: number, z: number) => plane(w, l, flat(lineColor), 0.012, x, z)
      const t = 0.11
      const serviceZ = COURT.halfL * 0.56

      inkLine(t, COURT.halfL * 2 + t, -COURT.halfW, 0)
      inkLine(t, COURT.halfL * 2 + t, COURT.halfW, 0)
      inkLine(COURT.halfW * 2 + t, t, 0, -COURT.halfL)
      inkLine(COURT.halfW * 2 + t, t, 0, COURT.halfL)

      inkLine(COURT.halfW * 2, t * 0.85, 0, -serviceZ)
      inkLine(COURT.halfW * 2, t * 0.85, 0, serviceZ)
      inkLine(t * 0.85, serviceZ * 2, 0, 0)

      inkLine(t * 0.85, 0.35, 0, -COURT.halfL + 0.17)
      inkLine(t * 0.85, 0.35, 0, COURT.halfL - 0.17)

      const netW = COURT.halfW * 2 + 1.1
      const netTex = makeNetTexture()
      const netMat = new THREE.MeshBasicMaterial({
        map: netTex,
        transparent: true,
        side: THREE.DoubleSide,
      })
      const net = new THREE.Mesh(new THREE.PlaneGeometry(netW, COURT.net), netMat)
      net.position.set(0, COURT.net / 2, 0)
      this.group.add(net)

      const bandOutline = new THREE.Mesh(new THREE.BoxGeometry(netW + 0.06, 0.12, 0.09), flat(0x111111))
      bandOutline.position.set(0, COURT.net, 0)
      this.group.add(bandOutline)

      const band = new THREE.Mesh(new THREE.BoxGeometry(netW, 0.075, 0.1), flat(0xffffff))
      band.position.set(0, COURT.net, 0)
      this.group.add(band)

      for (const s of [-1, 1]) {
        const px = s * (COURT.halfW + 0.55)
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 1.12, 12), flat(0x111111))
        post.position.set(px, 0.56, 0)
        this.group.add(post)

        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.1, 12), flat(postCapColor))
        cap.position.set(px, 1.12, 0)
        this.group.add(cap)
      }
    }

    const buildScoreboardMesh = (boardY: number, boardZ: number) => {
      this.scoreboardCanvas = document.createElement('canvas')
      this.scoreboardCanvas.width = 640
      this.scoreboardCanvas.height = 230
      this.scoreboardTex = new THREE.CanvasTexture(this.scoreboardCanvas)
      this.scoreboardTex.colorSpace = THREE.SRGBColorSpace

      const screenMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(6.4, 2.15),
        new THREE.MeshBasicMaterial({ map: this.scoreboardTex }),
      )
      screenMesh.position.set(0, boardY, boardZ)
      this.group.add(screenMesh)
      this.drawScoreboard(null)
    }

    return { flat, plane, inkBox, buildCourtLinesAndNet, buildScoreboardMesh }
  }

  // ── STADIO 1: ARENA POP ──────────────────────────────────
  private buildArena() {
    this.scene.background = new THREE.Color(0xefece6)
    this.scene.fog = new THREE.Fog(0xefece6, 55, 110)

    const { flat, plane, inkBox, buildCourtLinesAndNet, buildScoreboardMesh } = this.createHelpers()
    const totalW = COURT.halfW * 2 + 3.4
    const totalL = COURT.halfL * 2 + 4.6

    plane(totalW, totalL, flat(0x111111), -0.02, 0.35, 0.35)
    plane(totalW + 0.24, totalL + 0.24, flat(0x111111), -0.01, 0, 0)
    plane(totalW, totalL, flat(0xf7f5f0), 0, 0, 0)
    plane(COURT.halfW * 2, COURT.halfL * 2, flat(0xb8f246), 0.005, 0, 0)
    buildCourtLinesAndNet(0x111111, 0xffe047)

    const wallH = 0.85
    const wallT = 0.34
    const halfArenaW = totalW / 2 + 0.45
    const halfArenaL = totalL / 2 + 0.45

    inkBox(halfArenaW * 2 + wallT, wallH, wallT, 0xffffff, 0, wallH / 2, -halfArenaL)
    inkBox(wallT, wallH, halfArenaL * 2, 0xffffff, -halfArenaW, wallH / 2, 0)
    inkBox(wallT, wallH, halfArenaL * 2, 0xffffff, halfArenaW, wallH / 2, 0)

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
      this.group.add(panel)
    }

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
      this.group.add(m)
    }

    for (let i = 0; i < tiers; i++) {
      const y = wallH + i * stepH + stepH / 2
      const topY = wallH + (i + 1) * stepH
      const offset = i * stepD + stepD / 2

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

    this.buildCrowdInstances()

    const boardZ = -halfArenaL - tiers * stepD - 0.55
    const boardY = 4.65
    inkBox(0.32, 3.6, 0.32, 0x111111, -2.5, 2.2, boardZ)
    inkBox(0.32, 3.6, 0.32, 0x111111, 2.5, 2.2, boardZ)
    inkBox(6.8, 2.45, 0.42, 0x111111, 0, boardY, boardZ, 0.1)
    buildScoreboardMesh(boardY, boardZ + 0.23)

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

      const lamp = new THREE.Mesh(
        new THREE.PlaneGeometry(1.26, 0.48),
        new THREE.MeshBasicMaterial({ color: 0xfff8c9 }),
      )
      lamp.position.set(0, 0, 0.19)
      head.add(lamp)
    }
  }

  // ── STADIO 2: CAMPETTO URBANO / TETTO (ROOFTOP) ─────────
  private buildRooftop() {
    this.scene.background = new THREE.Color(0xffb570)
    this.scene.fog = new THREE.Fog(0xffb570, 52, 118)

    const { flat, plane, inkBox, buildCourtLinesAndNet, buildScoreboardMesh } = this.createHelpers()
    const totalW = COURT.halfW * 2 + 3.4
    const totalL = COURT.halfL * 2 + 4.6

    const roofW = totalW + 5.6
    const roofL = totalL + 5.6
    inkBox(roofW, 1.4, roofL, 0x8d8882, 0, -0.72, 0, 0.12, true)

    const parapetH = 0.65
    const parapetT = 0.42
    const halfRoofW = roofW / 2
    const halfRoofL = roofL / 2
    inkBox(roofW + 0.3, parapetH, parapetT, 0xb8b2a8, 0, parapetH / 2, -halfRoofL, 0.04, true)
    inkBox(roofW + 0.3, parapetH, parapetT, 0xb8b2a8, 0, parapetH / 2, halfRoofL, 0.04, true)
    inkBox(parapetT, parapetH, roofL, 0xb8b2a8, -halfRoofW, parapetH / 2, 0, 0.04, true)
    inkBox(parapetT, parapetH, roofL, 0xb8b2a8, halfRoofW, parapetH / 2, 0, 0.04, true)

    plane(totalW, totalL, flat(0x111111), -0.005, 0.25, 0.25)
    plane(totalW + 0.22, totalL + 0.22, flat(0x111111), 0.001, 0, 0)
    plane(totalW, totalL, flat(0xff6b57), 0.004, 0, 0)
    plane(COURT.halfW * 2, COURT.halfL * 2, flat(0xffe047), 0.008, 0, 0)

    buildCourtLinesAndNet(0x111111, 0x6ee2ff)

    const fenceH = 2.65
    const halfFenceW = totalW / 2 + 0.55
    const halfFenceL = totalL / 2 + 0.55
    const fenceTex = makeChainLinkTexture()
    const fenceMat = new THREE.MeshBasicMaterial({
      map: fenceTex,
      transparent: true,
      side: THREE.DoubleSide,
    })

    const backFence = new THREE.Mesh(new THREE.PlaneGeometry(halfFenceW * 2, fenceH), fenceMat)
    backFence.position.set(0, fenceH / 2, -halfFenceL)
    this.group.add(backFence)

    for (const side of [-1, 1]) {
      const sideFence = new THREE.Mesh(new THREE.PlaneGeometry(halfFenceL * 2, fenceH), fenceMat)
      sideFence.rotation.y = Math.PI / 2
      sideFence.position.set(side * halfFenceW, fenceH / 2, 0)
      this.group.add(sideFence)
    }

    const addPole = (x: number, z: number) => {
      inkBox(0.11, fenceH + 0.12, 0.11, 0x3b3f46, x, (fenceH + 0.12) / 2, z, 0.025)
    }
    for (let x = -halfFenceW; x <= halfFenceW + 0.01; x += halfFenceW / 2) {
      addPole(x, -halfFenceL)
    }
    for (let z = -halfFenceL; z <= halfFenceL + 0.01; z += halfFenceL / 2) {
      addPole(-halfFenceW, z)
      addPole(halfFenceW, z)
    }
    inkBox(halfFenceW * 2 + 0.12, 0.09, 0.09, 0x3b3f46, 0, fenceH, -halfFenceL, 0.02)
    inkBox(0.09, 0.09, halfFenceL * 2 + 0.12, 0x3b3f46, -halfFenceW, fenceH, 0, 0.02)
    inkBox(0.09, 0.09, halfFenceL * 2 + 0.12, 0x3b3f46, halfFenceW, fenceH, 0, 0.02)

    const streetBanners = [
      { text: 'ROOFTOP CUP', bg: '#6EE2FF', x: -3.6 },
      { text: 'UGOAL STREET', bg: '#B8F246', x: 0 },
      { text: 'NO LIMITS', bg: '#FFE047', x: 3.6 },
    ]
    for (const b of streetBanners) {
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 0.62),
        new THREE.MeshBasicMaterial({ map: makeBannerTexture(b.text, b.bg) }),
      )
      panel.position.set(b.x, 0.55, -halfFenceL + 0.06)
      this.group.add(panel)
    }

    this.crowdData = []
    for (let sx = -halfFenceW + 0.9; sx <= halfFenceW - 0.9; sx += 1.05) {
      if (Math.random() > 0.22) {
        this.crowdData.push({
          x: sx + (Math.random() - 0.5) * 0.25,
          y: 0,
          z: -halfFenceL - 0.55,
          phase: Math.random() * Math.PI * 2,
        })
      }
    }
    for (const side of [-1, 1]) {
      for (let sz = -halfFenceL + 1.2; sz <= halfFenceL - 1.2; sz += 1.25) {
        if (Math.random() > 0.28) {
          this.crowdData.push({
            x: side * (halfFenceW + 0.55),
            y: 0,
            z: sz + (Math.random() - 0.5) * 0.25,
            phase: Math.random() * Math.PI * 2,
          })
        }
      }
    }
    this.buildCrowdInstances()

    const boardZ = -halfFenceL - 1.35
    const boardY = 4.35
    inkBox(0.28, 4.4, 0.28, 0x262626, -2.5, 2.2, boardZ)
    inkBox(0.28, 4.4, 0.28, 0x262626, 2.5, 2.2, boardZ)
    inkBox(6.8, 2.45, 0.42, 0x111111, 0, boardY, boardZ, 0.1)
    buildScoreboardMesh(boardY, boardZ + 0.23)

    inkBox(1.5, 1.05, 1.15, 0xd4cfc7, -halfRoofW + 1.2, 0.52, -halfRoofL + 1.1, 0.04, true)
    inkBox(1.5, 1.05, 1.15, 0xd4cfc7, halfRoofW - 1.2, 0.52, -halfRoofL + 1.1, 0.04, true)

    const tankX = -halfRoofW + 1.35
    const tankZ = 2.4
    inkBox(0.12, 1.4, 0.12, 0x2b2b2b, tankX - 0.4, 0.7, tankZ - 0.4, 0.02)
    inkBox(0.12, 1.4, 0.12, 0x2b2b2b, tankX + 0.4, 0.7, tankZ - 0.4, 0.02)
    inkBox(0.12, 1.4, 0.12, 0x2b2b2b, tankX - 0.4, 0.7, tankZ + 0.4, 0.02)
    inkBox(0.12, 1.4, 0.12, 0x2b2b2b, tankX + 0.4, 0.7, tankZ + 0.4, 0.02)
    const tank = withOutline(
      new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 1.35, 14), flat(0x5d8aa8)),
      1.06,
    )
    tank.position.set(tankX, 2.05, tankZ)
    this.group.add(tank)

    inkBox(0.62, 0.42, 2.1, 0x6ee2ff, COURT.halfW + 1.05, 0.21, 3.1)
    inkBox(0.62, 0.42, 2.1, 0xff6b57, COURT.halfW + 1.05, 0.21, -3.1)
    inkBox(0.75, 0.42, 0.34, 0x222222, -COURT.halfW - 1.05, 0.21, 0)

    const windowTex = makeBuildingWindowsTexture()
    const buildingDefs = [
      { x: -24, z: -26, w: 9, h: 24, d: 9, c: 0x5c5470 },
      { x: -13, z: -30, w: 10, h: 32, d: 10, c: 0x48425e },
      { x: -1, z: -33, w: 11, h: 27, d: 10, c: 0x685d7a },
      { x: 11, z: -29, w: 10, h: 35, d: 10, c: 0x48425e },
      { x: 23, z: -25, w: 9, h: 22, d: 9, c: 0x5c5470 },
      { x: -27, z: -10, w: 9, h: 20, d: 11, c: 0x685d7a },
      { x: -28, z: 5, w: 9, h: 17, d: 11, c: 0x5c5470 },
      { x: 27, z: -10, w: 9, h: 21, d: 11, c: 0x685d7a },
      { x: 28, z: 5, w: 9, h: 16, d: 11, c: 0x5c5470 },
    ]

    for (const b of buildingDefs) {
      const mat = new THREE.MeshBasicMaterial({ color: b.c, map: windowTex })
      inkBox(b.w, b.h, b.d, b.c, b.x, b.h / 2 - 14, b.z, 0.14)
      const facade = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.02, b.h + 0.02, b.d + 0.02), mat)
      facade.position.set(b.x, b.h / 2 - 14, b.z)
      this.group.add(facade)

      if (b.h >= 30) {
        inkBox(0.14, 4.2, 0.14, 0x111111, b.x, b.h - 14 + 2.1, b.z, 0.03)
      }
    }
  }

  // ── STADIO 3: ARENA ARCADE / TOY ROOM (ARCADE) ──────────
  private buildArcade() {
    this.scene.background = new THREE.Color(0x3b2868)
    this.scene.fog = new THREE.Fog(0x3b2868, 52, 115)

    const { flat, plane, inkBox, buildCourtLinesAndNet, buildScoreboardMesh } = this.createHelpers()
    const totalW = COURT.halfW * 2 + 3.4
    const totalL = COURT.halfL * 2 + 4.6

    // 1. Pavimento a scacchiera gigante bianco/nero
    const checkerTex = makeCheckerboardTexture()
    plane(56, 68, new THREE.MeshBasicMaterial({ map: checkerTex }), -0.02, 0, -2)

    // 2. Pedana campo + superfice giallo brillante (#FFE047) con linee nere spesse
    plane(totalW + 0.34, totalL + 0.34, flat(0x111111), -0.005, 0, 0)
    plane(totalW, totalL, flat(0x6ee2ff), 0.001, 0, 0)
    plane(COURT.halfW * 2 + 0.22, COURT.halfL * 2 + 0.22, flat(0x111111), 0.004, 0, 0)
    plane(COURT.halfW * 2, COURT.halfL * 2, flat(0xffe047), 0.008, 0, 0)

    buildCourtLinesAndNet(0x111111, 0xff6b57)

    // 3. Muri perimetrali fatti di mattoncini / blocchi giganti colorati (Toy Blocks)
    const halfArenaW = totalW / 2 + 0.65
    const halfArenaL = totalL / 2 + 0.65
    const blockPalette = [0xff6b57, 0x6ee2ff, 0xb8f246, 0xffe047, 0xc084fc]

    const addToyBlock = (w: number, h: number, d: number, color: number, x: number, y: number, z: number) => {
      inkBox(w, h, d, color, x, y, z, 0.05, true)
      // Borchie cilindriche sul lato superiore stile mattoncino gigante
      const cols = Math.max(1, Math.round(w / 0.7))
      const rows = Math.max(1, Math.round(d / 0.7))
      const stepX = w / cols
      const stepZ = d / rows
      for (let ix = 0; ix < cols; ix++) {
        for (let iz = 0; iz < rows; iz++) {
          const sx = x - w / 2 + stepX * (ix + 0.5)
          const sz = z - d / 2 + stepZ * (iz + 0.5)
          const stud = withOutline(
            new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 12), flat(color)),
            1.14,
          )
          stud.position.set(sx, y + h / 2 + 0.06, sz)
          this.group.add(stud)
        }
      }
    }

    // Fila di mattoncini lungo il fondo (2 livelli sfalsati)
    const backSpan = halfArenaW * 2 + 0.8
    const backCols = 8
    const bw = backSpan / backCols
    for (let i = 0; i < backCols; i++) {
      const bx = -backSpan / 2 + bw * (i + 0.5)
      const c1 = blockPalette[i % blockPalette.length]
      addToyBlock(bw - 0.04, 0.72, 0.76, c1, bx, 0.36, -halfArenaL)
      if (i > 0 && i < backCols - 1) {
        const c2 = blockPalette[(i + 2) % blockPalette.length]
        addToyBlock(bw - 0.04, 0.72, 0.76, c2, bx, 1.08, -halfArenaL)
      }
    }

    // Muretti laterali in blocchi colorati
    const sideSpan = halfArenaL * 2
    const sideRows = 9
    const bd = sideSpan / sideRows
    for (let i = 0; i < sideRows; i++) {
      const bz = -sideSpan / 2 + bd * (i + 0.5)
      const cL = blockPalette[(i + 1) % blockPalette.length]
      const cR = blockPalette[(i + 3) % blockPalette.length]
      addToyBlock(0.76, 0.72, bd - 0.04, cL, -halfArenaW, 0.36, bz)
      addToyBlock(0.76, 0.72, bd - 0.04, cR, halfArenaW, 0.36, bz)
      if (i < 4) {
        addToyBlock(0.76, 0.72, bd - 0.04, blockPalette[(i + 4) % blockPalette.length], -halfArenaW, 1.08, bz)
        addToyBlock(0.76, 0.72, bd - 0.04, blockPalette[(i + 2) % blockPalette.length], halfArenaW, 1.08, bz)
      }
    }

    // 4. Tabellone stile cabinato arcade anni '90 sullo sfondo
    const cabZ = -halfArenaL - 1.85
    // Corpo del cabinato
    inkBox(7.8, 6.4, 2.2, 0x1e1836, 0, 3.2, cabZ - 0.6, 0.1, true)
    // Spalle laterali sagomate pop
    inkBox(0.35, 6.7, 2.5, 0xff6b57, -3.95, 3.35, cabZ - 0.5, 0.06)
    inkBox(0.35, 6.7, 2.5, 0x6ee2ff, 3.95, 3.35, cabZ - 0.5, 0.06)
    // Cornice schermo CRT
    inkBox(7.0, 2.75, 0.45, 0x111111, 0, 4.45, cabZ + 0.45, 0.08)
    buildScoreboardMesh(4.45, cabZ + 0.7)

    // Marquee luminoso superiore del cabinato
    inkBox(7.3, 0.95, 0.55, 0x111111, 0, 6.25, cabZ + 0.52, 0.07)
    const marquee = new THREE.Mesh(
      new THREE.PlaneGeometry(6.95, 0.74),
      new THREE.MeshBasicMaterial({ map: makeBannerTexture('★ UGOAL ARCADE ★', '#FFE047') }),
    )
    marquee.position.set(0, 6.25, cabZ + 0.81)
    this.group.add(marquee)

    // Plancia comandi con joystick e pulsanti giganti
    inkBox(7.4, 0.45, 1.35, 0x2b244d, 0, 2.55, cabZ + 0.9, 0.06, true)
    for (const side of [-1, 1]) {
      const jx = side * 2.1
      const jz = cabZ + 1.05
      // Base + asta + pallina joystick
      inkBox(0.45, 0.1, 0.45, 0x111111, jx, 2.8, jz, 0.02)
      inkBox(0.1, 0.45, 0.1, 0xd4d4d8, jx, 3.02, jz, 0.02)
      const knob = withOutline(
        new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 14), flat(side === -1 ? 0x6ee2ff : 0xff6b57)),
        1.12,
      )
      knob.position.set(jx, 3.3, jz)
      this.group.add(knob)

      // 3 pulsanti arcade colorati
      const btnColors = [0xb8f246, 0xffe047, 0xff6b57]
      btnColors.forEach((bc, bi) => {
        const btn = withOutline(
          new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.14, 14), flat(bc)),
          1.14,
        )
        btn.position.set(jx + side * (0.65 + bi * 0.42), 2.83, jz + (bi % 2) * 0.16)
        this.group.add(btn)
      })
    }

    // 5. Gettoni arcade giganti, stelle 3D e saette 3D sospese attorno all'arena
    const makeCoin = (x: number, y: number, z: number, phase: number) => {
      const coin = new THREE.Group()
      const disc = withOutline(
        new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.16, 24), flat(0xffe047)),
        1.08,
      )
      disc.rotation.x = Math.PI / 2
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.5, 0.04, 8, 24),
        flat(0xd99b00),
      )
      rim.position.z = 0.085
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.56, 0.19), flat(0x111111))
      coin.add(disc, rim, slot)
      coin.position.set(x, y, z)
      this.group.add(coin)
      this.floatingProps.push({ obj: coin, baseY: y, phase, rotSpeed: 1.5 })
    }

    const makeStar3D = (x: number, y: number, z: number, color: number, phase: number) => {
      const sh = new THREE.Shape()
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 0.72 : 0.32
        const a = (Math.PI / 5) * i + Math.PI / 2
        const px = Math.cos(a) * r
        const py = Math.sin(a) * r
        if (i === 0) sh.moveTo(px, py)
        else sh.lineTo(px, py)
      }
      sh.closePath()

      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.18, bevelEnabled: false })
      geo.center()
      const star = withOutline(new THREE.Mesh(geo, flat(color)), 1.1)
      star.position.set(x, y, z)
      this.group.add(star)
      this.floatingProps.push({ obj: star, baseY: y, phase, rotSpeed: -1.25 })
    }

    const makeBolt3D = (x: number, y: number, z: number, color: number, phase: number) => {
      const sh = new THREE.Shape()
      sh.moveTo(0.15, 0.78)
      sh.lineTo(-0.42, 0.04)
      sh.lineTo(-0.04, 0.04)
      sh.lineTo(-0.22, -0.78)
      sh.lineTo(0.45, -0.02)
      sh.lineTo(0.06, -0.02)
      sh.closePath()

      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.18, bevelEnabled: false })
      geo.center()
      const bolt = withOutline(new THREE.Mesh(geo, flat(color)), 1.1)
      bolt.position.set(x, y, z)
      this.group.add(bolt)
      this.floatingProps.push({ obj: bolt, baseY: y, phase, rotSpeed: 1.1 })
    }

    // Posizionamento simmetrico ai lati e sugli angoli posteriori
    makeCoin(-halfArenaW - 1.5, 2.3, -4.5, 0.2)
    makeCoin(halfArenaW + 1.5, 2.3, -4.5, 1.9)
    makeCoin(-halfArenaW - 1.6, 2.1, 3.8, 3.4)
    makeCoin(halfArenaW + 1.6, 2.1, 3.8, 4.7)

    makeStar3D(-halfArenaW - 2.3, 3.8, -8.2, 0xb8f246, 0.8)
    makeStar3D(halfArenaW + 2.3, 3.8, -8.2, 0x6ee2ff, 2.5)
    makeStar3D(-halfArenaW - 1.8, 3.5, 0.2, 0xff6b57, 4.1)
    makeStar3D(halfArenaW + 1.8, 3.5, 0.2, 0xffe047, 5.3)

    makeBolt3D(-5.6, 5.2, -halfArenaL - 1.2, 0x6ee2ff, 1.1)
    makeBolt3D(5.6, 5.2, -halfArenaL - 1.2, 0xb8f246, 2.9)
    makeBolt3D(-halfArenaW - 2.4, 4.4, -1.8, 0xffe047, 3.8)
    makeBolt3D(halfArenaW + 2.4, 4.4, -1.8, 0xff6b57, 0.5)

    // 6. Piccoli spettatori-giocattolo dietro i muretti a mattoncini
    this.crowdData = []
    for (let sx = -halfArenaW + 0.8; sx <= halfArenaW - 0.8; sx += 1.1) {
      if (Math.random() > 0.25) {
        this.crowdData.push({
          x: sx,
          y: 0.72,
          z: -halfArenaL - 0.7,
          phase: Math.random() * Math.PI * 2,
        })
      }
    }
    for (const side of [-1, 1]) {
      for (let sz = -halfArenaL + 1.2; sz <= halfArenaL - 1.2; sz += 1.3) {
        if (Math.random() > 0.3) {
          this.crowdData.push({
            x: side * (halfArenaW + 0.75),
            y: 0.72,
            z: sz,
            phase: Math.random() * Math.PI * 2,
          })
        }
      }
    }
    this.buildCrowdInstances()
  }

  // ── STADIO 4: PORTO / CONTAINER YARD (HARBOR) ───────────
  private buildHarbor() {
    // Cielo mattutino fresco (#D8ECF8)
    this.scene.background = new THREE.Color(0xd8ecf8)
    this.scene.fog = new THREE.Fog(0xd8ecf8, 56, 124)

    const { flat, plane, inkBox, buildCourtLinesAndNet, buildScoreboardMesh } = this.createHelpers()
    const totalW = COURT.halfW * 2 + 3.4
    const totalL = COURT.halfL * 2 + 4.6

    // 1. Piazzale in cemento industriale (#9CA3AF) + strisce di sicurezza cantiere
    plane(76, 86, flat(0x9ca3af), -0.02, 0, -2)

    const hazardTex = makeHazardStripeTexture()
    const hazardMat = new THREE.MeshBasicMaterial({ map: hazardTex })
    plane(totalW + 1.4, 0.42, hazardMat, -0.008, 0, -totalL / 2 - 0.55)
    plane(totalW + 1.4, 0.42, hazardMat, -0.008, 0, totalL / 2 + 0.55)

    // 2. Bordo giallo cantiere (#FFE047) e campo in resina blu elettrico (#3B82F6)
    plane(totalW + 0.28, totalL + 0.28, flat(0x111111), -0.004, 0, 0)
    plane(totalW, totalL, flat(0xffe047), 0.001, 0, 0)
    plane(COURT.halfW * 2 + 0.22, COURT.halfL * 2 + 0.22, flat(0x111111), 0.004, 0, 0)
    plane(COURT.halfW * 2, COURT.halfL * 2, flat(0x3b82f6), 0.008, 0, 0)

    buildCourtLinesAndNet(0x111111, 0xffe047)

    // 3. Rete di protezione da campetto di strada dietro il fondo e sui lati corti
    const fenceH = 2.4
    const halfFenceW = totalW / 2 + 0.45
    const halfFenceL = totalL / 2 + 0.45
    const fenceTex = makeChainLinkTexture()
    const fenceMat = new THREE.MeshBasicMaterial({
      map: fenceTex,
      transparent: true,
      side: THREE.DoubleSide,
    })

    const backFence = new THREE.Mesh(new THREE.PlaneGeometry(halfFenceW * 2, fenceH), fenceMat)
    backFence.position.set(0, fenceH / 2, -halfFenceL)
    this.group.add(backFence)

    // Pali giallo cantiere della rete di protezione
    for (let x = -halfFenceW; x <= halfFenceW + 0.01; x += halfFenceW / 2) {
      inkBox(0.11, fenceH + 0.1, 0.11, 0xffe047, x, (fenceH + 0.1) / 2, -halfFenceL, 0.025)
    }
    inkBox(halfFenceW * 2 + 0.12, 0.09, 0.09, 0xffe047, 0, fenceH, -halfFenceL, 0.02)

    // Striscioni street / portuali agganciati alla rete
    const dockBanners = [
      { text: 'HARBOR CUP', bg: '#FFE047', x: -3.6 },
      { text: 'UGOAL DOCKS', bg: '#6EE2FF', x: 0 },
      { text: 'STREET YARD', bg: '#FF6B57', x: 3.6 },
    ]
    for (const b of dockBanners) {
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 0.62),
        new THREE.MeshBasicMaterial({ map: makeBannerTexture(b.text, b.bg) }),
      )
      panel.position.set(b.x, 0.56, -halfFenceL + 0.06)
      this.group.add(panel)
    }

    // 4. Pile di container colorati (#FF6B57, #FFE047, #6EE2FF) impilati come tribune
    const ribTex = makeContainerTexture()
    const cW = 2.2
    const cH = 2.15
    const cL = 5.4

    const addContainer = (
      color: number,
      x: number,
      level: number,
      z: number,
      rotY = 0,
      length = cL,
    ) => {
      const g = new THREE.Group()
      const mat = new THREE.MeshBasicMaterial({ color, map: ribTex })
      const box = new THREE.Mesh(new THREE.BoxGeometry(cW, cH, length), mat)
      const out = new THREE.Mesh(
        new THREE.BoxGeometry(cW + 0.09, cH + 0.09, length + 0.09),
        new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide }),
      )
      // Rinforzi d'angolo neri tipici dei container ISO
      const topTrim = new THREE.Mesh(new THREE.BoxGeometry(cW + 0.04, 0.12, length + 0.04), flat(0x111111))
      topTrim.position.y = cH / 2 - 0.04
      g.add(box, out, topTrim)
      g.rotation.y = rotY
      g.position.set(x, level * cH + cH / 2, z)
      this.group.add(g)
    }

    const sideX = halfFenceW + 1.55
    const outerSideX = sideX + cW + 0.25

    // Lato sinistro (tribuna di container su 2 file sfalsate)
    addContainer(0xff6b57, -sideX, 0, -4.4, 0, 5.2)
    addContainer(0xffe047, -sideX, 0, 1.4, 0, 5.2)
    addContainer(0x6ee2ff, -sideX, 1, -1.6, 0, 5.4) // container impilato al 2° piano
    addContainer(0x6ee2ff, -outerSideX, 0, -2.5, 0, 5.6)
    addContainer(0xff6b57, -outerSideX, 1, -2.5, 0, 5.6)
    addContainer(0xffe047, -outerSideX, 0, 3.6, 0, 5.0)

    // Lato destro (tribuna di container su 2 file sfalsate)
    addContainer(0x6ee2ff, sideX, 0, -4.4, 0, 5.2)
    addContainer(0xff6b57, sideX, 0, 1.4, 0, 5.2)
    addContainer(0xffe047, sideX, 1, -1.6, 0, 5.4) // container impilato al 2° piano
    addContainer(0xffe047, outerSideX, 0, -2.5, 0, 5.6)
    addContainer(0x6ee2ff, outerSideX, 1, -2.5, 0, 5.6)
    addContainer(0xff6b57, outerSideX, 0, 3.6, 0, 5.0)

    // Fondo campo dietro la rete: container trasversali come muro di sfondo
    const backZ = -halfFenceL - 1.55
    addContainer(0xffe047, -5.6, 0, backZ, Math.PI / 2, 5.4)
    addContainer(0x6ee2ff, 0, 0, backZ, Math.PI / 2, 5.4)
    addContainer(0xff6b57, 5.6, 0, backZ, Math.PI / 2, 5.4)
    addContainer(0xff6b57, -3.2, 1, backZ - 0.15, Math.PI / 2, 5.2)
    addContainer(0xffe047, 3.2, 1, backZ - 0.15, Math.PI / 2, 5.2)

    // 5. Spettatori da campetto di strada (a bordo campo e seduti/in piedi sopra i container!)
    this.crowdData = []
    // Spettatori dietro la rete di fondo
    for (let sx = -halfFenceW + 0.9; sx <= halfFenceW - 0.9; sx += 1.15) {
      if (Math.random() > 0.25) {
        this.crowdData.push({
          x: sx,
          y: 0,
          z: -halfFenceL - 0.35,
          phase: Math.random() * Math.PI * 2,
        })
      }
    }
    // Spettatori sopra i container di primo livello ai lati
    for (const side of [-1, 1]) {
      for (let sz = -6.2; sz <= 3.2; sz += 1.35) {
        // Salta la zona centrale coperta dal container del 2° piano
        if (sz > -4.1 && sz < 0.9) continue
        this.crowdData.push({
          x: side * sideX,
          y: cH,
          z: sz,
          phase: Math.random() * Math.PI * 2,
        })
      }
    }
    this.buildCrowdInstances()

    // 6. Tabellone segnapunti montato su traliccio portuale sopra i container
    const boardZ = backZ - 0.2
    const boardY = cH * 2 + 1.55
    inkBox(0.28, 2.2, 0.28, 0x111111, -2.5, cH * 2 + 0.6, boardZ)
    inkBox(0.28, 2.2, 0.28, 0x111111, 2.5, cH * 2 + 0.6, boardZ)
    inkBox(6.8, 2.45, 0.42, 0x111111, 0, boardY, boardZ, 0.1)
    buildScoreboardMesh(boardY, boardZ + 0.23)

    // 7. Bitte d'ormeggio agli angoli, coni cantiere e bancali di legno
    const bollardCorners = [
      [-halfFenceW - 0.45, -halfFenceL + 0.45],
      [halfFenceW + 0.45, -halfFenceL + 0.45],
      [-halfFenceW - 0.45, halfFenceL - 0.45],
      [halfFenceW + 0.45, halfFenceL - 0.45],
    ]
    for (const [bx, bz] of bollardCorners) {
      // Base piastra
      inkBox(0.56, 0.1, 0.56, 0x262626, bx, 0.05, bz, 0.03)
      // Fusto bitta nero
      const stem = withOutline(
        new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.58, 12), flat(0x1f242d)),
        1.1,
      )
      stem.position.set(bx, 0.36, bz)
      this.group.add(stem)
      // Testa larga della bitta giallo cantiere
      const head = withOutline(
        new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.14, 12), flat(0xffe047)),
        1.1,
      )
      head.position.set(bx, 0.68, bz)
      this.group.add(head)
    }

    // Coni stradali arancioni vicino ai pali della rete
    for (const s of [-1, 1]) {
      const cx = s * (COURT.halfW + 0.95)
      inkBox(0.36, 0.06, 0.36, 0xff6b57, cx, 0.03, 0.55, 0.02)
      const cone = withOutline(
        new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.46, 12), flat(0xff6b57)),
        1.12,
      )
      cone.position.set(cx, 0.28, 0.55)
      this.group.add(cone)
    }

    // Bancali (pallet) di legno impilati come panchine street
    for (const [px, pz] of [
      [COURT.halfW + 1.0, 2.9],
      [COURT.halfW + 1.0, -2.9],
    ]) {
      inkBox(0.85, 0.16, 1.8, 0xd4a359, px, 0.08, pz, 0.03)
      inkBox(0.85, 0.16, 1.8, 0xc69249, px, 0.26, pz, 0.03)
    }

    // 8. Grande gru portuale a portale sagomata sullo sfondo (inquadrata nella camera)
    const craneZ = -13.5
    const craneX = -13.2
    const craneColor = 0xff6b57

    // Gambe a portale
    inkBox(0.55, 8.2, 0.55, craneColor, craneX - 2.6, 4.1, craneZ, 0.07)
    inkBox(0.55, 8.2, 0.55, craneColor, craneX + 2.6, 4.1, craneZ, 0.07)
    inkBox(0.55, 8.2, 0.55, craneColor, craneX - 2.6, 4.1, craneZ - 2.4, 0.07)
    inkBox(0.55, 8.2, 0.55, craneColor, craneX + 2.6, 4.1, craneZ - 2.4, 0.07)

    // Traverse orizzontali
    inkBox(6.2, 0.58, 0.58, craneColor, craneX, 5.4, craneZ, 0.07)
    inkBox(6.2, 0.58, 0.58, craneColor, craneX, 5.4, craneZ - 2.4, 0.07)

    // Braccio principale sbalzato sopra il piazzale
    inkBox(17.5, 0.82, 0.95, craneColor, craneX + 4.4, 8.4, craneZ - 1.2, 0.08)
    // Contrappeso e cabina operatore
    inkBox(1.8, 1.25, 1.4, 0xffe047, craneX - 3.6, 8.2, craneZ - 1.2, 0.06)
    inkBox(1.4, 1.1, 1.2, 0x6ee2ff, craneX + 2.1, 7.45, craneZ - 1.2, 0.05)

    // Tiranti superiori (A-frame)
    inkBox(0.38, 2.3, 0.38, 0x111111, craneX, 9.7, craneZ - 1.2, 0.03)
    const tieLeft = inkBox(5.6, 0.18, 0.18, 0x111111, craneX - 2.4, 9.6, craneZ - 1.2, 0.02)
    tieLeft.rotation.z = 0.38
    const tieRight = inkBox(10.6, 0.18, 0.18, 0x111111, craneX + 5.1, 9.6, craneZ - 1.2, 0.02)
    tieRight.rotation.z = -0.22

    // Cavi + spreader + container sospeso in aria ben visibile
    const hookX = craneX + 10.2
    inkBox(0.09, 2.1, 0.09, 0x111111, hookX - 0.95, 7.1, craneZ - 1.2, 0.02)
    inkBox(0.09, 2.1, 0.09, 0x111111, hookX + 0.95, 7.1, craneZ - 1.2, 0.02)
    inkBox(3.4, 0.24, 1.4, 0xffe047, hookX, 6.0, craneZ - 1.2, 0.04)

    const hangingMat = new THREE.MeshBasicMaterial({ color: 0x6ee2ff, map: ribTex })
    const hangingBox = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.55, 3.6), hangingMat)
    const hangingOut = new THREE.Mesh(
      new THREE.BoxGeometry(1.73, 1.63, 3.68),
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide }),
    )
    const hangingGroup = new THREE.Group()
    hangingGroup.add(hangingBox, hangingOut)
    hangingGroup.rotation.y = Math.PI / 2
    hangingGroup.position.set(hookX, 5.1, craneZ - 1.2)
    this.group.add(hangingGroup)
  }

  private buildCrowdInstances() {
    const flat = (c: number) => new THREE.MeshBasicMaterial({ color: c })
    const count = this.crowdData.length
    if (count === 0) return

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
    this.group.add(this.crowdBodyMesh, this.crowdHeadMesh, this.crowdOutlineMesh)
  }

  updateCrowd(clock: number, cheering: boolean) {
    // Anima eventuali oggetti 3D sospesi (gettoni, stelle, saette nell'Arena Arcade)
    for (const p of this.floatingProps) {
      p.obj.position.y = p.baseY + Math.sin(clock * 2.4 + p.phase) * 0.22
      p.obj.rotation.y = clock * p.rotSpeed + p.phase
    }

    if (!this.crowdBodyMesh || !this.crowdHeadMesh || !this.crowdOutlineMesh) return
    const freq = cheering ? 14 : 4.5
    const amp = cheering ? 0.22 : 0.05

    for (let i = 0; i < this.crowdData.length; i++) {
      const c = this.crowdData[i]
      const bounce = Math.abs(Math.sin(clock * freq + c.phase)) * amp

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

  drawScoreboard(game: Game | null) {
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
}