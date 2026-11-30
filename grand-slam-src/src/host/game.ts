import { CHARACTERS, getChar, type CharacterDef } from '../characters'
import type { StateMsg, Team } from '../net'

export const COURT = { halfW: 4.1, halfL: 9, net: 0.95 }
const G = 12
const BALL_R = 0.12
const REACH = 1.8 // portata CPU (metri)
const REACH_HUMAN = 1.65 // portata umani: richiede più precisione
const BUFFER_S = 0.14 // finestra anticipo
const GAMES_TO_WIN = 3

export interface GPlayer {
  id: string
  name: string
  char: CharacterDef
  team: Team
  bot: boolean
  x: number
  z: number
  speed: number // velocità istantanea (per le animazioni)
  inX: number
  inY: number
  swingT: number
  swingSide: number // 1 = dritto, -1 = rovescio
  cooldown: number
  queued: { aim: number; power: number; t: number } | null // colpo in anticipo
}

export interface Ball {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
}

export interface HitEvent {
  x: number
  y: number
  z: number
  perfect: boolean
  power: number
  team: Team
}

export type Phase = 'serve' | 'rally' | 'point' | 'ended'

export interface HumanSeat {
  id: string
  name: string
  character: string
  team: Team
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const rand = (a: number, b: number) => a + Math.random() * (b - a)
const other = (t: Team): Team => (t === 'A' ? 'B' : 'A')

export class Game {
  players: GPlayer[] = []
  ball: Ball = { x: 0, y: 1.3, z: 7, vx: 0, vy: 0, vz: 0 }
  phase: Phase = 'serve'
  points: Record<Team, number> = { A: 0, B: 0 }
  games: Record<Team, number> = { A: 0, B: 0 }
  server: Team = 'A'
  serverId = ''
  message = ''
  lastShotBy = ''
  shotFeedback = ''
  winner: Team | null = null
  hitStop = 0 // micro-pausa di 0.04s sui colpi perfetti
  private lastHit: Team | null = null
  private bounces = 0
  private postPointBounces = 0
  private timer = 0
  private gameCount = 0

  onChange?: () => void
  onSwing?: (p: GPlayer) => void
  onHit?: (ev: HitEvent) => void
  onBounce?: (x: number, z: number, speed: number) => void

  constructor(humans: HumanSeat[]) {
    for (const h of humans) {
      this.players.push(this.makePlayer(h.id, h.name, getChar(h.character), h.team, false))
    }
    for (const team of ['A', 'B'] as Team[]) {
      if (!this.players.some((p) => p.team === team)) {
        this.players.push(this.makePlayer(`bot-${team}`, 'CPU', CHARACTERS[3], team, true))
      }
    }
    this.layout()
    this.startServe()
  }

  private makePlayer(id: string, name: string, char: CharacterDef, team: Team, bot: boolean): GPlayer {
    return {
      id,
      name,
      char,
      team,
      bot,
      x: 0,
      z: 0,
      speed: 0,
      inX: 0,
      inY: 0,
      swingT: 0,
      swingSide: 1,
      cooldown: 0,
      queued: null,
    }
  }

  teamPlayers(team: Team) {
    return this.players.filter((p) => p.team === team)
  }

  private layout() {
    for (const team of ['A', 'B'] as Team[]) {
      const list = this.teamPlayers(team)
      list.forEach((p, i) => {
        p.x = list.length === 1 ? 0 : i === 0 ? -2 : 2
        p.z = team === 'A' ? 7.6 : -7.6
      })
    }
  }

  setInput(id: string, x: number, y: number) {
    const p = this.players.find((q) => q.id === id)
    if (!p || p.bot) return
    p.inX = clamp(x, -1, 1)
    p.inY = clamp(y, -1, 1)
  }

