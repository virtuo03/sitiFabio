import { CHARACTERS, getChar, type CharacterDef } from '../characters'
import type { StateMsg, Team } from '../net'

export const COURT = { halfW: 4.1, halfL: 9, net: 0.95 }
const G = 12
const BALL_R = 0.12
const REACH = 2.0 // portata del colpo (metri)
const REACH_HUMAN = 2.5 // i giocatori umani hanno un po' più di margine
const BUFFER_S = 0.4 // quanto a lungo un colpo dato in anticipo resta "in attesa"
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
  queued: { aim: number; power: number; t: number } | null // colpo "in anticipo" che parte appena la palla è a portata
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
    return { id, name, char, team, bot, x: 0, z: 0, speed: 0, inX: 0, inY: 0, swingT: 0, cooldown: 0, queued: null }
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
      // Se la palla non è ancora a portata il colpo non si butta via: resta in attesa
      // e parte da solo appena la palla arriva (compensa ritardo del sensore e anticipo).
      if (!this.tryHit(p, aim, power)) p.queued = { aim, power, t: BUFFER_S }
    }
  }

  private tryHit(p: GPlayer, aim: number, power: number): boolean {
    if (this.phase !== 'rally' || this.lastHit === p.team) return false
    const b = this.ball
    const d = Math.hypot(b.x - p.x, b.z - p.z)
    if (d > (p.bot ? REACH : REACH_HUMAN) || b.y > 2.8) return false
    this.hit(p, aim, power)
    return true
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

      if (p.queued) {
        p.queued.t -= dt
        if (this.phase !== 'rally' || p.queued.t <= 0) p.queued = null
        else if (this.tryHit(p, p.queued.aim, p.queued.power)) {
          p.queued = null
          p.swingT = 0.35 // l'animazione parte nel momento in cui la palla viene colpita
        }
      }

      // Tutti i giocatori (umani e CPU) si muovono automaticamente verso la palla stile Wii Tennis;
      // gli umani restano responsabili dello swing al momento giusto.
      this.autoMove(p)

      const len = Math.hypot(p.inX, p.inY)
      const k = len > 1 ? 1 / len : 1
      // La velocità di corsa dipende dalle statistiche del personaggio (se la palla è troppo angolata non ci arriva)
      const moveFactor = p.bot ? 0.82 : 0.9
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

  // ── Corsa automatica verso la palla (stile Wii Tennis) ───
  private autoMove(p: GPlayer) {
    const b = this.ball
    const mates = this.teamPlayers(p.team)
    const idx = mates.findIndex((m) => m.id === p.id)

    // Posizione base di riposo (al centro in singolo, divisi sinistra/destra in doppio)
    const baseX = mates.length === 1 ? 0 : idx === 0 ? -1.9 : 1.9
    const baseZ = p.team === 'A' ? 7.6 : -7.6

    // Durante la battuta si resta fermi sulla riga di fondo
    if (this.phase === 'serve' && p.bot && p.id === this.serverId && this.timer > 1.4) {
      this.swing(p.id, rand(-0.7, 0.7), rand(0.5, 0.8))
    }

    let tx = baseX
    let tz = baseZ

    if (this.phase === 'rally' && this.lastHit !== p.team) {
      // Calcola dove atterrerà o passerà la palla
      let landX = b.x
      let landZ = b.z
      if (this.bounces === 0) {
        const t = (b.vy + Math.sqrt(b.vy * b.vy + 2 * G * Math.max(b.y - BALL_R, 0))) / G
        landX = b.x + b.vx * t
        landZ = b.z + b.vz * t
      }

      // In doppio (2v2), solo il compagno più vicino alla palla corre a prenderla
      let isChaser = true
      if (mates.length > 1) {
        const myDist = Math.hypot(landX - p.x, landZ - p.z)
        const otherMate = mates[1 - idx]
        const otherDist = Math.hypot(landX - otherMate.x, landZ - otherMate.z)
        isChaser = myDist <= otherDist
      }

      if (isChaser) {
        // Leggero scarto laterale per colpire di fianco come con una vera racchetta
        const sideOffset = p.x >= landX ? 0.55 : -0.55
        tx = clamp(landX + sideOffset, -COURT.halfW - 1.2, COURT.halfW + 1.2)
        tz = p.team === 'A' ? clamp(landZ + 0.4, 2.2, 10.2) : clamp(landZ - 0.4, -10.2, -2.2)
      }

      // Solo la CPU colpisce da sola; il giocatore umano usa il telefono come racchetta
      if (p.bot) {
        const mistake = Math.random() < 0.14
        const botAim = () => (mistake ? (Math.random() < 0.5 ? -1.4 : 1.4) : rand(-0.85, 0.85))
        const d = Math.hypot(b.x - p.x, b.z - p.z)
        if (d < 1.5 && b.y < 2.3 && p.cooldown <= 0 && this.bounces >= 1) {
          this.swing(p.id, botAim(), rand(0.5, 0.9))
        }
      }
    }

    const dx = tx - p.x
    const dz = tz - p.z
    // Zona morta di 12 cm per evitare micro-oscillazioni quando sei già sul punto giusto
    p.inX = Math.abs(dx) < 0.12 ? 0 : clamp(dx * 2.5, -1, 1)
    p.inY = Math.abs(dz) < 0.12 ? 0 : clamp(-dz * 2.5, -1, 1)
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