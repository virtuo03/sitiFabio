import { CHARACTERS, getChar } from '../characters'
import { CPU_LEVELS, MATCH_LENGTHS, openRoom, playerId, type Difficulty, type MatchLength, type Roster, type ShotKind, type StateMsg } from '../net'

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
          <h1 class="logo small-logo" style="margin:0">UGOAL</h1>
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
  let lobbyCleanup: (() => void) | null = null

  function route() {
    if (!joined) return
    const me = roster.players.find((p) => p.id === id)
    if (roster.phase === 'playing' && me) return renderPad(me.team)
    renderLobby()
  }

  function renderLobby() {
    padCleanup?.()
    padCleanup = null
    padRefresh = null
    lobbyCleanup?.()
    lobbyCleanup = null

    const me = roster.players.find((p) => p.id === id)
    const full = !me && roster.players.length >= 4
    const otherTeam = me?.team === 'A' ? 'B' : 'A'
    const canSwitch = Boolean(me && roster.players.filter((p) => p.team === otherTeam).length < 2)

    const rows = roster.players
      .map(
        (p) =>
          `<li class="slot team-${p.team}"><span class="dot" style="background:${getChar(p.character).color}"></span><b>${esc(p.name)}</b><span class="tag">${p.team === 'A' ? 'BLU' : 'ROSSO'}</span></li>`,
      )
      .join('')
    root.innerHTML = `
      <div class="phone lobby-phone">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.6rem">
          <h1 class="logo small-logo" style="margin:0">Sei dentro!</h1>
          <div class="room-badge">Stanza <b>${code}</b></div>
        </div>
        <ul class="roster-list">${rows}</ul>
        ${
          me
            ? `<button id="switchTeam" type="button" class="btn alt full" style="margin-bottom:0.6rem" ${canSwitch ? '' : 'disabled'}>
                Cambia squadra ↔️ (Vai nei ${me.team === 'A' ? 'ROSSI' : 'BLU'})
              </button>`
            : ''
        }
        ${full ? '<p class="small err">La stanza è piena: guardi la partita.</p>' : ''}
        <div class="cpu-pick" id="cpuPick" role="group" aria-label="Difficoltà CPU">
          <span>CPU</span>
          ${CPU_LEVELS.map((l) => `<button type="button" data-level="${l.id}" class="${(roster.cpu ?? 'normal') === l.id ? 'sel' : ''}" ${me?.leader ? '' : 'disabled'}>${l.label}</button>`).join('')}
        </div>
        <div class="cpu-pick" id="lenPick" role="group" aria-label="Durata partita">
          <span>Durata</span>
          ${MATCH_LENGTHS.map((m) => `<button type="button" data-length="${m.id}" class="${(roster.length ?? 'standard') === m.id ? 'sel' : ''}" ${me?.leader ? '' : 'disabled'}>${m.label}<small>${m.desc}</small></button>`).join('')}
        </div>
        ${
          me
            ? `<button id="juggleBtn" type="button" class="btn full" style="background:${me.team === 'A' ? '#6EE2FF' : '#FF6B57'};color:#111;margin:0.4rem 0 0.6rem;padding:1rem;font-size:1.05rem">
                ⚽ PALLEGGIA / FAI IL TIFO!
                <small style="display:block;font-weight:700;opacity:0.85;margin-top:2px">Tocca o agita il telefono per calciare in TV</small>
              </button>`
            : ''
        }
        ${
          me?.leader
            ? '<button id="start" class="btn full">Avvia partita</button><p class="small">Sei il primo: avvia quando siete tutti.</p>'
            : '<p class="small">Aspetta che il primo giocatore avvii la partita.</p>'
        }
      </div>`

    root.querySelector('#switchTeam')?.addEventListener('click', () => send('switchTeam', { id }))
    root.querySelector('#start')?.addEventListener('click', () => send('start', { id }))
    root.querySelectorAll<HTMLElement>('#cpuPick button').forEach((b) =>
      b.addEventListener('click', () => send('cpu', { id, level: b.dataset.level as Difficulty })),
    )
    root.querySelectorAll<HTMLElement>('#lenPick button').forEach((b) =>
      b.addEventListener('click', () => send('length', { id, length: b.dataset.length as MatchLength })),
    )

    // Interazione palleggio / tifo (touch + sensore movimento)
    const juggleBtn = root.querySelector<HTMLButtonElement>('#juggleBtn')
    if (juggleBtn && me) {
      let lastJuggle = 0
      const doJuggle = () => {
        const now = performance.now()
        if (now - lastJuggle < 260) return
        lastJuggle = now
        send('juggle', { id })
        navigator.vibrate?.(35)
        juggleBtn.style.transform = 'translate(2px, 2px)'
        setTimeout(() => {
          juggleBtn.style.transform = ''
        }, 110)
      }

      juggleBtn.addEventListener('pointerdown', doJuggle)

      const onLobbyMotion = (e: DeviceMotionEvent) => {
        const a = e.acceleration ?? e.accelerationIncludingGravity
        if (!a) return
        const mag = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0)
        // Soglia tarata per evitare falsi positivi con gravità inclusa (~9.8)
        const threshold = e.acceleration ? 7.5 : 16.5
        if (mag > threshold) doJuggle()
      }

      addEventListener('devicemotion', onLobbyMotion)
      lobbyCleanup = () => removeEventListener('devicemotion', onLobbyMotion)
    }
  }

  // ── Schermata 3: controller Wii-Motion & Touch Fallback ──
  let padCleanup: (() => void) | null = null
  let padRefresh: ((charge: number) => void) | null = null

  function renderPad(team: 'A' | 'B') {
    lobbyCleanup?.()
    lobbyCleanup = null
    if (root.querySelector('.pad')) return updatePadInfo()
    root.innerHTML = `
      <div class="pad wii-pad team-${team}">
        <div class="pad-top">
          <span class="who">${esc(name)} · ${team === 'A' ? 'Blu' : 'Rosso'}</span>
          <span class="score" id="pscore">0 – 0</span>
          <button id="motion" class="chip">📱 Sensore: OFF</button>
        </div>

        <div class="pad-msg" id="pmsg"></div>

        <!-- Card Calibrazione Motion (Main Feature) -->
        <div class="cal-card" id="calCard">
          <div class="cal-head">
            <span class="cal-badge" id="calBadge">🎯 DA CALIBRARE</span>
            <button id="calibrate" class="btn cal-btn" type="button">Calibra ora</button>
          </div>
          <p class="cal-guide" id="calGuide">
            Impugna il telefono come un telecomando Wii rivolto verso la TV e premi <b>Calibra ora</b>.
          </p>
        </div>

        <!-- Zona principale: Sensore Wii + Touch Fallback -->
        <div class="zone swing wii-zone" id="swing">
          <div class="shot-badge" id="shotBadge">⚽ PRONTO AL TIRO</div>
          <b id="swingTitle">MUOVI E COLPISCI</b>
          <span class="meter" id="meter">In attesa del sensore…</span>
          <span class="hint" id="swingHint">
            Orizzontale = Normale · Dal basso = Pallonetto · Tocco leggero = Smorzata · Forte (100%) = Super
          </span>
        </div>

        <!-- Barra secondaria compatta (extra / fallback senza sensore) -->
        <div class="pad-shots compact" id="shots">
          <button type="button" class="shotbtn" data-shot="lob"><b>🌈</b><span>Pallonetto</span></button>
          <button type="button" class="shotbtn super" data-shot="super" disabled>
            <i class="fill" id="superFill"></i>
            <b>⚡</b>
            <span id="superLabel">Super 0%</span>
          </button>
          <button type="button" class="shotbtn" data-shot="drop"><b>🪶</b><span>Smorzata</span></button>
        </div>
      </div>`
    padCleanup = setupPad()
    updatePadInfo()
  }

  function updatePadInfo() {
    if (!state) return
    padRefresh?.(state.charge?.[id] ?? 0)
    const sc = root.querySelector('#pscore')
    const msg = root.querySelector<HTMLElement>('#pmsg')
    if (sc) sc.textContent = `Game ${state.games[0]}–${state.games[1]} · ${state.pts[0]}–${state.pts[1]}`
    if (msg) {
      if (state.phase === 'serve' && state.serverId === id) {
        msg.textContent = 'Tocca a te: fai uno swing per battere!'
      } else if (state.phase === 'serve') {
        msg.textContent = 'Attendi la battuta…'
      } else if (state.message) {
        msg.textContent = state.message
      } else if (state.lastShotBy === id && state.shotFeedback) {
        msg.textContent = state.shotFeedback
      } else {
        msg.textContent = 'Muovi il telefono quando arriva la palla!'
      }
    }
  }

  function setupPad() {
    const swing = root.querySelector<HTMLElement>('#swing')!
    const swingTitle = root.querySelector<HTMLElement>('#swingTitle')!
    const shotBadge = root.querySelector<HTMLElement>('#shotBadge')!
    const motionBtn = root.querySelector<HTMLElement>('#motion')!
    const calCard = root.querySelector<HTMLElement>('#calCard')!
    const calBadge = root.querySelector<HTMLElement>('#calBadge')!
    const calGuide = root.querySelector<HTMLElement>('#calGuide')!
    const calibrateBtn = root.querySelector<HTMLButtonElement>('#calibrate')!
    const swingHint = root.querySelector<HTMLElement>('#swingHint')!
    const meter = root.querySelector<HTMLElement>('#meter')!
    let lastMeter = 0

    // Pulsanti extra (override manuale)
    const shotsEl = root.querySelector<HTMLElement>('#shots')!
    const superBtn = shotsEl.querySelector<HTMLButtonElement>('[data-shot="super"]')!
    const superFill = root.querySelector<HTMLElement>('#superFill')!
    const superLabel = root.querySelector<HTMLElement>('#superLabel')!
    let armed: ShotKind = 'normal'
    let charge = 0

    const paintArmed = () => {
      shotsEl.querySelectorAll<HTMLElement>('.shotbtn').forEach((b) => b.classList.toggle('armed', b.dataset.shot === armed))
    }

    padRefresh = (c: number) => {
      const wasReady = charge >= 1
      charge = c
      const pct = Math.round(Math.min(1, c) * 100)
      superFill.style.height = `${pct}%`
      superLabel.textContent = pct >= 100 ? 'SUPER PRONTO!' : `Super ${pct}%`
      superBtn.disabled = pct < 100
      superBtn.classList.toggle('ready', pct >= 100)
      swing.classList.toggle('super-charged', pct >= 100)
      if (pct >= 100 && !wasReady) {
        navigator.vibrate?.([40, 50, 40])
        shotBadge.textContent = '🔥 SUPER CARICO! COLPISCI FORTE!'
      } else if (pct < 100 && wasReady) {
        shotBadge.textContent = '⚽ PRONTO AL TIRO'
      }
      if (pct < 100 && armed === 'super') {
        armed = 'normal'
        paintArmed()
      }
    }
    padRefresh(state?.charge?.[id] ?? 0)

    shotsEl.querySelectorAll<HTMLButtonElement>('.shotbtn').forEach((b) =>
      b.addEventListener('click', () => {
        const k = b.dataset.shot as ShotKind
        if (k === 'super' && charge < 1) return
        armed = armed === k ? 'normal' : k
        paintArmed()
      }),
    )

    // Soglie cinematiche Wii-Motion
    const SWING_START = 5.4
    const WINDOW_MS = 125
    const COOLDOWN_MS = 520
    const DROP_MAX_PEAK = 9.8
    const SUPER_MIN_PEAK = 19.5
    const POWER_RANGE = 18
    const AIM_RANGE = 23
    const AIM_DEAD_ZONE = 0.16
    const LOB_UP_RATIO = 0.58
    const LOB_PITCH_DEG = 34
    const CALIBRATION_MIN = 3.5

    type Vec3 = { x: number; y: number; z: number }
    type CalibrationPhase = 'idle' | 'right' | 'left' | 'done'

    let motionOn = false
    let gotMotion = false
    let lastShot = 0
    let calibrationPhase: CalibrationPhase = 'idle'
    let rightSample: Vec3 | null = null
    let leftSample: Vec3 | null = null
    let calibrationPeak: { magnitude: number; vector: Vec3 } | null = null
    let directionAxis: Vec3 = { x: 1, y: 0, z: 0 }
    let upAxis: Vec3 = { x: 0, y: 1, z: 0 }
    let directionCalibrated = false
    let gravity: Vec3 | null = null
    let currentPitch = 0
    let win: { start: number; peak: number; peakVector: Vec3; upImpulse: number; pitchAtPeak: number } | null = null

    const magnitude = (v: Vec3) => Math.hypot(v.x, v.y, v.z)
    const normalize = (v: Vec3): Vec3 | null => {
      const m = magnitude(v)
      return m > 0.001 ? { x: v.x / m, y: v.y / m, z: v.z / m } : null
    }
    const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z
    const clampAim = (value: number) => Math.max(-1.25, Math.min(1.25, value))

    const SHOT_UI: Record<ShotKind, { label: string; vib: number | number[] }> = {
      normal: { label: '⚡ TIRO NORMALE', vib: 40 },
      lob: { label: '🌈 PALLONETTO', vib: [25, 30, 55] },
      drop: { label: '🪶 SMORZATA', vib: [18, 35, 18] },
      smash: { label: '💥 SMASH', vib: 70 },
      super: { label: '🔥 SUPER TIRO!', vib: [60, 40, 90] },
    }

    const updateCalibrationUI = () => {
      calCard.classList.remove('step-1', 'step-2', 'calibrated')
      if (calibrationPhase === 'right') {
        calCard.classList.add('step-1')
        calBadge.textContent = 'PASSO 1 / 2 · DESTRA ➡️'
        calibrateBtn.textContent = 'Conferma Destra'
        calGuide.innerHTML = 'Fai uno swing deciso verso <b>DESTRA</b> e poi premi <b>Conferma Destra</b>.'
      } else if (calibrationPhase === 'left') {
        calCard.classList.add('step-2')
        calBadge.textContent = 'PASSO 2 / 2 · SINISTRA ⬅️'
        calibrateBtn.textContent = 'Conferma Sinistra'
        calGuide.innerHTML = 'Ora fai uno swing deciso verso <b>SINISTRA</b> e poi premi <b>Conferma Sinistra</b>.'
      } else if (directionCalibrated) {
        calCard.classList.add('calibrated')
        calBadge.textContent = '✅ SENSORE CALIBRATO'
        calibrateBtn.textContent = 'Ricalibra'
        calGuide.innerHTML = 'Perfetto! Muovi il polso per mirare e dosare i tiri.'
      } else {
        calBadge.textContent = '🎯 DA CALIBRARE'
        calibrateBtn.textContent = 'Calibra ora'
        calGuide.innerHTML = 'Tieni il telefono puntato verso la TV e premi <b>Calibra ora</b> per tarare destra e sinistra.'
      }
    }

    const doSwing = (power: number, aim: number, detectedShot?: ShotKind) => {
      lastShot = performance.now()
      const shot: ShotKind = armed !== 'normal' ? armed : detectedShot ?? 'normal'
      armed = 'normal'
      paintArmed()

      const finalPower = shot === 'drop' ? Math.min(power, 0.42) : shot === 'super' ? 1 : power
      send('swing', { id, power: finalPower, aim, shot })

      const info = SHOT_UI[shot]
      navigator.vibrate?.(info.vib)
      shotBadge.textContent = info.label
      swingTitle.textContent = info.label.replace(/^[^\s]+\s/, '')
      swing.classList.add('hit')
      setTimeout(() => {
        swing.classList.remove('hit')
        swingTitle.textContent = motionOn ? 'MUOVI E COLPISCI' : 'TOCCA O TRASCINA'
        shotBadge.textContent = charge >= 1 ? '🔥 SUPER CARICO! COLPISCI FORTE!' : '⚽ PRONTO AL TIRO'
      }, 420)
    }

    calibrateBtn.addEventListener('click', () => {
      if (!motionOn) {
        calGuide.innerHTML = '⚠️ Prima attiva il <b>Sensore</b> in alto a destra.'
        return
      }
      if (calibrationPhase === 'idle' || calibrationPhase === 'done') {
        calibrationPhase = 'right'
        rightSample = null
        leftSample = null
        calibrationPeak = null
        win = null
      } else if (calibrationPhase === 'right') {
        rightSample =
          calibrationPeak && calibrationPeak.magnitude >= CALIBRATION_MIN ? calibrationPeak.vector : null
        calibrationPeak = null
        calibrationPhase = 'left'
      } else {
        leftSample =
          calibrationPeak && calibrationPeak.magnitude >= CALIBRATION_MIN ? calibrationPeak.vector : null
        calibrationPeak = null
        calibrationPhase = 'done'

        if (!rightSample || !leftSample) {
          directionCalibrated = false
          calGuide.innerHTML = '❌ Movimento troppo debole: riprova con due swing più decisi.'
          calibrateBtn.textContent = 'Riprova'
          return
        }

        const axis = normalize({
          x: rightSample.x - leftSample.x,
          y: rightSample.y - leftSample.y,
          z: rightSample.z - leftSample.z,
        })
        if (!axis) {
          directionCalibrated = false
          calGuide.innerHTML = '❌ Direzioni troppo simili: riprova destra e sinistra.'
          calibrateBtn.textContent = 'Riprova'
          return
        }
        directionAxis = axis
        directionCalibrated = true
        navigator.vibrate?.([30, 40, 60])
      }
      updateCalibrationUI()
    })

    // Controllo Touch di riserva (se il sensore è OFF)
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
      if (dist < 25) return doSwing(0.7, 0, charge >= 1 ? 'super' : 'normal')
      const speed = dist / dt
      const aim = clampAim(dx / 130)
      const vertical = Math.abs(dy) > 70 && Math.abs(dy) > Math.abs(dx) * 1.3
      const gesture: ShotKind = vertical
        ? dy < 0
          ? 'lob'
          : 'drop'
        : charge >= 1 && speed > 1.1
          ? 'super'
          : 'normal'
      doSwing(Math.min(1, 0.45 + speed * 0.6), vertical ? 0 : aim, gesture)
    })

    const onOrientation = (e: DeviceOrientationEvent) => {
      if (typeof e.beta === 'number') currentPitch = e.beta
    }

    const onMotion = (e: DeviceMotionEvent) => {
      if (!motionOn) return
      gotMotion = true

      if (e.accelerationIncludingGravity) {
        const g = e.accelerationIncludingGravity
        const rawG = { x: g.x ?? 0, y: g.y ?? 0, z: g.z ?? 0 }
        if (!gravity) gravity = rawG
        const alpha = 0.08
        gravity = {
          x: gravity.x + alpha * (rawG.x - gravity.x),
          y: gravity.y + alpha * (rawG.y - gravity.y),
          z: gravity.z + alpha * (rawG.z - gravity.z),
        }
        const gNorm = normalize(gravity)
        if (gNorm) upAxis = gNorm
      }

      let v: Vec3 | null = null
      const a = e.acceleration
      if (a && a.x !== null && a.y !== null && a.z !== null) {
        v = { x: a.x ?? 0, y: a.y ?? 0, z: a.z ?? 0 }
      } else if (e.accelerationIncludingGravity && gravity) {
        const g = e.accelerationIncludingGravity
        v = {
          x: (g.x ?? 0) - gravity.x,
          y: (g.y ?? 0) - gravity.y,
          z: (g.z ?? 0) - gravity.z,
        }
      }
      if (!v) return

      const mag = magnitude(v)
      const now = performance.now()

      if (now - lastMeter > 120) {
        lastMeter = now
        const lateral = dot(v, directionAxis)
        meter.textContent = `Forza ${mag.toFixed(1)} · Lato ${lateral.toFixed(1)}`
        meter.classList.toggle('over', mag > SWING_START)
      }

      if (calibrationPhase === 'right' || calibrationPhase === 'left') {
        if (mag > (calibrationPeak?.magnitude ?? CALIBRATION_MIN)) {
          calibrationPeak = { magnitude: mag, vector: v }
          calBadge.textContent = `⚡ MOVIMENTO RILEVATO (${mag.toFixed(1)})`
        }
        return
      }

      if (!win) {
        if (mag > SWING_START && now - lastShot > COOLDOWN_MS) {
          win = {
            start: now,
            peak: mag,
            peakVector: v,
            upImpulse: dot(v, upAxis),
            pitchAtPeak: currentPitch,
          }
        }
        return
      }

      if (mag > win.peak) {
        win.peak = mag
        win.peakVector = v
        win.upImpulse = dot(v, upAxis)
        win.pitchAtPeak = currentPitch
      }

      if (now - win.start >= WINDOW_MS) {
        const lateral = dot(win.peakVector, directionAxis)
        const normalizedAim = Math.abs(lateral / AIM_RANGE)
        const adjustedAim =
          normalizedAim <= AIM_DEAD_ZONE
            ? 0
            : Math.sign(lateral) * ((normalizedAim - AIM_DEAD_ZONE) / (1 - AIM_DEAD_ZONE))
        const aim = clampAim(adjustedAim)
        const power = Math.min(1, 0.4 + (win.peak - SWING_START) / POWER_RANGE)

        let detectedShot: ShotKind = 'normal'
        const upRatio = win.upImpulse / Math.max(win.peak, 0.01)

        if (charge >= 1 && win.peak >= SUPER_MIN_PEAK) {
          detectedShot = 'super'
        } else if (win.peak <= DROP_MAX_PEAK) {
          detectedShot = 'drop'
        } else if (upRatio >= LOB_UP_RATIO || win.pitchAtPeak >= LOB_PITCH_DEG) {
          detectedShot = 'lob'
        }

        const sideLabel = aim < -0.22 ? '⬅️ Sinistra' : aim > 0.22 ? '➡️ Destra' : '⬆️ Centro'
        swingHint.textContent = `${SHOT_UI[detectedShot].label} · ${sideLabel} (Forza ${win.peak.toFixed(1)})`
        win = null
        doSwing(power, aim, detectedShot)
      }
    }

    const enableMotion = async () => {
      const DME = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }
      if (DME.requestPermission) {
        const res = await DME.requestPermission().catch(() => 'denied')
        if (res !== 'granted') {
          swingHint.textContent = 'Permesso sensore negato. Usa il touch oppure abilita il movimento nelle impostazioni.'
          return
        }
      }
      addEventListener('devicemotion', onMotion)
      addEventListener('deviceorientation', onOrientation)
      motionOn = true
      motionBtn.textContent = '📱 Sensore: ON'
      motionBtn.classList.add('active')
      swingTitle.textContent = 'MUOVI E COLPISCI'
      updateCalibrationUI()
      gotMotion = false
      setTimeout(() => {
        if (motionOn && !gotMotion) {
          motionBtn.textContent = '📱 Sensore: N/D'
          motionBtn.classList.remove('active')
          swingTitle.textContent = 'TOCCA O TRASCINA'
          swingHint.textContent = 'Sensori non rilevati (serve HTTPS). Puoi giocare toccando o trascinando qui.'
        }
      }, 2500)
    }

    motionBtn.addEventListener('click', async () => {
      if (motionOn) {
        removeEventListener('devicemotion', onMotion)
        removeEventListener('deviceorientation', onOrientation)
        motionOn = false
        win = null
        calibrationPhase = 'idle'
        motionBtn.textContent = '📱 Sensore: OFF'
        motionBtn.classList.remove('active')
        swingTitle.textContent = 'TOCCA O TRASCINA'
        swingHint.textContent = 'Sensore disattivato: tocca o trascina qui per colpire.'
        updateCalibrationUI()
        return
      }
      await enableMotion()
    })

    const DME = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }
    if (!DME.requestPermission) enableMotion()
    updateCalibrationUI()

    navigator.wakeLock?.request('screen').catch(() => {})

    return () => {
      removeEventListener('devicemotion', onMotion)
      removeEventListener('deviceorientation', onOrientation)
      padRefresh = null
    }
  }

  renderJoin()
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}