  swing(id: string, aim: number, power: number) {
    const p = this.players.find((q) => q.id === id)
    if (!p || p.cooldown > 0) return
    p.swingT = 0.35
    p.swingSide = aim < 0 ? 1 : -1
    p.cooldown = 0.55
    this.onSwing?.(p)

    if (this.phase === 'serve') {
      if (p.id !== this.serverId) return
      this.hit(p, aim, power, true)
      this.phase = 'rally'
      this.onChange?.()
    } else if (this.phase === 'rally') {
      if (!this.tryHit(p, aim, power)) {
        p.queued = { aim, power, t: BUFFER_S }
      } else {
        this.onChange?.()
      }
    }
  }

  private tryHit(p: GPlayer, aim: number, power: number): boolean {
    if (this.phase !== 'rally' || this.lastHit === p.team) return false
    const b = this.ball
    const d = Math.hypot(b.x - p.x, b.z - p.z)
    if (d > (p.bot ? REACH : REACH_HUMAN) || b.y > 2.5) return false
    this.hit(p, aim, power, false)
    return true
  }

  private hit(p: GPlayer, aim: number, power: number, isServe: boolean) {
    const b = this.ball
    const dir = p.team === 'A' ? -1 : 1

    const dist = Math.hypot(b.x - p.x, b.z - p.z)
    const maxReach = p.bot ? REACH : REACH_HUMAN
    const timingQuality = isServe ? 0.92 : clamp(1.18 - (dist / maxReach) * 0.85, 0.35, 1)
    const isPerfect = !isServe && timingQuality >= 0.88

    this.lastShotBy = p.id
    if (isServe) {
      this.shotFeedback = 'Servizio!'
    } else if (isPerfect) {
      this.shotFeedback = 'PERFETTO! ⚡'
      this.hitStop = 0.04
    } else if (timingQuality >= 0.65) {
      this.shotFeedback = 'Buon tiro!'
    } else {
      this.shotFeedback = 'Fuori tempo! ⚠️'
    }

    const pw = clamp(power * p.char.power * timingQuality, 0.25, 1.15)
    const timingPenalty = (1 - timingQuality) * 1.45
    const err = (1 - p.char.precision) * (0.6 + pw * 1.6) + timingPenalty

    const tx = clamp(aim, -1.4, 1.4) * 3.6 + rand(-err, err) * 1.85
    const tz = dir * (2.6 + Math.min(pw, 1) * 5.8) + rand(-err, err) * 1.55
    const T = 1.08 - Math.min(pw, 1) * 0.3
    const y0 = Math.max(b.y, 0.35)

    b.vy = (G * T * T * 0.5 - y0) / T
    b.vx = (tx - b.x) / T
    b.vz = (tz - b.z) / T
    this.lastHit = p.team
    this.bounces = 0

    this.onHit?.({
      x: b.x,
      y: b.y,
      z: b.z,
      perfect: isPerfect,
      power: pw,
      team: p.team,
    })
  }

  /** Punto di atterraggio previsto sul campo (y = BALL_R) durante lo scambio prima del primo rimbalzo. */
  predictedBounce(): { x: number; z: number; timeLeft: number } | null {
    if (this.phase !== 'rally' || this.bounces > 0) return null
    const b = this.ball
    const disc = b.vy * b.vy + 2 * G * Math.max(b.y - BALL_R, 0)
    if (disc < 0) return null
    const t = (b.vy + Math.sqrt(disc)) / G
    if (t <= 0 || t > 3) return null
    return {
      x: b.x + b.vx * t,
      z: b.z + b.vz * t,
      timeLeft: t,
    }
  }

  private startServe() {
    const list = this.teamPlayers(this.server)
    const s = list[Math.floor(this.gameCount / 2) % list.length]
    this.serverId = s.id
    this.phase = 'serve'
    this.timer = 0
    this.hitStop = 0
    this.lastHit = null
    this.bounces = 0
    this.postPointBounces = 0
    this.lastShotBy = ''
    this.shotFeedback = ''
    this.ball = { x: s.x, y: 1.3, z: s.z, vx: 0, vy: 0, vz: 0 }
    this.message = ''
    this.onChange?.()
  }

