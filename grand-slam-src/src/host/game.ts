import { CHARACTERS, getChar, type CharacterDef } from '../characters'
import type { Difficulty, MatchLength, ShotKind, StateMsg, Team } from '../net'

export const COURT = { halfW: 4.1, halfL: 9, net: 0.95 }
const G = 12
export const BALL_R = 0.21
const REACH = 1.8
const REACH_HUMAN = 1.65
const BUFFER_S = 0.14

const GAMES_BY_LENGTH: Record<MatchLength, number> = {
  blitz: 1,
  standard: 3,
  tournament: 5,
}

// ── Colpi speciali & party factor ───────────────────────────
const SMASH_MIN_Y = 1.3
const SMASH_MIN_QUALITY = 0.62
const SUPER_COST = 1
const SLOWMO_SCALE = 0.3
const SLOWMO_TIME = 1.5
const STAR_RADIUS = 1.15
const STAR_CHARGE = 0.5
const STAR_TTL = 8
const COMEBACK_CHARGE = 0.12
const FAST_BALL_REACH: Partial<Record<ShotKind, number>> = { super: 0.5, smash: 0.75 }
const FAST_BALL_BLUR: Partial<Record<ShotKind, number>> = { super: 2.6, smash: 1.7 }
const NET_CLEARANCE = 1.2
const NET_GUARD_MIN_QUALITY = 0.5

export interface CpuProfile {
  mistake: number
  reaction: number
  perceive: number
  speed: number
  reach: number
  swingDist: number
  power: [number, number]
  smartAim: number
  variety: number
  superUse: number
  starAim: number
  fastRead: number
}

export const CPU_PROFILES: Record<Difficulty, CpuProfile> = {
  easy: { mistake: 0.2, reaction: 0.34, perceive: 1.6, speed: 0.86, reach: 0.92, swingDist: 1.45, power: [0.5, 0.8], smartAim: 0, variety: 0.04, superUse: 0, starAim: 0, fastRead: 0.1 },
  normal: { mistake: 0.09, reaction: 0.2, perceive: 0.8, speed: 0.95, reach: 1, swingDist: 1.15, power: [0.6, 0.95], smartAim: 0.35, variety: 0.14, superUse: 0.6, starAim: 0.2, fastRead: 0.3 },
  pro: { mistake: 0.04, reaction: 0.09, perceive: 0.3, speed: 1.05, reach: 1.06, swingDist: 0.85, power: [0.7, 1.05], smartAim: 0.8, variety: 0.3, superUse: 1, starAim: 0.6, fastRead: 0.55 },
}

export interface GPlayer {
  id: string
  name: string
  char: CharacterDef
  team: Team
  bot: boolean
  cpu: CpuProfile | null
  x: number
  z: number
  speed: number
  inX: number
  inY: number
  swingT: number
  swingSide: number
  cooldown: number
  charge: number
  reactT: number
  jx: number
  jz: number
  tx: number // bersaglio di movimento filtrato (anti-scatti)
  tz: number
  queued: { aim: number; power: number; t: number; shot: ShotKind } | null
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
  kind: ShotKind
}

export interface Powerup {
  x: number
  z: number
  ttl: number
}

export interface MatchStats {
  perfects: Record<Team, number>
  supers: Record<Team, number>
  stars: Record<Team, number>
  winners: Record<Team, number>
  longestRally: number
  totalHits: number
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
const smooth01 = (t: number) => {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}
const other = (t: Team): Team => (t === 'A' ? 'B' : 'A')
const SHOT_REQUESTS: ShotKind[] = ['normal', 'lob', 'drop', 'super']

export class Game {
  players: GPlayer[] = []
  ball: Ball = { x: 0, y: 1.3, z: 7, vx: 0, vy: 0, vz: 0 }
  phase: Phase = 'serve'
  points: Record<Team, number> = { A: 0, B: 0 }
  games: Record<Team, number> = { A: 0, B: 0 }
  readonly matchLength: MatchLength
  readonly gamesToWin: number
  readonly splitScreen: boolean
  server: Team = 'A'
  serverId = ''
  message = ''
  lastShotBy = ''
  shotFeedback = ''
  lastKind: ShotKind = 'normal'
  lastPerfect = false
  winner: Team | null = null
  hitStop = 0
  powerup: Powerup | null = null
  stats: MatchStats = {
    perfects: { A: 0, B: 0 },
    supers: { A: 0, B: 0 },
    stars: { A: 0, B: 0 },
    winners: { A: 0, B: 0 },
    longestRally: 0,
    totalHits: 0,
  }
  private rallyHits = 0
  private slowT = 0
  private starTimer = 6
  private lastHit: Team | null = null
  private bounces = 0
  private postPointBounces = 0
  private timer = 0
  private gameCount = 0

