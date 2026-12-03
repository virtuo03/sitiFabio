import * as THREE from 'three'
import type { ShotKind } from '../../net'
import { COURT, type Game } from '../game'

const TRAIL_LEN = 18

interface Particle {
  mesh: THREE.Mesh
  vx: number
  vy: number
  vz: number
  life: number
  maxLife: number
}

export class EffectsManager {
  private targetGroup: THREE.Group
  private targetOuterRing: THREE.Mesh
  private targetInnerDisc: THREE.Mesh

  private trailPoints: THREE.Vector3[] = []
  private trailMesh: THREE.Mesh
  private trailGeo: THREE.BufferGeometry
  private trailMat: THREE.MeshBasicMaterial

  private shakeTime = 0
  private shakeIntensity = 0
  private particles: Particle[] = []
  private particleGeo = new THREE.SphereGeometry(0.075, 8, 8)

  constructor(private scene: THREE.Scene) {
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
  }

  triggerShake(intensity = 0.25, duration = 0.16) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity)
    this.shakeTime = Math.max(this.shakeTime, duration)
  }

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

  clearTrail() {
    this.trailPoints = []
    this.trailMesh.visible = false
  }

  hideTargetRing() {
    this.targetGroup.visible = false
  }

  updateTrail(pos: THREE.Vector3, active: boolean, kind: ShotKind, perfect: boolean, isServe: boolean) {
    if (!active) {
      this.clearTrail()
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

  updateTargetRing(game: Game | null) {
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

  step(dt: number): THREE.Vector3 {
    // Particelle
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i]
      pt.life += dt
      if (pt.life >= pt.maxLife) {
        this.scene.remove(pt.mesh)
        ;(pt.mesh.material as THREE.Material).dispose()
        this.particles.splice(i, 1)
        continue
      }
      pt.vy -= 14 * dt
      pt.mesh.position.x += pt.vx * dt
      pt.mesh.position.y = Math.max(0.03, pt.mesh.position.y + pt.vy * dt)
      pt.mesh.position.z += pt.vz * dt

      const k = 1 - pt.life / pt.maxLife
      pt.mesh.scale.setScalar(k)
      ;(pt.mesh.material as THREE.MeshBasicMaterial).opacity = k
    }

    // Shake
    if (this.shakeTime <= 0) return new THREE.Vector3()
    const k = this.shakeTime / 0.16
    const mag = this.shakeIntensity * k
    this.shakeTime = Math.max(0, this.shakeTime - dt)
    if (this.shakeTime === 0) this.shakeIntensity = 0

    return new THREE.Vector3(
      (Math.random() - 0.5) * mag * 2,
      (Math.random() - 0.5) * mag * 2,
      (Math.random() - 0.5) * mag,
    )
  }
}