  private point(team: Team, reason: string) {
    this.points[team]++
    this.postPointBounces = 0
    const p = this.points[team]
    const o = this.points[other(team)]
    const name = team === 'A' ? 'Blu' : 'Rosso'
    if (p >= 4 && p - o >= 2) {
      this.games[team]++
      this.points = { A: 0, B: 0 }
      this.gameCount++
      this.server = other(this.server)
      if (this.games[team] >= GAMES_TO_WIN) {
        this.phase = 'ended'
        this.winner = team
        this.message = `Vince la squadra ${name}!`
        this.timer = 9
        this.onChange?.()
        return
      }
      this.message = `Game squadra ${name}`
    } else {
      this.message = `${reason} Punto ${name}`
    }
    this.phase = 'point'
    this.timer = 2.4
    this.onChange?.()
  }

  update(dt: number) {
    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - dt)
      return
    }

    for (const p of this.players) {
      p.cooldown = Math.max(0, p.cooldown - dt)
      p.swingT = Math.max(0, p.swingT - dt)

      if (p.queued) {
        p.queued.t -= dt
        if (this.phase !== 'rally' || p.queued.t <= 0) {
          p.queued = null
        } else if (this.tryHit(p, p.queued.aim, p.queued.power)) {
          p.queued = null
          p.swingT = 0.35
          this.onChange?.()
        }
      }

      this.autoMove(p)

      const len = Math.hypot(p.inX, p.inY)
      const k = len > 1 ? 1 / len : 1
      const moveFactor = p.bot ? 0.78 : 0.8
      const vx = p.inX * k * p.char.speed * moveFactor
      const vz = -p.inY * k * p.char.speed * moveFactor
      p.x = clamp(p.x + vx * dt, -COURT.halfW - 1.6, COURT.halfW + 1.6)
      const z = p.z + vz * dt
      p.z = p.team === 'A' ? clamp(z, 1.3, 10.8) : clamp(z, -10.8, -1.3)
      p.speed = Math.hypot(vx, vz)
    }

