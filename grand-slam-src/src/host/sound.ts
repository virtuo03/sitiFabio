export type SoundName =
  | 'kick'
  | 'bounce'
  | 'net'
  | 'point'
  | 'win'
  | 'smash'
  | 'super'
  | 'star'
  | 'whistle'
  | 'crowd'
  | 'matchpoint'

// Suoni senza versione sintetica: se il file .mp3 manca, restano muti.
const FILE_ONLY = new Set<SoundName>(['whistle', 'crowd', 'matchpoint'])

const SOUND_FILES: Record<SoundName, string> = {
  kick: `${import.meta.env.BASE_URL}sounds/kick.mp3`,
  bounce: `${import.meta.env.BASE_URL}sounds/bounce.mp3`,
  net: `${import.meta.env.BASE_URL}sounds/net.mp3`,
  point: `${import.meta.env.BASE_URL}sounds/point.mp3`,
  win: `${import.meta.env.BASE_URL}sounds/win.mp3`,
  smash: `${import.meta.env.BASE_URL}sounds/smash.mp3`,
  super: `${import.meta.env.BASE_URL}sounds/super.mp3`,
  star: `${import.meta.env.BASE_URL}sounds/star.mp3`,
  whistle: `${import.meta.env.BASE_URL}sounds/whistle.mp3`,
  crowd: `${import.meta.env.BASE_URL}sounds/crowd.mp3`,
  matchpoint: `${import.meta.env.BASE_URL}sounds/matchpoint.mp3`,
}

const BGM_URL = `${import.meta.env.BASE_URL}sounds/bgm.mp3`

const BASS_SEQ = [130.81, 0, 130.81, 164.81, 174.61, 0, 196.0, 164.81, 220.0, 0, 196.0, 174.61, 196.0, 0, 246.94, 196.0]
const LEAD_SEQ = [523.25, 659.25, 783.99, 659.25, 698.46, 880.0, 783.99, 659.25, 880.0, 783.99, 698.46, 659.25, 587.33, 659.25, 783.99, 0]

class SoundEngine {
  private ctx: AudioContext | null = null
  private buffers = new Map<SoundName, AudioBuffer>()
  private loaded = false
  private bgmAudio: HTMLAudioElement | null = null
  private bgmFileAvailable: boolean | null = null
  private bgmTimer: number | null = null
  private bgmStep = 0
  private musicWanted = false
  muted = localStorage.getItem('gs-mute') === '1'