  onChange?: () => void
  onSwing?: (p: GPlayer) => void
  onHit?: (ev: HitEvent) => void
  onBounce?: (x: number, z: number, speed: number) => void
  onStar?: (x: number, z: number) => void

  constructor(
    humans: HumanSeat[],
    cpu: Difficulty | Partial<Record<Team, Difficulty>> = 'normal',
    matchLength: MatchLength = 'standard',
  ) {
    this.matchLength = matchLength
    this.gamesToWin = GAMES_BY_LENGTH[matchLength]
    this.splitScreen = humans.some((h) => h.team === 'A') && humans.some((h) => h.team === 'B')
    const level = (t: Team): Difficulty => (typeof cpu === 'string' ? cpu : cpu[t] ?? 'normal')
    for (const h of humans) {
      this.players.push(this.makePlayer(h.id, h.name, getChar(h.character), h.team, null))
    }
    for (const team of ['A', 'B'] as Team[]) {
      if (!this.players.some((p) => p.team === team)) {
        const used = new Set(this.players.map((p) => p.char.id))
        const botChar = CHARACTERS.find((c) => !used.has(c.id)) ?? CHARACTERS[0]
        this.players.push(this.makePlayer(`bot-${team}`, `${botChar.name} (CPU)`, botChar, team, CPU_PROFILES[level(team)]))
      }
    }
    this.layout()
    this.startServe()
  }

