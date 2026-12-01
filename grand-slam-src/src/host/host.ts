import QRCode from 'qrcode'
import { getChar } from '../characters'
import { CPU_LEVELS, makeCode, openRoom, type Difficulty, type PlayerInfo, type Roster, type RosterPlayer, type ShotKind, type Team } from '../net'
import { Game } from './game'
import { View } from './render'
import { sound } from './sound'

const MAX_PLAYERS = 4

export function startHost(root: HTMLElement) {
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
        <div class="sups" id="sups"></div>
      </div>
      <div id="mpTag" class="mp-tag hidden">MATCH POINT</div>
      <div id="shotCallout" class="shot-callout hidden"></div>
      <div id="banner" class="banner hidden"></div>
    </div>
    <div id="lobby" class="lobby">
      <div class="lobby-card">
        <div class="lobby-header">
          <div>
            <div class="eyebrow">🎾 Sala d'attesa</div>
            <h1 class="logo small-logo">Grand Slam <span>Party</span></h1>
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
            <div class="cpu-pick" id="cpuPick" role="group" aria-label="Difficoltà CPU">
              <span>CPU</span>
              ${CPU_LEVELS.map((l) => `<button type="button" data-level="${l.id}">${l.label}</button>`).join('')}
            </div>
            <button id="startBtn" class="btn full">Avvia partita</button>
            <p class="small" id="hint">Con un solo giocatore affronti la CPU.</p>
          </div>
        </div>
      </div>
    </div>`

  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>('#' + id)!

  const view = new View($('stage'))
  QRCode.toCanvas($('qr') as HTMLCanvasElement, joinUrl, {
    width: 220,
    margin: 1,
    color: { dark: '#111111', light: '#ffffff' },
  })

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

  const savedCpu = localStorage.getItem('gs-cpu')
  let cpu: Difficulty = CPU_LEVELS.some((l) => l.id === savedCpu) ? (savedCpu as Difficulty) : 'normal'
  let phase: 'lobby' | 'playing' = 'lobby'
  let roster: RosterPlayer[] = []
  let game: Game | null = null

  const channel = openRoom(code, 'host')

  function computeRoster(): RosterPlayer[] {
    const state = channel.presenceState() as Record<string, PlayerInfo[]>
    const list = Object.entries(state)
      .filter(([key]) => key !== 'host')
      .map(([, metas]) => metas[0])
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .slice(0, MAX_PLAYERS)
    return list.map((p, i) => ({
      ...p,
      team: (i % 2 === 0 ? 'A' : 'B') as Team,
      leader: i === 0,
    }))
  }

  function sendRoster() {
    const payload: Roster = { phase, players: roster, cpu }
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
    .on('broadcast', { event: 'swing' }, ({ payload }) => game?.swing(payload.id, payload.aim, payload.power, payload.shot as ShotKind))
    .on('broadcast', { event: 'cpu' }, ({ payload }) => {
      if (phase === 'lobby' && roster[0]?.id === payload.id) setCpu(payload.level)
    })
    .on('broadcast', { event: 'start' }, ({ payload }) => {
      if (phase === 'lobby' && roster[0]?.id === payload.id) start()
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') await channel.track({ host: true })
    })

  function drawCpu() {
    root.querySelectorAll<HTMLElement>('#cpuPick button').forEach((b) => b.classList.toggle('sel', b.dataset.level === cpu))
  }

  function setCpu(level: Difficulty) {
    if (!CPU_LEVELS.some((l) => l.id === level) || level === cpu) return
    cpu = level
    localStorage.setItem('gs-cpu', cpu)
    drawCpu()
    sendRoster()
  }

  root.querySelectorAll<HTMLElement>('#cpuPick button').forEach((b) =>
    b.addEventListener('click', () => setCpu(b.dataset.level as Difficulty)),
  )
  drawCpu()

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

  function start() {
    void sound.init()
    sound.startMusic()
    phase = 'playing'
    view.clearPlayers()
    game = new Game(roster.map((p) => ({ id: p.id, name: p.name, character: p.character, team: p.team })), cpu)
    game.players.forEach((p) => view.addPlayer(p))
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
      if (game?.phase === 'point') {
        sound.play(game.message.startsWith('Rete!') ? 'net' : 'point', 0.85)
      } else if (game?.phase === 'ended') {
        sound.play('win', 1)
      }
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
    if (shotCalloutTimer !== null) clearTimeout(shotCalloutTimer)
    $('shotCallout').classList.add('hidden')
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
    $('nA').innerHTML = names('A')
    $('nB').innerHTML = names('B')
    $('gA').textContent = String(game.games.A)
    $('gB').textContent = String(game.games.B)
    $('pA').textContent = pa
    $('pB').textContent = pb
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
    banner.textContent = game.message
    banner.classList.toggle('hidden', !game.message)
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
      game.update(dt)
      if (game.finished) backToLobby()
    }
    const slow = phase === 'playing' && game ? game.timeScale : 1
    hudEl.classList.toggle('slowmo', slow < 1)
    view.render(phase === 'playing' ? game : null, dt * slow, dt)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}