    if (this.phase === 'serve') {
      const s = this.players.find((p) => p.id === this.serverId)!
      this.ball.x = s.x
      this.ball.z = s.z
      this.ball.y = 1.3
      this.timer += dt
    } else if (this.phase === 'rally') {
      this.stepBall(dt, true)
    } else if (this.phase === 'point' || this.phase === 'ended') {
      this.stepBall(dt, false)
      this.timer -= dt
      if (this.timer <= 0 && this.phase === 'point') this.startServe()
    }
  }

  get finished() {
    return this.phase === 'ended' && this.timer <= 0
  }

  private stepBall(dt: number, scoring: boolean) {
    const b = this.ball
    if (!scoring && b.y <= BALL_R && b.vy === 0) {
      b.vx *= Math.pow(0.15, dt)
      b.vz *= Math.pow(0.15, dt)
      return
    }

    const prevZ = b.z
    b.vy -= G * dt
    b.x += b.vx * dt
    b.y += b.vy * dt
    b.z += b.vz * dt

    if (scoring && prevZ * b.z < 0 && b.y < COURT.net && this.lastHit) {
      this.point(other(this.lastHit), 'Rete!')
      b.vx *= 0.2
      b.vz *= -0.2
      return
    }

    if (b.y <= BALL_R && b.vy < 0) {
      b.y = BALL_R
      const impactSpeed = Math.abs(b.vy)

      if (scoring) {
        b.vy *= -0.68
        b.vx *= 0.86
        b.vz *= 0.86
        if (Math.abs(b.vy) < 1.2) b.vy = 0
        this.handleBounce()
        if (impactSpeed > 1.4) this.onBounce?.(b.x, b.z, impactSpeed)
      } else {
        this.postPointBounces++
        if (this.postPointBounces <= 1 && impactSpeed > 2.2) {
          b.vy *= -0.35
          b.vx *= 0.55
          b.vz *= 0.55
          this.onBounce?.(b.x, b.z, impactSpeed)
        } else {
          b.vy = 0
          b.vx *= 0.4
          b.vz *= 0.4
        }
      }
    }
  }

  private handleBounce() {
    if (!this.lastHit) return
    this.bounces++
    const b = this.ball
    const side: Team = b.z > 0 ? 'A' : 'B'
    const inBounds = Math.abs(b.x) <= COURT.halfW && Math.abs(b.z) <= COURT.halfL

    if (this.bounces === 1) {
      if (!inBounds) this.point(other(this.lastHit), 'Fuori!')
      else if (side === this.lastHit) this.point(other(this.lastHit), 'Rete corta!')
    } else {
      this.point(this.lastHit, 'Doppio rimbalzo!')
    }
  }

  private autoMove(p: GPlayer) {
    const b = this.ball
    const mates = this.teamPlayers(p.team)
    const idx = mates.findIndex((m) => m.id === p.id)

    const baseX = mates.length === 1 ? 0 : idx === 0 ? -1.9 : 1.9
    const baseZ = p.team === 'A' ? 7.6 : -7.6

    if (this.phase === 'serve' && p.bot && p.id === this.serverId && this.timer > 1.2) {
      this.swing(p.id, rand(-0.75, 0.75), rand(0.6, 0.9))
    }

    let tx = baseX
    let tz = baseZ

    if (this.phase === 'rally' && this.lastHit !== p.team) {
      let landX = b.x
      let landZ = b.z
      if (this.bounces === 0) {
        const t = (b.vy + Math.sqrt(b.vy * b.vy + 2 * G * Math.max(b.y - BALL_R, 0))) / G
        landX = b.x + b.vx * t
        landZ = b.z + b.vz * t
      }

      let isChaser = true
      if (mates.length > 1) {
        const myDist = Math.hypot(landX - p.x, landZ - p.z)
        const otherMate = mates[1 - idx]
        const otherDist = Math.hypot(landX - otherMate.x, landZ - otherMate.z)
        isChaser = myDist <= otherDist
      }

      if (isChaser) {
        const sideOffset = p.x >= landX ? 0.55 : -0.55
        tx = clamp(landX + sideOffset, -COURT.halfW - 1.2, COURT.halfW + 1.2)
        tz = p.team === 'A' ? clamp(landZ + 0.4, 2.2, 10.2) : clamp(landZ - 0.4, -10.2, -2.2)
      }

      if (p.bot) {
        const mistake = Math.random() < 0.06
        const botAim = () => (mistake ? (Math.random() < 0.5 ? -1.4 : 1.4) : rand(-0.9, 0.9))
        const d = Math.hypot(b.x - p.x, b.z - p.z)
        const canVolley = Math.abs(p.z) < 4.5 && b.y < 1.9
        if (d < 1.35 && b.y < 2.2 && p.cooldown <= 0 && (this.bounces >= 1 || canVolley)) {
          this.swing(p.id, botAim(), rand(0.6, 0.95))
        }
      }
    }

    const dx = tx - p.x
    const dz = tz - p.z
    p.inX = Math.abs(dx) < 0.12 ? 0 : clamp(dx * 2.5, -1, 1)
    p.inY = Math.abs(dz) < 0.12 ? 0 : clamp(-dz * 2.5, -1, 1)
  }

  scoreText(): [string, string] {
    const a = this.points.A
    const b = this.points.B
    const names = ['0', '15', '30', '40']
    if (a >= 3 && b >= 3) {
      if (a === b) return ['40', '40']
      return a > b ? ['Adv', '40'] : ['40', 'Adv']
    }
    return [names[Math.min(a, 3)], names[Math.min(b, 3)]]
  }

  stateMsg(): StateMsg {
    return {
      phase: this.phase,
      pts: this.scoreText(),
      games: [this.games.A, this.games.B],
      server: this.server,
      serverId: this.serverId,
      message: this.message,
      lastShotBy: this.lastShotBy,
      shotFeedback: this.shotFeedback,
    }
  }
}