  async init() {
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (Ctx) this.ctx = new Ctx()
    }
    if (this.ctx?.state === 'suspended') {
      await this.ctx.resume().catch(() => {})
    }
    if (!this.loaded && this.ctx) {
      this.loaded = true
      for (const [name, url] of Object.entries(SOUND_FILES) as [SoundName, string][]) {
        fetch(url)
          .then(async (res) => {
            const type = res.headers.get('content-type') ?? ''
            if (!res.ok || type.includes('text/html')) return
            const arr = await res.arrayBuffer()
            const buf = await this.ctx!.decodeAudioData(arr)
            this.buffers.set(name, buf)
          })
          .catch(() => {})
      }
      this.probeBgm()
    }
    if (this.musicWanted && !this.muted) {
      this.startMusic()
    }
  }

  private async probeBgm() {
    if (this.bgmFileAvailable !== null) return
    try {
      const head = await fetch(BGM_URL, { method: 'HEAD' })
      const type = head.headers.get('content-type') ?? ''
      this.bgmFileAvailable = head.ok && !type.includes('text/html')
    } catch {
      this.bgmFileAvailable = false
    }
    if (this.musicWanted && !this.muted) {
      this.startMusic()
    }
  }

  startMusic() {
    this.musicWanted = true
    if (this.muted) return

    if (this.bgmFileAvailable) {
      this.stopSynthLoop()
      if (!this.bgmAudio) {
        this.bgmAudio = new Audio(BGM_URL)
        this.bgmAudio.loop = true
        this.bgmAudio.volume = 0.22
      }
      this.bgmAudio.play().catch(() => {})
      return
    }

    if (this.bgmTimer !== null) return
    if (!this.ctx) {
      void this.init()
      return
    }
    this.bgmTimer = window.setInterval(() => {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return
      this.playBgmStep(this.ctx, this.bgmStep)
      this.bgmStep = (this.bgmStep + 1) % BASS_SEQ.length
    }, 121)
  }

  stopMusic() {
    this.musicWanted = false
    this.bgmAudio?.pause()
    this.stopSynthLoop()
  }

  private stopSynthLoop() {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer)
      this.bgmTimer = null
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted
    localStorage.setItem('gs-mute', this.muted ? '1' : '0')
    if (this.muted) {
      this.bgmAudio?.pause()
      this.stopSynthLoop()
    } else if (this.musicWanted) {
      void this.init()
      this.startMusic()
    }
    return this.muted
  }

  private playBgmStep(ctx: AudioContext, step: number) {
    const now = ctx.currentTime
    const bassFreq = BASS_SEQ[step]
    const leadFreq = LEAD_SEQ[step]

    if (bassFreq > 0) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(bassFreq, now)
      gain.gain.setValueAtTime(0.06, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.115)
    }

    if (leadFreq > 0) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'square'
      osc.frequency.setValueAtTime(leadFreq, now)
      gain.gain.setValueAtTime(0.018, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.095)
    }
  }

  play(name: SoundName, intensity = 1) {
    if (this.muted) return
    if (!this.ctx) void this.init()
    const ctx = this.ctx
    if (!ctx) return
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})

    const vol = Math.max(0.15, Math.min(1, intensity))
    const custom = this.buffers.get(name)

    if (custom) {
      const src = ctx.createBufferSource()
      const gain = ctx.createGain()
      src.buffer = custom
      src.playbackRate.value = 0.94 + Math.random() * 0.12
      gain.gain.value = vol
      src.connect(gain)
      gain.connect(ctx.destination)
      src.start()
      return
    }

    if (FILE_ONLY.has(name)) return
    this.playSynth(ctx, name, vol)
  }

  private playSynth(ctx: AudioContext, name: SoundName, vol: number) {
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain)
    gain.connect(ctx.destination)

    if (name === 'kick') {
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(165, now)
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.14)
      gain.gain.setValueAtTime(vol * 0.85, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15)
      osc.start(now)
      osc.stop(now + 0.16)
    } else if (name === 'bounce') {
      osc.type = 'sine'
      osc.frequency.setValueAtTime(240, now)
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.08)
      gain.gain.setValueAtTime(vol * 0.45, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09)
      osc.start(now)
      osc.stop(now + 0.1)
    } else if (name === 'net') {
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(120, now)
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.18)
      gain.gain.setValueAtTime(vol * 0.4, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19)
      osc.start(now)
      osc.stop(now + 0.2)
    } else if (name === 'point') {
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(523.25, now)
      osc.frequency.setValueAtTime(659.25, now + 0.09)
      gain.gain.setValueAtTime(vol * 0.45, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28)
      osc.start(now)
      osc.stop(now + 0.29)
    } else if (name === 'smash') {
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(260, now)
      osc.frequency.exponentialRampToValueAtTime(45, now + 0.2)
      gain.gain.setValueAtTime(vol * 0.6, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22)
      osc.start(now)
      osc.stop(now + 0.23)
    } else if (name === 'super') {
      osc.type = 'square'
      osc.frequency.setValueAtTime(180, now)
      osc.frequency.exponentialRampToValueAtTime(1400, now + 0.22)
      gain.gain.setValueAtTime(vol * 0.28, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34)
      osc.start(now)
      osc.stop(now + 0.35)
      const boom = ctx.createOscillator()
      const bg = ctx.createGain()
      boom.type = 'sine'
      boom.frequency.setValueAtTime(110, now)
      boom.frequency.exponentialRampToValueAtTime(38, now + 0.3)
      bg.gain.setValueAtTime(vol * 0.7, now)
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.32)
      boom.connect(bg)
      bg.connect(ctx.destination)
      boom.start(now)
      boom.stop(now + 0.33)
    } else if (name === 'star') {
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(880, now)
      osc.frequency.setValueAtTime(1174.66, now + 0.07)
      osc.frequency.setValueAtTime(1567.98, now + 0.14)
      gain.gain.setValueAtTime(vol * 0.4, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3)
      osc.start(now)
      osc.stop(now + 0.31)
    } else if (name === 'win') {
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(523.25, now)
      osc.frequency.setValueAtTime(659.25, now + 0.1)
      osc.frequency.setValueAtTime(783.99, now + 0.2)
      osc.frequency.setValueAtTime(1046.5, now + 0.3)
      gain.gain.setValueAtTime(vol * 0.55, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65)
      osc.start(now)
      osc.stop(now + 0.66)
    }
  }
}

export const sound = new SoundEngine()