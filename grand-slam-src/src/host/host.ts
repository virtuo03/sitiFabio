import QRCode from 'qrcode'
import { getChar } from '../characters'
import { makeCode, openRoom, type PlayerInfo, type Roster, type RosterPlayer, type Team } from '../net'
import { Game } from './game'
import { View } from './render'
import { sound } from './sound'

const MAX_PLAYERS = 4

export function startHost(root: HTMLElement) {
  document.documentElement.style.fontSize = 'clamp(16px, 1.15vw, 30px)'
  const code = makeCode()
  const basePath = location.pathname.replace(/index\.html$/, '')
  const joinUrl = `${location.origin}${basePath}#/play/${code}`

  root.innerHTML = `
    <div id="stage"></div>
    <button id="muteBtn" class="chip" type="button" style="position:fixed;top:1.2rem;right:1.2rem;z-index:5;box-shadow:var(--shadow-hard)">🔊 Audio</button>
    <div id="hud" class="hidden">
      <div class="board">
        <div class="brow a"><span class="tn" id="nA"></span><b id="gA">0</b><b id="pA">0</b></div>
        <div class="brow b"><span class="tn" id="nB"></span><b id="gB">0</b><b id="pB">0</b></div>
        <div class="bleg"><span></span><span>game</span><span>punti</span></div>
      </div>
      <div id="banner" class="banner hidden"></div>
    </div>
    <div id="lobby" class="lobby">
      <div class="lobby-card">
        <h1 class="logo">Grand Slam<br />Party</h1>
        <p class="eyebrow">⚽ CALCIO TENNIS</p>
        <div class="lobby-main">
          <div class="qr-block">
            <canvas id="qr"></canvas>
            <p class="small">Inquadra con il telefono<br />oppure vai su <b>${location.host}${location.pathname}</b><br />e inserisci il codice</p>
            <div class="code" id="code">${code}</div>
          </div>
          <div class="roster">
            <h2>Giocatori</h2>
            <ul id="roster"></ul>
            <button id="startBtn" class="btn">Avvia partita</button>
            <p class="small" id="hint">Con un solo giocatore affronti la CPU.</p>
          </div>
        </div>
      </div>
    </div>`

  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>('#' + id)!
  const view = new View($('stage'))
  QRCode.toCanvas($('qr') as HTMLCanvasElement, joinUrl, {
    width: Math.max(220, Math.round(innerHeight * 0.3)),
    margin: 1,
    color: { dark: '#1b1440', light: '#f4f7ff' },
  })

  let phase: 'lobby' | 'playing' = 'lobby'
  let roster: RosterPlayer[] = []
  let game: Game | null = null

  const channel = openRoom(code, 'host')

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
  // ── Lobby e roster ───────────────────────────────────────
  function computeRoster(): RosterPlayer[] {
    const state = channel.presenceState() as Record<string, PlayerInfo[]>
    const list = Object.entries(state)
      .filter(([key]) => key !== 'host')
      .map(([, metas]) => metas[0])
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .slice(0, MAX_PLAYERS)
    return list.map((p, i) => ({ ...p, team: (i % 2 === 0 ? 'A' : 'B') as Team, leader: i === 0 }))
  }

  function sendRoster() {
    const payload: Roster = { phase, players: roster }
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
        li.innerHTML = `<span class="dot" style="background:${c.color}"></span><span>${escapeHtml(p.name)}</span><small>${c.name}</small>`
      } else {
        li.className = 'slot empty'
        li.textContent = 'In attesa…'
      }
      ul.appendChild(li)
    }
  }

  channel
    .on('presence', { event: 'sync' }, () => {
      if (phase === 'lobby') {
        roster = computeRoster()
        drawRoster()
      }
      sendRoster()
    })
    .on('broadcast', { event: 'move' }, ({ payload }) => game?.setInput(payload.id, payload.x, payload.y))
    .on('broadcast', { event: 'swing' }, ({ payload }) => game?.swing(payload.id, payload.aim, payload.power))
    .on('broadcast', { event: 'start' }, ({ payload }) => {
      if (phase === 'lobby' && roster[0]?.id === payload.id) start()
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') await channel.track({ host: true })
    })

  // ── Partita ──────────────────────────────────────────────
  function start() {
    void sound.init()
    phase = 'playing'
    view.clearPlayers()
    game = new Game(roster.map((p) => ({ id: p.id, name: p.name, character: p.character, team: p.team })))
    game.players.forEach((p) => view.addPlayer(p))
    game.onHit = (power) => sound.play('kick', 0.5 + power * 0.5)
    game.onBounce = () => sound.play('bounce', Math.min(1, Math.abs(game!.ball.vy) / 8))
    game.onPoint = (reason, gameWon) => {
      if (reason === 'Rete!') sound.play('net', 0.9)
      sound.play(gameWon ? 'win' : 'point', 0.85)
    }
    game.onChange = () => {
      drawHud()
      channel.send({ type: 'broadcast', event: 'state', payload: game!.stateMsg() })
    }
    $('lobby').classList.add('hidden')
    $('hud').classList.remove('hidden')
    drawHud()
    sendRoster()
  }

  function backToLobby() {
    phase = 'lobby'
    game = null
    view.clearPlayers()
    $('hud').classList.add('hidden')
    $('lobby').classList.remove('hidden')
    roster = computeRoster()
    drawRoster()
    sendRoster()
  }

  function drawHud() {
    if (!game) return
    const names = (t: Team) => game!.teamPlayers(t).map((p) => escapeHtml(p.name)).join(' & ')
    const [pa, pb] = game.scoreText()
    $('nA').textContent = ''
    $('nA').innerHTML = names('A')
    $('nB').innerHTML = names('B')
    $('gA').textContent = String(game.games.A)
    $('gB').textContent = String(game.games.B)
    $('pA').textContent = pa
    $('pB').textContent = pb
    $('hud').querySelector('.a')!.classList.toggle('serving', game.server === 'A')
    $('hud').querySelector('.b')!.classList.toggle('serving', game.server === 'B')
    const banner = $('banner')
    banner.textContent = game.message
    banner.classList.toggle('hidden', !game.message)
  }

  $('startBtn').addEventListener('click', () => phase === 'lobby' && roster.length > 0 && start())
  addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && phase === 'lobby' && roster.length > 0) start()
  })
  $('hint').textContent = 'Il primo giocatore può avviare dal telefono, oppure premi Invio / il pulsante sulla TV.'
  drawRoster()

  navigator.wakeLock?.request('screen').catch(() => { })

  // ── Loop ─────────────────────────────────────────────────
  let last = performance.now()
  const frame = (t: number) => {
    const dt = Math.min(0.05, (t - last) / 1000)
    last = t
    if (game && phase === 'playing') {
      game.update(dt)
      if (game.finished) backToLobby()
    }
    view.render(phase === 'playing' ? game : null, dt)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}