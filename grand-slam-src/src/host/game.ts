import type { Difficulty, ShotKind, StateMsg, Team } from '../net'
import { CHARACTERS, getChar, type CharacterDef } from '../characters'

export const COURT = { halfW: 4.1, halfL: 9, net: 0.95 }
const G = 12
const BALL_R = 0.12
const REACH = 1.8 // portata CPU (metri)
const REACH_HUMAN = 1.65 // portata umani: richiede più precisione
const BUFFER_S = 0.14 // finestra anticipo
const GAMES_TO_WIN = 3

// ── Colpi speciali & party factor ───────────────────────────
const SMASH_MIN_Y = 1.3 // palla più alta di così + buon tempismo = smash automatico
const SMASH_MIN_QUALITY = 0.62
const SUPER_COST = 1
const SLOWMO_SCALE = 0.3
const SLOWMO_TIME = 1.5 // secondi reali di slow-motion sul punto decisivo
const STAR_RADIUS = 1.15 // la stella si prende facendola rimbalzare qui vicino
const STAR_CHARGE = 0.5
const STAR_TTL = 8
const COMEBACK_CHARGE = 0.12 // bonus super a chi perde il punto
const FAST_BALL_REACH: Partial<Record<ShotKind, number>> = { super: 0.5, smash: 0.75 } // palla veloce: serve più precisione per prenderla
const FAST_BALL_BLUR: Partial<Record<ShotKind, number>> = { super: 2.6, smash: 1.7 } // la CPU la "legge" peggio
const NET_CLEARANCE = 1.2 // altezza del centro palla sulla rete per i colpi "garantiti" (rete = 0.95)
const NET_GUARD_MIN_QUALITY = 0.5 // sotto questo tempismo il colpo può ancora finire in rete

// ── Profili CPU ─────────────────────────────────────────────
export interface CpuProfile {
  mistake: number // probabilità di tiro sbagliato
  reaction: number // secondi in cui "legge" la palla prima di muoversi, dopo un colpo avversario
  perceive: number // errore (m) nella stima dell'atterraggio, cala man mano che la palla si avvicina
  speed: number // moltiplicatore velocità
  reach: number // moltiplicatore portata
  swingDist: number // distanza a cui colpisce (più bassa = tempismo migliore)
  power: [number, number]
  smartAim: number // probabilità di mirare lontano dagli avversari
  variety: number // probabilità di tentare pallonetto/smorzata
  superUse: number // probabilità di usare il super quando è carico
  starAim: number // probabilità di puntare alla stella
  fastRead: number // probabilità di "vedere partire" un super (lo smash usa la radice quadrata)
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
  speed: number // velocità istantanea (per le animazioni)
  inX: number
  inY: number
  swingT: number
  swingSide: number // 1 = dritto, -1 = rovescio
  cooldown: number
  charge: number // 0..1: a 1 il super tiro è pronto
  reactT: number // (CPU) tempo di reazione residuo
  jx: number // (CPU) errore di percezione sull'atterraggio
  jz: number
  queued: { aim: number; power: number; t: number; shot: ShotKind } | null // colpo in anticipo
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
const SHOT_REQUESTS: ShotKind[] = ['normal', 'lob', 'drop', 'super']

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
  lastKind: ShotKind = 'normal'
  lastPerfect = false
  winner: Team | null = null
  hitStop = 0 // micro-pausa sui colpi perfetti / speciali
  powerup: Powerup | null = null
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

