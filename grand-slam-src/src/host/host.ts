import QRCode from 'qrcode'
import { getChar } from '../characters'
import {
  CPU_LEVELS,
  MATCH_LENGTHS,
  STADIUMS,
  makeCode,
  openRoom,
  type Difficulty,
  type MatchLength,
  type PlayerInfo,
  type Roster,
  type RosterPlayer,
  type ShotKind,
  type StadiumId,
  type Team,
} from '../net'
import { Game } from './game'
import { View, preloadCharacters } from './render'
import { sound } from './sound'

const MAX_PLAYERS = 4
const MAX_SIM_STEP = 1 / 120

const TUTORIAL_SLIDES = [
  {
    id: 'normal',
    badge: '1 / 4 · TIRO BASE',
    title: 'SWING ORIZZONTALE',
    desc: 'Impugna il telefono piatto verso la TV e muovi il polso a destra o sinistra per mirare.',
    icon: '📱↔️',
  },
  {
    id: 'lob',
    badge: '2 / 4 · PALLONETTO',
    title: 'COLPO A CUCCHIAIO',
    desc: 'Alza la punta del telefono verso il soffitto dal basso verso l’alto per scavalcare l’avversario.',
    icon: '📱⤴️',
  },
  {
    id: 'drop',
    badge: '3 / 4 · SMORZATA',
    title: 'TOCCO MORBIDO',
    desc: 'Fai un movimento corto e leggero senza slancio per far morire la palla sotto rete.',
    icon: '📱🪶',
  },
  {
    id: 'super',
    badge: '4 / 4 · SUPER TIRO',
    title: 'CARICA AL 100% E SPACCA',
    desc: 'Quando la barra è piena, fai uno swing esplosivo per lanciare la palla infuocata!',
    icon: '📱🔥',
  },
]