  private makePlayer(id: string, name: string, char: CharacterDef, team: Team, cpu: CpuProfile | null): GPlayer {
    return {
      id,
      name,
      char,
      team,
      bot: cpu !== null,
      cpu,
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

  private reachOf(p: GPlayer) {
    return p.cpu ? REACH * p.cpu.reach : REACH_HUMAN
  }

  private reachNow(p: GPlayer) {
    return this.reachOf(p) * (FAST_BALL_REACH[this.lastKind] ?? 1)
  }

  get timeScale() {
    return this.slowT > 0 ? SLOWMO_SCALE : 1
  }

  /** Punti necessari per chiudere il set corrente: 7 nel Tie-break Lampo, 5 nei set calcio-tennis. */
  private get targetPoints() {
    return this.matchLength === 'blitz' ? 7 : 5
  }

  /** Squadra che con il prossimo punto vince la partita (match point), se c'è. */
  matchPoint(): Team | null {
    if (this.phase === 'ended') return null
    const needPts = this.targetPoints
    for (const t of ['A', 'B'] as Team[]) {
      if (this.games[t] >= this.gamesToWin - 1 && this.points[t] >= needPts - 1 && this.points[t] > this.points[other(t)]) {
        return t
      }
    }
    return null
  }

  swing(id: string, aim: number, power: number, shot: ShotKind = 'normal') {
    const p = this.players.find((q) => q.id === id)
    if (!p || p.cooldown > 0) return
    if (!SHOT_REQUESTS.includes(shot)) shot = 'normal'
    // In split-screen la Squadra B guarda il campo ruotato di 180°: la sua destra corrisponde a -X
    const worldAim = this.splitScreen && p.team === 'B' && !p.bot ? -aim : aim
    p.swingT = 0.35
    p.swingSide = worldAim < 0 ? 1 : -1
    p.cooldown = 0.55
    this.onSwing?.(p)

    if (this.phase === 'serve') {
      if (p.id !== this.serverId) return
      this.hit(p, worldAim, power, true, 'normal')
      this.phase = 'rally'
      this.onChange?.()
    } else if (this.phase === 'rally') {
      if (!this.tryHit(p, worldAim, power, shot)) {
        p.queued = { aim: worldAim, power, t: BUFFER_S, shot }
      } else {
        this.onChange?.()
      }
    }
  }

  private tryHit(p: GPlayer, aim: number, power: number, shot: ShotKind): boolean {
    if (this.phase !== 'rally' || this.lastHit === p.team) return false
    const b = this.ball
    const d = Math.hypot(b.x - p.x, b.z - p.z)
    if (d > this.reachNow(p) || b.y > 2.5) return false
    this.hit(p, aim, power, false, shot)
    return true
  }

  private minFlightForNet(z0: number, tz: number, y0: number, h: number): number {
    if (z0 * tz >= 0) return 0
    const f = Math.abs(z0) / (Math.abs(z0) + Math.abs(tz))
    const need = h - y0 * (1 - f)
    if (need <= 0) return 0
    return Math.sqrt(need / (0.5 * G * f * (1 - f)))
  }

  private hit(p: GPlayer, aim: number, power: number, isServe: boolean, req: ShotKind) {
    const b = this.ball
    const dir = p.team === 'A' ? -1 : 1

    const dist = Math.hypot(b.x - p.x, b.z - p.z)
    const maxReach = this.reachOf(p)
    const timingQuality = isServe ? 0.92 : clamp(1.18 - (dist / maxReach) * 0.85, 0.35, 1)
    const isPerfect = !isServe && timingQuality >= 0.88

    let kind: ShotKind = 'normal'
    if (!isServe) {
      if (req === 'super' && p.charge >= SUPER_COST) kind = 'super'
      else if (req === 'lob' || req === 'drop') kind = req
      else if (b.y >= SMASH_MIN_Y && timingQuality >= SMASH_MIN_QUALITY) kind = 'smash'
    }

    // Statistiche di gioco
    this.stats.totalHits++
    this.rallyHits++
    if (this.rallyHits > this.stats.longestRally) this.stats.longestRally = this.rallyHits
    if (isPerfect) this.stats.perfects[p.team]++
    if (kind === 'super') this.stats.supers[p.team]++

    this.lastShotBy = p.id
    this.lastKind = kind
    this.lastPerfect = isPerfect
    if (isServe) {
      this.shotFeedback = 'Calcio d’inizio!'
    } else if (kind === 'super') {
      this.shotFeedback = 'UGOAL SHOT! 🔥'
      this.hitStop = 0.12
    } else if (kind === 'smash') {
      this.shotFeedback = isPerfect ? 'ROVESCIATA PERFETTA! 💥' : 'SCHIACCIATA! 💥'
      this.hitStop = 0.07
    } else if (kind === 'lob') {
      this.shotFeedback = isPerfect ? 'Pallonetto perfetto! 🌈' : 'Pallonetto 🌈'
      if (isPerfect) this.hitStop = 0.04
    } else if (kind === 'drop') {
      this.shotFeedback = isPerfect ? 'Stop morbido perfetto! 🪶' : 'Stop morbido 🪶'
      if (isPerfect) this.hitStop = 0.04
    } else if (isPerfect) {
      this.shotFeedback = 'PERFETTO! ⚡'
      this.hitStop = 0.04
    } else if (timingQuality >= 0.65) {
      this.shotFeedback = 'Buon tiro!'
    } else {
      this.shotFeedback = 'Fuori tempo! ⚠️'
    }

    if (kind === 'super') p.charge = 0
    else if (!isServe) p.charge = Math.min(1, p.charge + (isPerfect ? 0.34 : timingQuality >= 0.65 ? 0.2 : 0.07))

    const pw = clamp(power * p.char.power * timingQuality, 0.25, 1.15)
    const timingPenalty = (1 - timingQuality) * 1.45
    const err = (1 - p.char.precision) * (0.6 + pw * 1.6) + timingPenalty
    const pwc = Math.min(pw, 1)
    const aimc = clamp(aim, -1.4, 1.4)
    const y0 = Math.max(b.y, 0.35)

    let tx: number
    let tz: number
    let T: number
    switch (kind) {
      case 'lob': {
        const e = err * 0.7
        tx = aimc * 3.2 + rand(-e, e) * 1.6
        tz = dir * (6.0 + pwc * 1.5 + rand(-e, e) * 1.2)
        T = 1.5 + pwc * 0.2
        break
      }
      case 'drop': {
        const e = err * 0.8
        tx = aimc * 2.6 + rand(-e, e) * 1.4
        tz = dir * (1.1 + pwc * 0.9 + rand(-e, e) * 0.7)
        T = 1.05
        break
      }
      case 'smash': {
        const e = err * 0.85
        tx = aimc * 3.8 + rand(-e, e) * 1.6
        tz = dir * (5.0 + pwc * 3.3 + rand(-e, e) * 1.2)
        T = 0.52
        break
      }
      case 'super': {
        tx = clamp(aimc * 3.0, -3.7, 3.7)
        tz = dir * 7.8
        T = 0.6
        break
      }
      default: {
        tx = aimc * 3.6 + rand(-err, err) * 1.85
        tz = dir * (2.6 + pwc * 5.8) + rand(-err, err) * 1.55
        T = 1.08 - pwc * 0.3
      }
    }

    const guardNet = kind !== 'normal' || timingQuality >= NET_GUARD_MIN_QUALITY
    const yStart = guardNet ? Math.max(b.y, BALL_R) : y0
    if (guardNet) T = Math.max(T, this.minFlightForNet(b.z, tz, yStart, NET_CLEARANCE))

    b.vy = (G * T * T * 0.5 - yStart) / T
    b.vx = (tx - b.x) / T
    b.vz = (tz - b.z) / T
    this.lastHit = p.team
    this.bounces = 0
    this.alertBots(other(p.team), kind)

    this.onHit?.({
      x: b.x,
      y: b.y,
      z: b.z,
      perfect: isPerfect,
      power: pw,
      team: p.team,
      kind,
    })
  }

  private alertBots(team: Team, kind: ShotKind) {
    const blur = FAST_BALL_BLUR[kind] ?? 1
    for (const p of this.teamPlayers(team)) {
      if (!p.cpu) continue
      p.reactT = p.cpu.reaction * rand(0.8, 1.3)
      p.jx = rand(-1, 1) * p.cpu.perceive * blur
      p.jz = rand(-1, 1) * p.cpu.perceive * blur
      if (kind === 'super' || kind === 'smash') {
        const read = kind === 'super' ? p.cpu.fastRead : Math.sqrt(p.cpu.fastRead)
        if (Math.random() > read) p.reactT = 0.9
      } else if (kind === 'drop') {
        p.reactT *= 2.5
      } else if (kind === 'lob') {
        p.reactT *= 1.4
      }
    }
  }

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
    this.rallyHits = 0
    this.lastHit = null
    this.bounces = 0
    this.postPointBounces = 0
    this.lastShotBy = ''
    this.shotFeedback = ''
    this.lastKind = 'normal'
    this.lastPerfect = false
    this.powerup = null
    this.starTimer = rand(4, 8)
    this.ball = { x: s.x, y: 1.3, z: s.z, vx: 0, vy: 0, vz: 0 }
    this.message = ''
    this.onChange?.()
  }

  private point(team: Team, reason: string) {
    this.points[team]++
    this.stats.winners[team]++
    this.postPointBounces = 0
    this.powerup = null
    for (const q of this.teamPlayers(other(team))) q.charge = Math.min(1, q.charge + COMEBACK_CHARGE)

    // Nel Tie-break Lampo (a 7 punti) la battuta gira ogni 2 punti (dopo il primo)
    if (this.matchLength === 'blitz') {
      const totalPts = this.points.A + this.points.B
      if (totalPts % 2 === 1) {
        this.server = other(this.server)
        this.gameCount++
      }
    }

    const p = this.points[team]
    const o = this.points[other(team)]
    const name = team === 'A' ? 'Blu' : 'Rosso'
    if (p >= this.targetPoints && p - o >= 2) {
      this.games[team]++
      this.points = { A: 0, B: 0 }
      this.gameCount++
      this.server = other(this.server)
      if (this.games[team] >= this.gamesToWin) {
        this.phase = 'ended'
        this.winner = team
        this.message = `Vince la squadra ${name}!`
        this.timer = 9
        this.slowT = SLOWMO_TIME
        this.onChange?.()
        return
      }
      this.message = `Set squadra ${name}!`
    } else {
      this.message = `${reason} Punto ${name}`
    }
    this.phase = 'point'
    this.timer = 2.4
    this.onChange?.()
  }

  private spawnStar() {
    const side = Math.random() < 0.5 ? -1 : 1
    this.powerup = { x: rand(-3.2, 3.2), z: side * rand(2.4, 7.4), ttl: STAR_TTL }
  }

  private collectStar() {
    const pu = this.powerup
    if (!pu) return
    const shooter = this.players.find((q) => q.id === this.lastShotBy)
    if (shooter) {
      shooter.charge = Math.min(1, shooter.charge + STAR_CHARGE)
      this.stats.stars[shooter.team]++
    }
    this.shotFeedback = 'Stella! ⭐'
    this.powerup = null
    this.starTimer = rand(10, 16)
    this.onStar?.(pu.x, pu.z)
    this.onChange?.()
  }

  update(dt: number) {
    if (this.slowT > 0) {
      this.slowT = Math.max(0, this.slowT - dt)
      dt *= SLOWMO_SCALE
    }

    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - dt)
      return
    }

