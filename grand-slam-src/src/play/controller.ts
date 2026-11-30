import { CHARACTERS, getChar } from '../characters'
import { openRoom, playerId, type Roster, type StateMsg } from '../net'

export function startController(root: HTMLElement, code: string) {
  const id = playerId()
  let name = localStorage.getItem('gs-name') ?? ''
  let character = localStorage.getItem('gs-char') ?? CHARACTERS[0].id
  let roster: Roster = { phase: 'lobby', players: [] }
  let state: StateMsg | null = null
  let hostSeen = false
  let joined = false
  let joinedAt = 0

  const channel = openRoom(code, id)
  const send = (event: string, payload: object) => channel.send({ type: 'broadcast', event, payload })

  // ── Schermata 1: ingresso ────────────────────────────────
  function renderJoin() {
    root.innerHTML = `
      <div class="phone join">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem">
          <h1 class="logo small-logo" style="margin:0">Grand Slam</h1>
          <div class="room-badge">Stanza <b>${code}</b></div>
        </div>
        <label class="field">Il tuo nome
          <input id="name" maxlength="12" autocomplete="off" placeholder="Inserisci nome..." value="${name.replace(/"/g, '&quot;')}" />
        </label>
        <div class="chars" id="chars"></div>
        <button id="go" class="btn alt full">Entra in campo ⚽</button>
        <p class="small err" id="err"></p>
      </div>`
    const wrap = root.querySelector('#chars')!
    for (const c of CHARACTERS) {
      const el = document.createElement('button')
      el.className = 'char' + (c.id === character ? ' sel' : '')
      el.innerHTML = `
        <span class="dot big" style="background:${c.color}"></span>
        <b>${c.name}</b><small>${c.blurb}</small>
        <span class="stats">
          ${bar('Velocità', c.speed / 9)}${bar('Potenza', c.power / 1.25)}${bar('Mira', c.precision)}
        </span>`
      el.onclick = () => {
        character = c.id
        wrap.querySelectorAll('.char').forEach((n) => n.classList.remove('sel'))
        el.classList.add('sel')
      }
      wrap.appendChild(el)
    }
    root.querySelector('#go')!.addEventListener('click', join)
  }

  const bar = (label: string, v: number) =>
    `<span class="bar"><em>${label}</em><i><u style="width:${Math.round(Math.min(1, v) * 100)}%"></u></i></span>`

  function join() {
    const input = root.querySelector<HTMLInputElement>('#name')!
    name = input.value.trim() || 'Giocatore'
    localStorage.setItem('gs-name', name)
    localStorage.setItem('gs-char', character)
    const err = root.querySelector<HTMLElement>('#err')!
    err.textContent = 'Mi collego alla TV…'

    channel
      .on('presence', { event: 'sync' }, () => {
        hostSeen = Object.keys(channel.presenceState()).includes('host')
      })
      .on('broadcast', { event: 'roster' }, ({ payload }) => {
        roster = payload as Roster
        route()
      })
      .on('broadcast', { event: 'state' }, ({ payload }) => {
        state = payload as StateMsg
        if (roster.phase === 'playing') route()
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          joinedAt = Date.now()
          await channel.track({ id, name, character, joinedAt })
          joined = true
          setTimeout(() => {
            if (!hostSeen) err.textContent = `Non trovo la stanza ${code}. Controlla il codice sulla TV.`
          }, 6000)
        }
      })
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && joined) {
      channel.track({ id, name, character, joinedAt }).catch(() => {})
      navigator.wakeLock?.request('screen').catch(() => {})
    }
  })

  // ── Schermata 2: lobby ───────────────────────────────────
  function route() {
    if (!joined) return
    const me = roster.players.find((p) => p.id === id)
    if (roster.phase === 'playing' && me) return renderPad(me.team)
    renderLobby()
  }

  function renderLobby() {
    padCleanup?.()
    padCleanup = null
    const me = roster.players.find((p) => p.id === id)
    const full = !me && roster.players.length >= 4
    const rows = roster.players
      .map(
        (p) =>
          `<li class="slot team-${p.team}"><span class="dot" style="background:${getChar(p.character).color}"></span><b>${esc(p.name)}</b><span class="tag">${p.team === 'A' ? 'BLU' : 'ROSSO'}</span></li>`,
      )
      .join('')
    root.innerHTML = `
      <div class="phone lobby-phone">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.8rem">
          <h1 class="logo small-logo" style="margin:0">Sei dentro!</h1>
          <div class="room-badge">Stanza <b>${code}</b></div>
        </div>
        <ul class="roster-list">${rows}</ul>
        ${full ? '<p class="small err">La stanza è piena: guardi la partita.</p>' : ''}
        ${
          me?.leader
            ? '<button id="start" class="btn full">Avvia partita</button><p class="small">Sei il primo: avvia quando siete tutti.</p>'
            : '<p class="small">Aspetta che il primo giocatore avvii la partita.</p>'
        }
      </div>`
    root.querySelector('#start')?.addEventListener('click', () => send('start', { id }))
  }

  // ── Schermata 3: controller calcio-tennis ───────────────
  let padCleanup: (() => void) | null = null

  function renderPad(team: 'A' | 'B') {
    if (root.querySelector('.pad')) return updatePadInfo()
    root.innerHTML = `
      <div class="pad team-${team}" style="grid-template-columns:1fr">
        <div class="pad-top">
          <span class="who">${esc(name)} · ${team === 'A' ? 'Blu' : 'Rosso'}</span>
          <span class="score" id="pscore">0 – 0</span>
          <div style="display:flex;gap:0.4rem;align-items:center">
            <button id="cal" class="chip" title="Azzera asse X o doppio tocco per invertire SX/DX">🎯 Calibra</button>
            <button id="motion" class="chip">📱 Sensore: OFF</button>
          </div>
        </div>
        <div class="pad-msg" id="pmsg"></div>
        <div class="zone swing" id="swing">
          <b>CALCIA</b>
          <span class="meter" id="meter"></span>
          <span class="hint" id="swingHint">Tieni il telefono fermo e premi Calibra, poi fai un gesto rapido per calciare</span>
        </div>
      </div>`
    padCleanup = setupPad()
    updatePadInfo()
  }

  function updatePadInfo() {
    if (!state) return
    const sc = root.querySelector('#pscore')
    const msg = root.querySelector<HTMLElement>('#pmsg')
    if (sc) sc.textContent = `Game ${state.games[0]}–${state.games[1]} · ${state.pts[0]}–${state.pts[1]}`
    if (msg) {
      if (state.phase === 'serve' && state.serverId === id) {
        msg.textContent = 'Tocca a te: esegui la battuta!'
      } else if (state.phase === 'serve') {
        msg.textContent = 'Attendi la battuta…'
      } else if (state.message) {
        msg.textContent = state.message
      } else if (state.lastShotBy === id && state.shotFeedback) {
        msg.textContent = state.shotFeedback
      } else {
        msg.textContent = 'Aspetta che la palla arrivi vicino e CALCIA!'
      }
    }
  }

  function setupPad() {
    const swing = root.querySelector<HTMLElement>('#swing')!
    const motionBtn = root.querySelector<HTMLElement>('#motion')!
    const calBtn = root.querySelector<HTMLElement>('#cal')!
    const swingHint = root.querySelector<HTMLElement>('#swingHint')!
    const meter = root.querySelector<HTMLElement>('#meter')!
    let lastMeter = 0

    const SWING_START = 10
    const WINDOW_MS = 55 // cattura lo scatto iniziale prima della frenata del polso
    const COOLDOWN_MS = 550
    const POWER_RANGE = 20
    const AIM_RANGE = 9

    let motionOn = false
    let gotMotion = false
    let lastShot = 0
    let lastRawX = 0
    let calX = 0
    let invertX = localStorage.getItem('gs-inv-x') === '1'
    let win: { start: number; peak: number; peakX: number; lockedDir: boolean } | null = null

    const doSwing = (power: number, aim: number) => {
      lastShot = performance.now()
      send('swing', { id, power, aim })
      navigator.vibrate?.(40)
      swing.classList.add('hit')
      setTimeout(() => swing.classList.remove('hit'), 180)
    }

    let down: { t: number; x: number; y: number } | null = null
    swing.addEventListener('pointerdown', (e) => {
      swing.setPointerCapture(e.pointerId)
      down = { t: performance.now(), x: e.clientX, y: e.clientY }
    })
    swing.addEventListener('pointerup', (e) => {
      if (!down) return
      const dt = Math.max(30, performance.now() - down.t)
      const dx = e.clientX - down.x
      const dy = e.clientY - down.y
      const dist = Math.hypot(dx, dy)
      down = null
      if (dist < 25) return doSwing(0.7, 0)
      const speed = dist / dt
      const aim = Math.max(-1.25, Math.min(1.25, dx / 130))
      const sideLabel = aim < -0.22 ? '⬅️ Sinistra' : aim > 0.22 ? '➡️ Destra' : '⬆️ Centrale'
      swingHint.textContent = `Ultimo colpo: ${sideLabel} (${aim.toFixed(2)})`
      doSwing(Math.min(1, 0.45 + speed * 0.6), aim)
    })

    const onMotion = (e: DeviceMotionEvent) => {
      if (!motionOn) return
      gotMotion = true
      const a = e.acceleration
      let mag = 0
      let ax = 0

      if (a && a.x !== null) {
        lastRawX = a.x ?? 0
        ax = lastRawX - calX
        mag = Math.hypot(ax, a.y ?? 0, a.z ?? 0)
      } else if (e.accelerationIncludingGravity) {
        const g = e.accelerationIncludingGravity
        lastRawX = g.x ?? 0
        ax = lastRawX - calX
        mag = Math.abs(Math.hypot(lastRawX, g.y ?? 0, g.z ?? 0) - 9.8)
      }

      const now = performance.now()
      if (now - lastMeter > 120) {
        lastMeter = now
        meter.textContent = `Forza ${mag.toFixed(1)} · Asse X ${ax.toFixed(1)}`
        meter.classList.toggle('over', mag > SWING_START)
      }

      if (!win) {
        if (mag > SWING_START && now - lastShot > COOLDOWN_MS) {
          win = { start: now, peak: mag, peakX: ax, lockedDir: Math.abs(ax) > 3.5 }
        }
        return
      }

      win.peak = Math.max(win.peak, mag)
      if (!win.lockedDir && Math.abs(ax) > Math.abs(win.peakX)) {
        win.peakX = ax
        if (Math.abs(ax) > 4.5) win.lockedDir = true
      }

      if (now - win.start >= WINDOW_MS) {
        const sign = invertX ? 1 : -1
        const rawAim = sign * (win.peakX / AIM_RANGE)
        const aim = Math.max(-1.25, Math.min(1.25, rawAim))
        const power = Math.min(1, 0.45 + (win.peak - SWING_START) / POWER_RANGE)

        const sideLabel = aim < -0.22 ? '⬅️ Sinistra' : aim > 0.22 ? '➡️ Destra' : '⬆️ Centrale'
        swingHint.textContent = `Ultimo colpo: ${sideLabel} (${aim.toFixed(2)})`

        win = null
        doSwing(power, aim)
      }
    }

    let calTap = 0
    calBtn.addEventListener('click', () => {
      const now = performance.now()
      calX = lastRawX
      if (now - calTap < 600) {
        invertX = !invertX
        localStorage.setItem('gs-inv-x', invertX ? '1' : '0')
        swingHint.textContent = `Calibrato! Direzione X: ${invertX ? 'Invertita' : 'Normale'}`
      } else {
        swingHint.textContent = `Centro calibrato (offset ${calX.toFixed(1)}) — doppio tocco per invertire SX/DX`
      }
      calBtn.classList.add('active')
      setTimeout(() => calBtn.classList.remove('active'), 350)
      calTap = now
      navigator.vibrate?.(25)
    })

    const enableMotion = async () => {
      const DME = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }
      if (DME.requestPermission) {
        const res = await DME.requestPermission().catch(() => 'denied')
        if (res !== 'granted') return
      }
      addEventListener('devicemotion', onMotion)
      motionOn = true
      motionBtn.textContent = '📱 Sensore: ON'
      motionBtn.classList.add('active')
      swingHint.textContent = 'Sensore attivo! Premi Calibra da fermo, poi fai un gesto rapido per colpire'
      gotMotion = false
      setTimeout(() => {
        if (motionOn && !gotMotion) {
          motionBtn.textContent = '📱 Sensore: non disponibile'
          motionBtn.classList.remove('active')
          swingHint.textContent = 'Il telefono non invia i sensori (servono HTTPS). Intanto tocca o trascina per colpire.'
        }
      }, 2500)
    }

    motionBtn.addEventListener('click', async () => {
      if (motionOn) {
        removeEventListener('devicemotion', onMotion)
        motionOn = false
        motionBtn.textContent = '📱 Sensore: OFF'
        motionBtn.classList.remove('active')
        swingHint.textContent = 'Tocca o trascina per calciare (oppure attiva il sensore)'
        return
      }
      await enableMotion()
    })

    const DME = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }
    if (!DME.requestPermission) {
      enableMotion()
    }

    navigator.wakeLock?.request('screen').catch(() => {})

    return () => {
      removeEventListener('devicemotion', onMotion)
    }
  }

  renderJoin()
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}