export function startHost(root: HTMLElement) {
  const code = makeCode()
  const basePath = location.pathname.replace(/index\.html$/, '')
  const joinUrl = `${location.origin}${basePath}#/play/${code}`

  root.innerHTML = `
    <div id="stage"></div>
    <div class="top-right-controls">
      <button id="muteBtn" class="chip" type="button">🔊 Audio</button>
      <div id="lobbySettings" class="lobby-settings-box">
        <div class="settings-title">⚙️ Impostazioni</div>
        <div class="cpu-pick" id="stadiumPick" role="group" aria-label="Stadio">
          <span>Stadio</span>
          ${STADIUMS.map((s) => `<button type="button" data-stadium="${s.id}">${s.label}</button>`).join('')}
        </div>
        <div class="cpu-pick" id="cpuPick" role="group" aria-label="Difficoltà CPU">
          <span>CPU</span>
          ${CPU_LEVELS.map((l) => `<button type="button" data-level="${l.id}">${l.label}</button>`).join('')}
        </div>
        <div class="cpu-pick" id="lenPick" role="group" aria-label="Durata partita">
          <span>Durata</span>
          ${MATCH_LENGTHS.map((m) => `<button type="button" data-length="${m.id}" title="${m.desc}">${m.label}<small>${m.desc}</small></button>`).join('')}
        </div>
      </div>
    </div>
    <div id="hud" class="hidden">
      <div id="splitOverlay" class="split-overlay hidden">
        <div class="split-divider"></div>
        <div class="split-tag team-a">SQUADRA BLU</div>
        <div class="split-tag team-b">SQUADRA ROSSA</div>
      </div>
      <div class="board">
        <div class="brow a"><span class="tn" id="nA"></span><b id="gA">0</b><b id="pA">0</b></div>
        <div class="brow b"><span class="tn" id="nB"></span><b id="gB">0</b><b id="pB">0</b></div>
        <div class="bleg"><span></span><span id="legCol1">game</span><span id="legCol2">punti</span></div>
        <div class="sups" id="sups"></div>
      </div>
      <div id="mpTag" class="mp-tag hidden">MATCH POINT</div>
      <div id="shotCallout" class="shot-callout hidden"></div>
      <div id="banner" class="banner hidden"></div>
      <div id="summaryOverlay" class="summary-overlay hidden"></div>
    </div>
    <div id="lobby" class="lobby">
      <div class="lobby-card">
        <div class="lobby-header">
          <div>
            <div class="eyebrow">⚽ Sala d'attesa</div>
            <h1 class="logo small-logo">U<span>GOAL</span></h1>
          </div>
          <p class="small">Vai su <b>${location.host}${basePath}</b> dal telefono</p>
        </div>
        <div class="lobby-main">
          <div class="qr-block">
            <div class="qr-wrap"><canvas id="qr"></canvas></div>
            <p class="small">Inquadra per entrare subito</p>
            <div class="code-pill">
              <span>Codice stanza</span>
              <div class="code" id="code">${code}</div>
            </div>
          </div>

          <div class="roster">
            <h2>Giocatori in campo</h2>
            <ul id="roster"></ul>
          </div>

          <div class="lobby-action-col">
            <!-- Box Tutorial Visivo Animato -->
            <div class="tut-card" id="tutCard">
              <div class="tut-top">
                <span class="tut-badge" id="tutBadge">1 / 4 · TIRO BASE</span>
                <div class="tut-dots" id="tutDots">
                  ${TUTORIAL_SLIDES.map((_, i) => `<button type="button" class="tut-dot${i === 0 ? ' active' : ''}" data-idx="${i}" aria-label="Mossa ${i + 1}"></button>`).join('')}
                </div>
              </div>
              <div class="tut-stage">
                <div class="tut-phone anim-normal" id="tutPhone">
                  <div class="tut-screen"></div>
                </div>
                <div class="tut-ball" id="tutBall">⚽</div>
              </div>
              <h3 class="tut-title" id="tutTitle">SWING ORIZZONTALE</h3>
              <p class="tut-desc" id="tutDesc">Impugna il telefono piatto verso la TV e muovi il polso a destra o sinistra per mirare.</p>
            </div>

            <div class="lobby-start-box">
              <button id="startBtn" class="btn full">Avvia partita</button>
              <p class="small" id="hint">Con un solo giocatore affronti la CPU.</p>
            </div>
          </div>
        </div>
      </div>
    </div>`

  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>('#' + id)!

  const savedStadium = localStorage.getItem('gs-stadium')
  let stadium: StadiumId = STADIUMS.some((s) => s.id === savedStadium) ? (savedStadium as StadiumId) : 'arena'
  const savedCpu = localStorage.getItem('gs-cpu')
  let cpu: Difficulty = CPU_LEVELS.some((l) => l.id === savedCpu) ? (savedCpu as Difficulty) : 'normal'
  const savedLen = localStorage.getItem('gs-length')
  let matchLength: MatchLength = MATCH_LENGTHS.some((m) => m.id === savedLen) ? (savedLen as MatchLength) : 'standard'

  const view = new View($('stage'), stadium)
  const loading = createLoadingOverlay()
  void preloadCharacters((f) => loading.set(f)).finally(() => loading.done())
  QRCode.toCanvas($('qr') as HTMLCanvasElement, joinUrl, {
    width: 200,
    margin: 1,
    color: { dark: '#111111', light: '#ffffff' },
  })

  // ── Carousel Tutorial Lobby (ciclo automatico 3.5s) ─────
  let tutIndex = 0
  const renderTutorial = (idx: number) => {
    tutIndex = (idx + TUTORIAL_SLIDES.length) % TUTORIAL_SLIDES.length
    const s = TUTORIAL_SLIDES[tutIndex]
    $('tutBadge').textContent = s.badge
    $('tutTitle').textContent = s.title
    $('tutDesc').textContent = s.desc
    const phone = $('tutPhone')
    phone.className = `tut-phone anim-${s.id}`
    const ball = $('tutBall')
    ball.className = `tut-ball ball-${s.id}`
    root.querySelectorAll<HTMLElement>('.tut-dot').forEach((d, i) => d.classList.toggle('active', i === tutIndex))
  }

  root.querySelectorAll<HTMLElement>('.tut-dot').forEach((d) =>
    d.addEventListener('click', () => renderTutorial(Number(d.dataset.idx ?? 0))),
  )
  setInterval(() => {
    if (phase === 'lobby') renderTutorial(tutIndex + 1)
  }, 3500)

  const muteBtn = $('muteBtn')
  const syncMuteLabel = () => {
    muteBtn.textContent = sound.muted ? '🔇 Muto' : '🔊 Audio'
  }
  syncMuteLabel()
  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    void sound.init()
    sound.toggleMute()
    syncMuteLabel()
  })

  const unlockAndPlayMusic = () => {
    void sound.init()
    sound.startMusic()
  }
  addEventListener('pointerdown', unlockAndPlayMusic, { once: true })
  addEventListener('keydown', unlockAndPlayMusic, { once: true })

  let phase: 'lobby' | 'playing' = 'lobby'
  let roster: RosterPlayer[] = []
  const teamOverrides = new Map<string, Team>()
  let game: Game | null = null
  let summaryShown = false

  const channel = openRoom(code, 'host')

  function computeRoster(): RosterPlayer[] {
    const state = channel.presenceState() as Record<string, PlayerInfo[]>
    const list = Object.entries(state)
      .filter(([key]) => key !== 'host')
      .map(([, metas]) => metas[0])
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .slice(0, MAX_PLAYERS)

    const presentIds = new Set(list.map((p) => p.id))
    for (const key of teamOverrides.keys()) {
      if (!presentIds.has(key)) teamOverrides.delete(key)
    }

    let countA = 0
    let countB = 0
    return list.map((p, i) => {
      const preferred = teamOverrides.get(p.id)
      let team: Team
      if (preferred === 'A' && countA < 2) team = 'A'
      else if (preferred === 'B' && countB < 2) team = 'B'
      else team = countA <= countB ? 'A' : 'B'

      if (team === 'A') countA++
      else countB++

      return {
        ...p,
        team,
        leader: i === 0,
      }
    })
  }

  function sendRoster() {
    const payload: Roster = { phase, players: roster, cpu, length: matchLength, stadium }
    channel.send({ type: 'broadcast', event: 'roster', payload })
    if (game) channel.send({ type: 'broadcast', event: 'state', payload: game.stateMsg() })
  }

  function drawRoster() {
    const ul = $('roster')
    ul.innerHTML = ''
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = roster[i]
      const li = document.createElement('li')
      if (p) {
        const c = getChar(p.character)
        li.className = `slot team-${p.team}`
        li.innerHTML = `<span class="dot" style="background:${c.color}"></span><b>${escapeHtml(p.name)}</b><small>${c.name}</small><span class="tag">${p.team === 'A' ? 'BLU' : 'ROSSO'}</span>`
      } else {
        li.className = 'slot empty'
        li.textContent = `Slot ${i + 1} · In attesa…`
      }
      ul.appendChild(li)
    }
    if (phase === 'lobby') view.syncLobbyPlayers(roster)
  }

  channel
    .on('presence', { event: 'sync' }, () => {
      if (phase === 'lobby') {
        roster = computeRoster()
        drawRoster()
      }
      sendRoster()
    })
    .on('broadcast', { event: 'swing' }, ({ payload }) => game?.swing(payload.id, payload.aim, payload.power, payload.shot as ShotKind))
    .on('broadcast', { event: 'switchTeam' }, ({ payload }) => {
      if (phase !== 'lobby') return
      const me = roster.find((p) => p.id === payload.id)
      if (!me) return
      const target: Team = me.team === 'A' ? 'B' : 'A'
      const targetCount = roster.filter((p) => p.team === target).length
      if (targetCount >= 2) return
      teamOverrides.set(me.id, target)
      roster = computeRoster()
      drawRoster()
      sendRoster()
    })
    .on('broadcast', { event: 'juggle' }, ({ payload }) => {
      if (phase !== 'lobby') return
      const me = roster.find((p) => p.id === payload.id)
      if (!me) return
      sound.play('kick', 0.55)
      view.triggerLobbyJuggle(me.id, me.team)
    })
    .on('broadcast', { event: 'stadium' }, ({ payload }) => {
      if (phase === 'lobby' && roster[0]?.id === payload.id) setStadium(payload.stadium)
    })
    .on('broadcast', { event: 'cpu' }, ({ payload }) => {
      if (phase === 'lobby' && roster[0]?.id === payload.id) setCpu(payload.level)
    })
    .on('broadcast', { event: 'length' }, ({ payload }) => {
      if (phase === 'lobby' && roster[0]?.id === payload.id) setLength(payload.length)
    })
    .on('broadcast', { event: 'start' }, ({ payload }) => {
      if (phase === 'lobby' && roster[0]?.id === payload.id) start()
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') await channel.track({ host: true })
    })

  function drawOptions() {
    root.querySelectorAll<HTMLElement>('#stadiumPick button').forEach((b) => b.classList.toggle('sel', b.dataset.stadium === stadium))
    root.querySelectorAll<HTMLElement>('#cpuPick button').forEach((b) => b.classList.toggle('sel', b.dataset.level === cpu))
    root.querySelectorAll<HTMLElement>('#lenPick button').forEach((b) => b.classList.toggle('sel', b.dataset.length === matchLength))
  }

  function setStadium(id: StadiumId) {
    if (!STADIUMS.some((s) => s.id === id) || id === stadium) return
    stadium = id
    localStorage.setItem('gs-stadium', stadium)
    view.setStadium(stadium)
    drawOptions()
    sendRoster()
  }

  function setCpu(level: Difficulty) {
    if (!CPU_LEVELS.some((l) => l.id === level) || level === cpu) return
    cpu = level
    localStorage.setItem('gs-cpu', cpu)
    drawOptions()
    sendRoster()
  }

  function setLength(len: MatchLength) {
    if (!MATCH_LENGTHS.some((m) => m.id === len) || len === matchLength) return
    matchLength = len
    localStorage.setItem('gs-length', matchLength)
    drawOptions()
    sendRoster()
  }

  root.querySelectorAll<HTMLElement>('#stadiumPick button').forEach((b) =>
    b.addEventListener('click', () => setStadium(b.dataset.stadium as StadiumId)),
  )
  root.querySelectorAll<HTMLElement>('#cpuPick button').forEach((b) =>
    b.addEventListener('click', () => setCpu(b.dataset.level as Difficulty)),
  )
  root.querySelectorAll<HTMLElement>('#lenPick button').forEach((b) =>
    b.addEventListener('click', () => setLength(b.dataset.length as MatchLength)),
  )
  drawOptions()

  let shotCalloutTimer: number | null = null

  function showShotCallout(playerName: string, feedback: string, team: Team, kind: ShotKind) {
    if (!feedback) return
    const el = $('shotCallout')
    el.className = `shot-callout team-${team} kind-${kind}`
    el.innerHTML = `<span class="sc-who">${escapeHtml(playerName)}</span><span class="sc-shot">${escapeHtml(feedback)}</span>`
    el.style.animation = 'none'
    void el.offsetWidth
    el.style.animation = ''

    if (shotCalloutTimer !== null) clearTimeout(shotCalloutTimer)
    shotCalloutTimer = window.setTimeout(() => {
      el.classList.add('hidden')
    }, 1450)
  }

  function showMatchSummary(g: Game) {
    if (summaryShown) return
    summaryShown = true
    const winTeam = g.winner ?? 'A'
    const winNames = g
      .teamPlayers(winTeam)
      .map((p) => escapeHtml(p.name))
      .join(' & ')
    const blueNames = g
      .teamPlayers('A')
      .map((p) => escapeHtml(p.name))
      .join(' & ')
    const redNames = g
      .teamPlayers('B')
      .map((p) => escapeHtml(p.name))
      .join(' & ')
    const lenLabel = MATCH_LENGTHS.find((m) => m.id === g.matchLength)?.label ?? 'Standard'

    const overlay = $('summaryOverlay')
    overlay.innerHTML = `
      <div class="summary-card win-${winTeam}">
        <div class="eyebrow">🏆 Fine Partita · ${lenLabel}</div>
        <h2 class="summary-winner">Vince ${winNames}!</h2>
        <div class="summary-score">
          <div class="sum-team a"><span>${blueNames}</span><b>${g.games.A}</b></div>
          <span class="sum-vs">GAME</span>
          <div class="sum-team b"><b>${g.games.B}</b><span>${redNames}</span></div>
        </div>
        <div class="summary-grid">
          <div class="stat-row">
            <b>${g.stats.winners.A}</b>
            <span>🎯 Punti vinti</span>
            <b>${g.stats.winners.B}</b>
          </div>
          <div class="stat-row">
            <b>${g.stats.perfects.A}</b>
            <span>⚡ Tiri Perfetti</span>
            <b>${g.stats.perfects.B}</b>
          </div>
          <div class="stat-row">
            <b>${g.stats.supers.A}</b>
            <span>🔥 Super Tiri usati</span>
            <b>${g.stats.supers.B}</b>
          </div>
          <div class="stat-row">
            <b>${g.stats.stars.A}</b>
            <span>⭐ Stelle raccolte</span>
            <b>${g.stats.stars.B}</b>
          </div>
        </div>
        <div class="summary-highlight">
          🔥 Scambio più lungo: <b>${g.stats.longestRally} colpi</b> · Scambi totali: <b>${g.stats.totalHits}</b>
        </div>
        <div class="summary-timer">
          <span>Ritorno in sala d'attesa…</span>
          <div class="summary-bar"><u></u></div>
        </div>
      </div>`
    overlay.classList.remove('hidden')
  }

  function start() {
    void sound.init()
    sound.startMusic()
    phase = 'playing'
    summaryShown = false
    $('summaryOverlay').classList.add('hidden')
    view.clearPlayers()
    game = new Game(
      roster.map((p) => ({ id: p.id, name: p.name, character: p.character, team: p.team })),
      cpu,
      matchLength,
    )
    game.players.forEach((p) => view.addPlayer(p))
    $('hud').classList.toggle('split-screen', game.splitScreen)
    $('splitOverlay').classList.toggle('hidden', !game.splitScreen)
    sound.play('whistle', 0.8)
    let prevPhase: Game['phase'] = 'serve'
    let prevMatchPoint: ReturnType<Game['matchPoint']> = null
    game.onSwing = () => sound.play('kick', 0.9)
    game.onHit = (ev) => {
      const hitter = game?.players.find((p) => p.id === game?.lastShotBy)
      if (hitter && game?.shotFeedback) {
        showShotCallout(hitter.name, game.shotFeedback, ev.team, ev.kind)
      }

      if (ev.kind === 'super') {
        sound.play('super', 1)
        view.triggerShake(0.55, 0.2)
        view.spawnParticles(ev.x, ev.y, ev.z, 0xff7a1a, 26, 8)
        view.spawnParticles(ev.x, ev.y, ev.z, 0xffe047, 14, 5)
      } else if (ev.kind === 'smash') {
        sound.play('smash', 1)
        view.triggerShake(0.4, 0.18)
        view.spawnParticles(ev.x, ev.y, ev.z, 0xff6b57, 20, 7)
      } else if (ev.perfect) {
        view.triggerShake(0.32, 0.18)
        view.spawnParticles(ev.x, ev.y, ev.z, 0xffc94d, 18, 6.2)
      } else {
        view.spawnParticles(ev.x, ev.y, ev.z, 0xffffff, 8, 3.4)
      }
    }
    game.onStar = (x, z) => {
      sound.play('star', 0.9)
      view.spawnParticles(x, 0.3, z, 0xffe047, 22, 5)
    }
    game.onBounce = (x, z, speed) => {
      sound.play('bounce', 0.65)
      view.spawnParticles(x, 0.08, z, 0xffffff, speed > 6 ? 10 : 5, 2.8)
    }
    game.onChange = () => {
      const g = game
      if (g && g.phase === 'serve' && prevPhase !== 'serve') sound.play('whistle', 0.7)
      if (g) {
        const mp = g.matchPoint()
        if (mp && mp !== prevMatchPoint) {
          setTimeout(() => {
            if (game === g && g.phase !== 'ended') sound.play('matchpoint', 1)
          }, 900)
        }
        prevMatchPoint = mp
        prevPhase = g.phase
      }
      if (game?.phase === 'point') {
        const fault = game.message.startsWith('Rete!')
        sound.play(fault ? 'net' : 'point', 0.85)
        if (!fault) sound.play('crowd', 0.6)
      } else if (game?.phase === 'ended') {
        sound.play('win', 1)
        sound.play('whistle', 0.9)
        sound.play('crowd', 1)
        const endedGame = game
        setTimeout(() => {
          if (phase === 'playing' && game === endedGame) showMatchSummary(endedGame)
        }, 1600)
      }
      drawHud()
      channel.send({ type: 'broadcast', event: 'state', payload: game!.stateMsg() })
    }
    $('lobby').classList.add('hidden')
    $('lobbySettings').classList.add('hidden')
    $('hud').classList.remove('hidden')
    drawHud()
    sendRoster()
  }

  function backToLobby() {
    phase = 'lobby'
    game = null
    summaryShown = false
    view.clearPlayers()
    if (shotCalloutTimer !== null) clearTimeout(shotCalloutTimer)
    $('shotCallout').classList.add('hidden')
    $('summaryOverlay').classList.add('hidden')
    $('hud').classList.add('hidden')
    $('hud').classList.remove('split-screen')
    $('splitOverlay').classList.add('hidden')
    $('lobby').classList.remove('hidden')
    $('lobbySettings').classList.remove('hidden')
    roster = computeRoster()
    drawRoster()
    sendRoster()
  }

  function drawHud() {
    if (!game) return
    const names = (t: Team) => game!.teamPlayers(t).map((p) => escapeHtml(p.name)).join(' & ')
    const [pa, pb] = game.scoreText()
    $('nA').innerHTML = names('A')
    $('nB').innerHTML = names('B')
    $('gA').textContent = String(game.games.A)
    $('gB').textContent = String(game.games.B)
    $('pA').textContent = pa
    $('pB').textContent = pb
    $('legCol2').textContent = game.matchLength === 'blitz' ? 'tie-break' : 'punti'
    $('hud').querySelector('.a')!.classList.toggle('serving', game.server === 'A')
    $('hud').querySelector('.b')!.classList.toggle('serving', game.server === 'B')
    $('sups').innerHTML = game.players
      .map((p) => {
        const c = Math.round(Math.min(1, p.charge) * 100)
        const ready = c >= 100
        return `
          <div class="sup ${p.team === 'A' ? 'a' : 'b'}${ready ? ' ready' : ''}">
            <div class="sup-top">
              <em>${escapeHtml(p.name)}</em>
              <span class="sup-pct">${ready ? '🔥 SUPER PRONTO!' : `${c}%`}</span>
            </div>
            <i><u style="width:${c}%"></u></i>
          </div>`
      })
      .join('')
    $('mpTag').classList.toggle('hidden', game.matchPoint() === null)
    const banner = $('banner')
    const hideBanner = game.phase === 'ended' && summaryShown
    banner.textContent = game.message
    banner.classList.toggle('hidden', !game.message || hideBanner)
  }

  $('startBtn').addEventListener('click', () => phase === 'lobby' && roster.length > 0 && start())
  addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && phase === 'lobby' && roster.length > 0) start()
  })
  $('hint').textContent = 'Il primo giocatore può avviare dal telefono, oppure premi Invio / il pulsante sulla TV.'
  drawRoster()

  navigator.wakeLock?.request('screen').catch(() => {})

  const hudEl = $('hud')
  let last = performance.now()
  const frame = (t: number) => {
    const dt = Math.min(0.05, (t - last) / 1000)
    last = t
    if (game && phase === 'playing') {
      const steps = Math.max(1, Math.ceil(dt / MAX_SIM_STEP - 1e-6))
      const h = dt / steps
      for (let i = 0; i < steps && !game.finished; i++) game.update(h)
      if (game.finished) backToLobby()
    }
    const slow = phase === 'playing' && game ? game.timeScale : 1
    hudEl.classList.toggle('slowmo', slow < 1)
    view.render(phase === 'playing' ? game : null, dt * slow, dt)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

/** Schermata di caricamento dei personaggi (stili inline, indipendente dai file CSS). */
function createLoadingOverlay() {
  if (!document.getElementById('ugoal-loading-style')) {
    const st = document.createElement('style')
    st.id = 'ugoal-loading-style'
    st.textContent = `
      .ugoal-loading{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;
        background:#00B4EB;transition:opacity .3s ease}
      .ugoal-loading.out{opacity:0;pointer-events:none}
      .ugoal-loading-card{background:#fff;border:4px solid #000;box-shadow:8px 8px 0 #000;padding:28px 36px;
        width:min(420px,86vw);text-align:center;font-family:'Unbounded','Nunito',system-ui,sans-serif}
      .ugoal-loading-title{font-size:34px;font-weight:800;letter-spacing:.02em;color:#000}
      .ugoal-loading-sub{margin:6px 0 18px;font-size:13px;font-weight:700;color:#000}
      .ugoal-loading-bar{height:24px;border:4px solid #000;background:#fff;overflow:hidden}
      .ugoal-loading-bar i{display:block;height:100%;width:0%;background:#7A28CB;border-right:4px solid #000;
        transition:width .25s ease}
      .ugoal-loading-pct{margin-top:10px;font-size:13px;font-weight:800;color:#000}`
    document.head.appendChild(st)
  }
  const el = document.createElement('div')
  el.className = 'ugoal-loading'
  el.innerHTML = `<div class="ugoal-loading-card">
    <div class="ugoal-loading-title">UGOAL</div>
    <div class="ugoal-loading-sub">Caricamento personaggi…</div>
    <div class="ugoal-loading-bar"><i></i></div>
    <div class="ugoal-loading-pct">0%</div>
  </div>`
  document.body.appendChild(el)
  const bar = el.querySelector<HTMLElement>('.ugoal-loading-bar i')!
  const pct = el.querySelector<HTMLElement>('.ugoal-loading-pct')!
  let value = 0
  const set = (f: number) => {
    value = Math.max(value, Math.min(1, f))
    bar.style.width = `${Math.round(value * 100)}%`
    pct.textContent = `${Math.round(value * 100)}%`
  }
  const done = () => {
    set(1)
    setTimeout(() => {
      el.classList.add('out')
      setTimeout(() => el.remove(), 350)
    }, 250)
  }
  return { set, done }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}