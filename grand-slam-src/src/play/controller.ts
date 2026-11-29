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
        <button id="go" class="btn alt full">Entra in campo 🎾</button>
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
          await channel.track({ id, name, character, joinedAt: Date.now() })
          joined = true
          setTimeout(() => {
            if (!hostSeen) err.textContent = `Non trovo la stanza ${code}. Controlla il codice sulla TV.`
          }, 6000)
        }
      })
  }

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
      .map((p) => `<li class="slot team-${p.team}"><span class="dot" style="background:${getChar(p.character).color}"></span><b>${esc(p.name)}</b><span class="tag">${p.team === 'A' ? 'BLU' : 'ROSSO'}</span></li>`)
      .join('')
    root.innerHTML = `
      <div class="phone lobby-phone">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.8rem">
          <h1 class="logo small-logo" style="margin:0">Sei dentro!</h1>
          <div class="room-badge">Stanza <b>${code}</b></div>
        </div>
        <ul class="roster-list">${rows}</ul>
        ${full ? '<p class="small err">La stanza è piena: guardi la partita.</p>' : ''}
        ${me?.leader
        ? '<button id="start" class="btn full">Avvia partita</button><p class="small">Sei il primo: avvia quando siete tutti.</p>'
        : '<p class="small">Aspetta che il primo giocatore avvii la partita.</p>'}
      </div>`
    root.querySelector('#start')?.addEventListener('click', () => send('start', { id }))
  }

  // ── Schermata 3: controller ──────────────────────────────
  let padCleanup: (() => void) | null = null

  function renderPad(team: 'A' | 'B') {
    if (root.querySelector('.pad')) return updatePadInfo()
    root.innerHTML = `
      <div class="pad team-${team}">
        <div class="pad-top">
          <span class="who">${esc(name)} · ${team === 'A' ? 'Blu' : 'Rosso'}</span>
          <span class="score" id="pscore">0 – 0</span>
          <button id="motion" class="chip">Movimento</button>
        </div>
        <div class="pad-msg" id="pmsg"></div>
        <div class="zone stick" id="stick"><i class="knob" id="knob"></i><span class="hint">Muoviti</span></div>
        <div class="zone swing" id="swing"><b>SWING</b><span class="hint">Tocca, o trascina veloce<br />nella direzione del tiro</span></div>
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
      if (state.phase === 'serve' && state.serverId === id) msg.textContent = 'Tocca a te: fai SWING per servire!'
      else if (state.message) msg.textContent = state.message
      else msg.textContent = ''
    }
  }

  function setupPad() {
    const stick = root.querySelector<HTMLElement>('#stick')!
    const knob = root.querySelector<HTMLElement>('#knob')!
    const swing = root.querySelector<HTMLElement>('#swing')!
    const motionBtn = root.querySelector<HTMLElement>('#motion')!

    let vx = 0
    let vy = 0
    let sentX = 0
    let sentY = 0
    let origin: { x: number; y: number; pid: number } | null = null
    const R = 60

    stick.addEventListener('pointerdown', (e) => {
      stick.setPointerCapture(e.pointerId)
      origin = { x: e.clientX, y: e.clientY, pid: e.pointerId }
      knob.style.left = e.clientX - stick.getBoundingClientRect().left + 'px'
      knob.style.top = e.clientY - stick.getBoundingClientRect().top + 'px'
      knob.classList.add('on')
    })
    stick.addEventListener('pointermove', (e) => {
      if (!origin || e.pointerId !== origin.pid) return
      let dx = e.clientX - origin.x
      let dy = e.clientY - origin.y
      const len = Math.hypot(dx, dy)
      if (len > R) {
        dx = (dx / len) * R
        dy = (dy / len) * R
      }
      const r = stick.getBoundingClientRect()
      knob.style.left = origin.x - r.left + dx + 'px'
      knob.style.top = origin.y - r.top + dy + 'px'
      const m = Math.hypot(dx, dy) / R
      vx = m < 0.15 ? 0 : dx / R
      vy = m < 0.15 ? 0 : -dy / R
    })
    const release = () => {
      origin = null
      vx = 0
      vy = 0
      knob.classList.remove('on')
    }
    stick.addEventListener('pointerup', release)
    stick.addEventListener('pointercancel', release)

    // invio movimento a ~20 Hz, solo se cambia
    const tick = setInterval(() => {
      if (Math.abs(vx - sentX) > 0.02 || Math.abs(vy - sentY) > 0.02) {
        sentX = vx
        sentY = vy
        send('move', { id, x: +vx.toFixed(2), y: +vy.toFixed(2) })
      }
    }, 50)

    const doSwing = (power: number, aim: number) => {
      send('swing', { id, power, aim })
      navigator.vibrate?.(25)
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
      if (dist < 25) return doSwing(0.6, vx) // tap: potenza media, direzione dal joystick
      const speed = dist / dt // px/ms
      doSwing(Math.min(1, 0.4 + speed * 0.6), Math.max(-1, Math.min(1, dx / 120)))
    })

    // Swing col movimento del telefono (facoltativo)
    let motionOn = false
    let lastShot = 0
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.acceleration
      let mag = 0
      if (a && a.x !== null) mag = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0)
      else if (e.accelerationIncludingGravity) {
        const g = e.accelerationIncludingGravity
        mag = Math.abs(Math.hypot(g.x ?? 0, g.y ?? 0, g.z ?? 0) - 9.8)
      }
      const now = performance.now()
      if (mag > 14 && now - lastShot > 600) {
        lastShot = now
        doSwing(Math.min(1, 0.4 + (mag - 14) / 25), vx)
      }
    }
    motionBtn.addEventListener('click', async () => {
      if (motionOn) {
        removeEventListener('devicemotion', onMotion)
        motionOn = false
        motionBtn.classList.remove('active')
        return
      }
      const DME = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }
      if (DME.requestPermission) {
        const res = await DME.requestPermission().catch(() => 'denied')
        if (res !== 'granted') return
      }
      addEventListener('devicemotion', onMotion)
      motionOn = true
      motionBtn.classList.add('active')
    })

    navigator.wakeLock?.request('screen').catch(() => { })

    return () => {
      clearInterval(tick)
      removeEventListener('devicemotion', onMotion)
    }
  }

  renderJoin()
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}