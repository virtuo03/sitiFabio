import { CHARACTERS, getChar, type CharacterDef } from '../characters'
import type { StateMsg, Team } from '../net'

export const COURT = { halfW: 4.1, halfL: 9, net: 0.95 }
const G = 12
const BALL_R = 0.12
const REACH = 2.0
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
  cooldown: number
}

export interface Ball {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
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
  winner: Team | null = null
  private lastHit: Team | null = null
  private bounces = 0
  private timer = 0
  private gameCount = 0

  onChange?: () => void
  onSwing?: (p: GPlayer) => void
  onBounce?: () => void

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
    return { id, name, char, team, bot, x: 0, z: 0, speed: 0, inX: 0, inY: 0, swingT: 0, cooldown: 0 }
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
    p.cooldown = 0.45
    this.onSwing?.(p)

    if (this.phase === 'serve') {
      if (p.id !== this.serverId) return
      this.hit(p, aim, power)
      this.phase = 'rally'
      this.onChange?.()
    } else if (this.phase === 'rally') {
      if (this.lastHit === p.team) return
      const b = this.ball
      const d = Math.hypot(b.x - p.x, b.z - p.z)
      if (d > REACH || b.y > 2.8) return
      this.hit(p, aim, power)
    }
  }

  private hit(p: GPlayer, aim: number, power: number) {
    const b = this.ball
    const dir = p.team === 'A' ? -1 : 1
    const pw = clamp(power * p.char.power, 0.3, 1.15)
    const err = (1 - p.char.precision) * (0.6 + pw * 1.6)

    const tx = clamp(aim, -1.4, 1.4) * 3.6 + rand(-err, err) * 1.6
    const tz = dir * (2.6 + Math.min(pw, 1) * 5.6) + rand(-err, err) * 1.3
    const T = 1.25 - Math.min(pw, 1) * 0.32
    const y0 = Math.max(b.y, 0.35)

    b.vy = (G * T * T * 0.5 - y0) / T
    b.vx = (tx - b.x) / T
    b.vz = (tz - b.z) / T
    this.lastHit = p.team
    this.bounces = 0
  }

  private startServe() {
    const list = this.teamPlayers(this.server)
    const s = list[Math.floor(this.gameCount / 2) % list.length]
    this.serverId = s.id
    this.phase = 'serve'
    this.timer = 0
    this.lastHit = null
    this.bounces = 0
    this.layout()
    this.ball = { x: s.x, y: 1.3, z: s.z, vx: 0, vy: 0, vz: 0 }
    this.message = ''
    this.onChange?.()
  }

  private point(team: Team, reason: string) {
    this.points[team]++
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
    for (const p of this.players) {
      p.cooldown = Math.max(0, p.cooldown - dt)
      p.swingT = Math.max(0, p.swingT - dt)
      if (p.bot) this.think(p, dt)

      const len = Math.hypot(p.inX, p.inY)
      const k = len > 1 ? 1 / len : 1
      const vx = p.inX * k * p.char.speed * (p.bot ? 0.82 : 1)
      const vz = -p.inY * k * p.char.speed * (p.bot ? 0.82 : 1)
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

  /** Quando la partita è finita, la TV chiama questo per sapere se tornare alla lobby. */
  get finished() {
    return this.phase === 'ended' && this.timer <= 0
  }

  private stepBall(dt: number, scoring: boolean) {
    const b = this.ball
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
      b.vy *= -0.68
      b.vx *= 0.86
      b.vz *= 0.86
      if (Math.abs(b.vy) < 0.8) b.vy = 0
      if (scoring) this.handleBounce()
      this.onBounce?.()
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

  // ── CPU ──────────────────────────────────────────────────
  private think(p: GPlayer, _dt: number) {
    const b = this.ball
    let tx = 0
    let tz = p.team === 'A' ? 7.6 : -7.6

    if (this.phase === 'serve' && p.id === this.serverId && this.timer > 1.4) {
      this.swing(p.id, rand(-0.7, 0.7), rand(0.5, 0.8))
    }
    const mistake = Math.random() < 0.14 // ogni tanto la CPU sbaglia
    const botAim = () => (mistake ? (Math.random() < 0.5 ? -1.4 : 1.4) : rand(-0.85, 0.85))

    if (this.phase === 'rally' && this.lastHit !== p.team) {
      if (this.bounces === 0) {
        const t = (b.vy + Math.sqrt(b.vy * b.vy + 2 * G * Math.max(b.y - BALL_R, 0))) / G
        tx = b.x + b.vx * t
        tz = b.z + b.vz * t
      } else {
        tx = b.x
        tz = b.z
      }
      tz = p.team === 'A' ? clamp(tz, 2.5, 10) : clamp(tz, -10, -2.5)
      const d = Math.hypot(b.x - p.x, b.z - p.z)
      if (d < 1.5 && b.y < 2.3 && p.cooldown <= 0 && this.bounces >= 1) {
        this.swing(p.id, botAim(), rand(0.5, 0.9))
      }
    }
    p.inX = clamp((tx - p.x) * 3, -1, 1)
    p.inY = clamp(-(tz - p.z) * 3, -1, 1)
  }

  // ── Viste per rete e HUD ─────────────────────────────────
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
    }
  }
}