    for (const p of this.players) {
      p.cooldown = Math.max(0, p.cooldown - dt)
      p.swingT = Math.max(0, p.swingT - dt)
      p.reactT = Math.max(0, p.reactT - dt)

      if (p.queued) {
        p.queued.t -= dt
        if (this.phase !== 'rally' || p.queued.t <= 0) {
          p.queued = null
        } else if (this.tryHit(p, p.queued.aim, p.queued.power, p.queued.shot)) {
          p.queued = null
          p.swingT = 0.35
          this.onChange?.()
        }
      }

      this.autoMove(p, dt)

      const len = Math.hypot(p.inX, p.inY)
      const k = len > 1 ? 1 / len : 1
      const moveFactor = p.cpu ? 0.78 * p.cpu.speed : 0.8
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
      this.updateStar(dt)
    } else if (this.phase === 'point' || this.phase === 'ended') {
      this.stepBall(dt, false)
      this.timer -= dt
      if (this.timer <= 0 && this.phase === 'point') this.startServe()
    }
  }

  private updateStar(dt: number) {
    if (this.powerup) {
      this.powerup.ttl -= dt
      if (this.powerup.ttl <= 0) {
        this.powerup = null
        this.starTimer = rand(10, 16)
      }
    } else {
      this.starTimer -= dt
      if (this.starTimer <= 0) this.spawnStar()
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
        if (this.bounces === 0) this.shapeFirstBounce(b)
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

  private shapeFirstBounce(b: Ball) {
    if (this.lastKind === 'drop') {
      b.vy *= 0.55
      b.vx *= 0.45
      b.vz *= 0.45
    } else if (this.lastKind === 'lob') {
      b.vx *= 1.4
      b.vz *= 1.4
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
      else if (this.powerup && Math.hypot(b.x - this.powerup.x, b.z - this.powerup.z) < STAR_RADIUS) this.collectStar()
    } else {
      this.point(this.lastHit, 'Doppio rimbalzo!')
    }
  }

  private botShot(p: GPlayer, cpu: CpuProfile): { aim: number; power: number; shot: ShotKind } {
    const dir = p.team === 'A' ? -1 : 1
    const foes = this.teamPlayers(other(p.team))
    let aim = rand(-0.9, 0.9)
    let power = rand(cpu.power[0], cpu.power[1])
    let shot: ShotKind = 'normal'

    if (Math.random() < cpu.smartAim) {
      const fx = foes.reduce((s, f) => s + f.x, 0) / foes.length
      const side = fx > 0.4 ? -1 : fx < -0.4 ? 1 : Math.random() < 0.5 ? -1 : 1
      aim = side * rand(0.55, 1.0)
    }

    const pu = this.powerup
    if (pu && pu.z * dir > 0 && Math.random() < cpu.starAim) {
      aim = clamp(pu.x / 3.6, -1.2, 1.2)
      power = clamp((Math.abs(pu.z) - 2.6) / 5.8, 0.3, 1)
    }

    if (p.charge >= SUPER_COST && Math.random() < cpu.superUse) {
      shot = 'super'
    } else if (Math.random() < cpu.variety) {
      shot = foes.every((f) => Math.abs(f.z) > 5.5) ? 'drop' : 'lob'
    }

    if (Math.random() < cpu.mistake) {
      aim = Math.random() < 0.5 ? -1.4 : 1.4
      shot = 'normal'
    }
    return { aim, power, shot }
  }

  private autoMove(p: GPlayer, dt: number) {
    const b = this.ball
    const mates = this.teamPlayers(p.team)
    const idx = mates.findIndex((m) => m.id === p.id)
    const cpu = p.cpu

    const baseX = mates.length === 1 ? 0 : idx === 0 ? -1.9 : 1.9
    const baseZ = p.team === 'A' ? 7.6 : -7.6

    if (this.phase === 'serve' && cpu && p.id === this.serverId && this.timer > 1.2) {
      this.swing(p.id, rand(-0.75, 0.75), rand(cpu.power[0], Math.min(cpu.power[1], 0.9)))
    }

    let tx = baseX
    let tz = baseZ

    if (this.phase === 'rally' && this.lastHit !== p.team) {
      let landX = b.x
      let landZ = b.z
      let tLand = 0
      if (this.bounces === 0) {
        const t = (b.vy + Math.sqrt(b.vy * b.vy + 2 * G * Math.max(b.y - BALL_R, 0))) / G
        landX = b.x + b.vx * t
        landZ = b.z + b.vz * t
        tLand = t
      }

      if (cpu) {
        const k = this.bounces === 0 ? clamp(tLand / 1.0, 0.15, 1) : 0.15
        landX += p.jx * k
        landZ += p.jz * k
      }

      let isChaser = true
      if (mates.length > 1) {
        const myDist = Math.hypot(landX - p.x, landZ - p.z)
        const otherMate = mates[1 - idx]
        const otherDist = Math.hypot(landX - otherMate.x, landZ - otherMate.z)
        isChaser = myDist <= otherDist
      }

      if (isChaser) {
        // Continuo: prima era un +/-0.55 che cambiava segno quando p.x incrociava landX
        // e faceva oscillare il bersaglio di 1.1 m tra un frame e l'altro.
        const sideOffset = clamp(p.x - landX, -0.55, 0.55)
        tx = clamp(landX + sideOffset, -COURT.halfW - 1.2, COURT.halfW + 1.2)
        tz = p.team === 'A' ? clamp(landZ + 0.4, 2.2, 10.2) : clamp(landZ - 0.4, -10.2, -2.2)
      }

      if (cpu && p.reactT > 0) {
        tx = p.x
        tz = p.z
      }

      if (cpu) {
        const d = Math.hypot(b.x - p.x, b.z - p.z)
        const closing = (b.x - p.x) * b.vx + (b.z - p.z) * b.vz < 0
        const canVolley = Math.abs(p.z) < 4.5 && b.y < 1.9
        const reachNow = this.reachNow(p) - 0.05
        const inWindow = d < Math.min(cpu.swingDist, reachNow) || (!closing && d < reachNow)
        if (inWindow && b.y < 2.2 && p.cooldown <= 0 && p.reactT <= 0 && (this.bounces >= 1 || canVolley)) {
          const s = this.botShot(p, cpu)
          this.swing(p.id, s.aim, s.power, s.shot)
        }
      }
    }

    // Filtra il bersaglio: la previsione di atterraggio cambia ogni frame
    // (e per i bot ha anche il jitter), quindi lo si segue con una media esponenziale.
    // Al cambio di bersaglio grande (es. nuovo punto/servizio) si aggancia subito.
    const jump = Math.hypot(tx - p.tx, tz - p.tz)
    if (jump > 4 || this.phase !== 'rally') {
      p.tx = tx
      p.tz = tz
    } else {
      const a = 1 - Math.exp(-dt * 9)
      p.tx += (tx - p.tx) * a
      p.tz += (tz - p.tz) * a
    }

    const dx = p.tx - p.x
    const dz = p.tz - p.z
    const dist = Math.hypot(dx, dz)
    // Rampa morbida all'arrivo, senza zona morta a scalino (prima 0.12 -> 0 di colpo)
    const mag = clamp(dist * 2.5, 0, 1) * smooth01((dist - 0.03) / 0.17)
    const wantX = dist > 1e-4 ? (dx / dist) * mag : 0
    const wantY = dist > 1e-4 ? (-dz / dist) * mag : 0
    // Limita la variazione dell'input: niente start/stop bruschi
    const maxStep = dt * 7
    p.inX += clamp(wantX - p.inX, -maxStep, maxStep)
    p.inY += clamp(wantY - p.inY, -maxStep, maxStep)
  }

  scoreText(): [string, string] {
    // Punteggio numerico diretto da calcio-tennis (0, 1, 2, 3...)
    return [String(this.points.A), String(this.points.B)]
  }

  stateMsg(): StateMsg {
    const charge: Record<string, number> = {}
    for (const p of this.players) charge[p.id] = Math.round(p.charge * 100) / 100
    return {
      phase: this.phase,
      pts: this.scoreText(),
      games: [this.games.A, this.games.B],
      server: this.server,
      serverId: this.serverId,
      message: this.message,
      lastShotBy: this.lastShotBy,
      shotFeedback: this.shotFeedback,
      charge,
      matchPoint: this.matchPoint(),
    }
  }
}