  constructor(humans: HumanSeat[], cpu: Difficulty | Partial<Record<Team, Difficulty>> = 'normal') {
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

  /** Portata effettiva sulla palla in volo: super e smash sono troppo veloci per essere presi "da lontano". */
  private reachNow(p: GPlayer) {
    return this.reachOf(p) * (FAST_BALL_REACH[this.lastKind] ?? 1)
  }

  /** Scala del tempo per gli effetti visivi: <1 durante lo slow-motion del punto decisivo. */
  get timeScale() {
    return this.slowT > 0 ? SLOWMO_SCALE : 1
  }

  /** Squadra che con il prossimo punto vince la partita (match point), se c'è. */
  matchPoint(): Team | null {
    if (this.phase === 'ended') return null
    for (const t of ['A', 'B'] as Team[]) {
      if (this.games[t] >= GAMES_TO_WIN - 1 && this.points[t] >= 3 && this.points[t] > this.points[other(t)]) return t
    }
    return null
  }

  setInput(id: string, x: number, y: number) {
    const p = this.players.find((q) => q.id === id)
    if (!p || p.bot) return
    p.inX = clamp(x, -1, 1)
    p.inY = clamp(y, -1, 1)
  }

  swing(id: string, aim: number, power: number, shot: ShotKind = 'normal') {
    const p = this.players.find((q) => q.id === id)
    if (!p || p.cooldown > 0) return
    if (!SHOT_REQUESTS.includes(shot)) shot = 'normal' // il payload arriva dalla rete: mai fidarsi
    p.swingT = 0.35
    p.swingSide = aim < 0 ? 1 : -1
    p.cooldown = 0.55
    this.onSwing?.(p)

    if (this.phase === 'serve') {
      if (p.id !== this.serverId) return
      this.hit(p, aim, power, true, 'normal')
      this.phase = 'rally'
      this.onChange?.()
    } else if (this.phase === 'rally') {
      if (!this.tryHit(p, aim, power, shot)) {
        p.queued = { aim, power, t: BUFFER_S, shot }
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

  /** Tempo di volo minimo perché la palla passi la rete ad almeno `h` metri (y(t_rete) in forma chiusa). */
  private minFlightForNet(z0: number, tz: number, y0: number, h: number): number {
    if (z0 * tz >= 0) return 0 // non attraversa la rete
    const f = Math.abs(z0) / (Math.abs(z0) + Math.abs(tz)) // frazione del volo in cui incontra la rete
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

    // Che colpo è davvero? Il super richiede la barra piena; lo smash scatta da solo su palla alta.
    let kind: ShotKind = 'normal'
    if (!isServe) {
      if (req === 'super' && p.charge >= SUPER_COST) kind = 'super'
      else if (req === 'lob' || req === 'drop') kind = req
      else if (b.y >= SMASH_MIN_Y && timingQuality >= SMASH_MIN_QUALITY) kind = 'smash'
    }

    this.lastShotBy = p.id
    this.lastKind = kind
    this.lastPerfect = isPerfect
    if (isServe) {
      this.shotFeedback = 'Servizio!'
    } else if (kind === 'super') {
      this.shotFeedback = 'SUPER TIRO! 🔥'
      this.hitStop = 0.12
    } else if (kind === 'smash') {
      this.shotFeedback = isPerfect ? 'SMASH PERFETTO! 💥' : 'SMASH! 💥'
      this.hitStop = 0.07
    } else if (kind === 'lob') {
      this.shotFeedback = isPerfect ? 'Pallonetto perfetto! 🌈' : 'Pallonetto 🌈'
      if (isPerfect) this.hitStop = 0.04
    } else if (kind === 'drop') {
      this.shotFeedback = isPerfect ? 'Smorzata perfetta! 🪶' : 'Smorzata 🪶'
      if (isPerfect) this.hitStop = 0.04
    } else if (isPerfect) {
      this.shotFeedback = 'PERFETTO! ⚡'
      this.hitStop = 0.04
    } else if (timingQuality >= 0.65) {
      this.shotFeedback = 'Buon tiro!'
    } else {
      this.shotFeedback = 'Fuori tempo! ⚠️'
    }

    // Carica del super: i colpi ben tempistati la riempiono, il super la svuota.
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
        // alto e profondo: tempo per rientrare, ma lascia una palla alta da schiacciare
        const e = err * 0.7
        tx = aimc * 3.2 + rand(-e, e) * 1.6
        tz = dir * (6.0 + pwc * 1.5 + rand(-e, e) * 1.2)
        T = 1.5 + pwc * 0.2
        break
      }
      case 'drop': {
        // morbida e cortissima oltre la rete
        const e = err * 0.8
        tx = aimc * 2.6 + rand(-e, e) * 1.4
        tz = dir * (1.1 + pwc * 0.9 + rand(-e, e) * 0.7)
        T = 1.05
        break
      }
      case 'smash': {
        // veloce e angolata: l'errore è minore del normale perché il tempismo era buono
        const e = err * 0.85
        tx = aimc * 3.8 + rand(-e, e) * 1.6
        tz = dir * (5.0 + pwc * 3.3 + rand(-e, e) * 1.2)
        T = 0.52
        break
      }
      case 'super': {
        // nessun errore: va dove miri, a velocità folle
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

    // Un colpo ben tempistato (e ogni colpo speciale) deve superare la rete: se serve, l'arco si alza.
    // Solo il contatto "fuori tempo" può ancora finire sul nastro: è la penalità, non una sfortuna della fisica.
    // Si usa l'altezza reale della palla: il minimo di 0.35 m basta a mandare in rete i tiri forti colpiti a terra.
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

  /** Dopo un colpo avversario la CPU "vede" la palla con un po' di ritardo e la stima con un po' di errore. */
  private alertBots(team: Team, kind: ShotKind) {
    const blur = FAST_BALL_BLUR[kind] ?? 1
    for (const p of this.teamPlayers(team)) {
      if (!p.cpu) continue
      p.reactT = p.cpu.reaction * rand(0.8, 1.3)
      p.jx = rand(-1, 1) * p.cpu.perceive * blur
      p.jz = rand(-1, 1) * p.cpu.perceive * blur
      if (kind === 'super' || kind === 'smash') {
        // palla di fuoco: a seconda del livello la CPU la vede partire oppure arriva tardi
        const read = kind === 'super' ? p.cpu.fastRead : Math.sqrt(p.cpu.fastRead)
        if (Math.random() > read) p.reactT = 0.9
      } else if (kind === 'drop') {
        p.reactT *= 2.5 // la smorzata la coglie di sorpresa
      } else if (kind === 'lob') {
        p.reactT *= 1.4 // palla sopra la testa: parte in ritardo
      }
    }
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
    this.postPointBounces = 0
    this.powerup = null
    // chi perde il punto recupera un po' di super: tiene viva la partita
    for (const q of this.teamPlayers(other(team))) q.charge = Math.min(1, q.charge + COMEBACK_CHARGE)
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
        this.slowT = SLOWMO_TIME // il momento decisivo, al rallentatore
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

  private spawnStar() {
    const side = Math.random() < 0.5 ? -1 : 1
    this.powerup = { x: rand(-3.2, 3.2), z: side * rand(2.4, 7.4), ttl: STAR_TTL }
  }

  private collectStar() {
    const pu = this.powerup
    if (!pu) return
    const shooter = this.players.find((q) => q.id === this.lastShotBy)
    if (shooter) shooter.charge = Math.min(1, shooter.charge + STAR_CHARGE)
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

      this.autoMove(p)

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

  /** Il primo rimbalzo dipende dal colpo: la smorzata "muore", il pallonetto scappa in avanti. */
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

  /** Cosa tira la CPU: mira, potenza e tipo di colpo dipendono dal livello. */
  private botShot(p: GPlayer, cpu: CpuProfile): { aim: number; power: number; shot: ShotKind } {
    const dir = p.team === 'A' ? -1 : 1
    const foes = this.teamPlayers(other(p.team))
    let aim = rand(-0.9, 0.9)
    let power = rand(cpu.power[0], cpu.power[1])
    let shot: ShotKind = 'normal'

    // mira lontano dagli avversari
    if (Math.random() < cpu.smartAim) {
      const fx = foes.reduce((s, f) => s + f.x, 0) / foes.length
      const side = fx > 0.4 ? -1 : fx < -0.4 ? 1 : Math.random() < 0.5 ? -1 : 1
      aim = side * rand(0.55, 1.0)
    }

    // punta alla stella se è nella metà campo dove sta per rimbalzare il colpo
    const pu = this.powerup
    if (pu && pu.z * dir > 0 && Math.random() < cpu.starAim) {
      aim = clamp(pu.x / 3.6, -1.2, 1.2)
      power = clamp((Math.abs(pu.z) - 2.6) / 5.8, 0.3, 1)
    }

    if (p.charge >= SUPER_COST && Math.random() < cpu.superUse) {
      shot = 'super'
    } else if (Math.random() < cpu.variety) {
      // avversari lontani dalla rete → smorzata, altrimenti pallonetto
      shot = foes.every((f) => Math.abs(f.z) > 5.5) ? 'drop' : 'lob'
    }

    if (Math.random() < cpu.mistake) {
      aim = Math.random() < 0.5 ? -1.4 : 1.4
      shot = 'normal'
    }
    return { aim, power, shot }
  }

  private autoMove(p: GPlayer) {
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

      // la CPU stima l'atterraggio con un errore che si riduce mentre la palla si avvicina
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
        const sideOffset = p.x >= landX ? 0.55 : -0.55
        tx = clamp(landX + sideOffset, -COURT.halfW - 1.2, COURT.halfW + 1.2)
        tz = p.team === 'A' ? clamp(landZ + 0.4, 2.2, 10.2) : clamp(landZ - 0.4, -10.2, -2.2)
      }

      // reazione umana: finché sta "leggendo" la palla resta dov'è
      if (cpu && p.reactT > 0) {
        tx = p.x
        tz = p.z
      }

      if (cpu) {
        const d = Math.hypot(b.x - p.x, b.z - p.z)
        const closing = (b.x - p.x) * b.vx + (b.z - p.z) * b.vz < 0 // la palla sta venendo verso di lei
        const canVolley = Math.abs(p.z) < 4.5 && b.y < 1.9
        const reachNow = this.reachNow(p) - 0.05
        const inWindow = d < Math.min(cpu.swingDist, reachNow) || (!closing && d < reachNow) // ultima occasione: la palla si allontana
        if (inWindow && b.y < 2.2 && p.cooldown <= 0 && p.reactT <= 0 && (this.bounces >= 1 || canVolley)) {
          const s = this.botShot(p, cpu)
          this.swing(p.id, s.aim, s.power, s.shot)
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