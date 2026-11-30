export type SoundName = 'kick' | 'bounce' | 'net' | 'point' | 'win'

const SOUND_FILES: Record<SoundName, string> = {
  kick: `${import.meta.env.BASE_URL}sounds/kick.mp3`,
  bounce: `${import.meta.env.BASE_URL}sounds/bounce.mp3`,
  net: `${import.meta.env.BASE_URL}sounds/net.mp3`,
  point: `${import.meta.env.BASE_URL}sounds/point.mp3`,
  win: `${import.meta.env.BASE_URL}sounds/win.mp3`,
}

class SoundEngine {
  private ctx: AudioContext | null = null
  private buffers = new Map<SoundName, AudioBuffer>()
  private loaded = false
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
    if (this.loaded || !this.ctx) return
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
        .catch(() => {
          // File non ancora presente: userà il fallback sintetizzato
        })
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted
    localStorage.setItem('gs-mute', this.muted ? '1' : '0')
    return this.muted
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