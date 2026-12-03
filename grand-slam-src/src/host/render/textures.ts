import * as THREE from 'three'

// ── Helper contorno nero cartoon su mesh 3D ───────────────
export function withOutline(mesh: THREE.Mesh, thickness = 1.07) {
  const wrap = new THREE.Group()
  const outline = new THREE.Mesh(
    mesh.geometry,
    new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide }),
  )
  outline.scale.setScalar(thickness)
  wrap.add(mesh, outline)
  return wrap
}

// ── Texture rete metallica per campetto urbano ────────────
export function makeChainLinkTexture() {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 256
  const g = cv.getContext('2d')!
  g.clearRect(0, 0, cv.width, cv.height)
  g.strokeStyle = 'rgba(24, 26, 30, 0.78)'
  g.lineWidth = 3
  const step = 24
  for (let i = -cv.height; i <= cv.width + cv.height; i += step) {
    g.beginPath()
    g.moveTo(i, 0)
    g.lineTo(i + cv.height, cv.height)
    g.stroke()

    g.beginPath()
    g.moveTo(i, 0)
    g.lineTo(i - cv.height, cv.height)
    g.stroke()
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(14, 3)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// ── Texture finestre palazzi sullo sfondo ─────────────────
export function makeBuildingWindowsTexture() {
  const cv = document.createElement('canvas')
  cv.width = 128
  cv.height = 256
  const g = cv.getContext('2d')!
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, cv.width, cv.height)

  for (let y = 14; y < cv.height - 14; y += 26) {
    for (let x = 14; x < cv.width - 14; x += 26) {
      const lit = (x * 7 + y * 13) % 5 === 0
      g.fillStyle = lit ? '#FFE047' : '#23202E'
      g.fillRect(x, y, 14, 16)
    }
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(2, 3)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// ── Texture pallone da calcio a pentagoni bianco/nero ──────
export function makeSoccerBallTexture() {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 256
  const g = cv.getContext('2d')!

  g.fillStyle = '#FFFFFF'
  g.fillRect(0, 0, cv.width, cv.height)

  g.strokeStyle = '#111111'
  g.lineWidth = 3

  const drawPentagon = (cx: number, cy: number, r: number, fill: boolean) => {
    g.beginPath()
    for (let i = 0; i < 5; i++) {
      const ang = (i * 2 * Math.PI) / 5 - Math.PI / 2
      const x = cx + Math.cos(ang) * r
      const y = cy + Math.sin(ang) * r
      if (i === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.closePath()
    if (fill) {
      g.fillStyle = '#111111'
      g.fill()
    }
    g.stroke()
  }

  const cols = 6
  const rows = 3
  const cellW = cv.width / cols
  const cellH = cv.height / rows

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col <= cols; col++) {
      const offsetX = row % 2 === 1 ? cellW * 0.5 : 0
      const cx = col * cellW + offsetX
      const cy = (row + 0.5) * cellH
      drawPentagon(cx, cy, 22, true)
      drawPentagon(cx, cy, 42, false)
    }
  }

  const tex = new THREE.CanvasTexture(cv)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// ── Texture rete a maglia nera ─────────────────────────────
export function makeNetTexture() {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 64
  const g = cv.getContext('2d')!
  g.fillStyle = 'rgba(255, 255, 255, 0.45)'
  g.fillRect(0, 0, cv.width, cv.height)
  g.strokeStyle = '#111111'
  g.lineWidth = 3
  for (let x = 0; x <= cv.width; x += 16) {
    g.beginPath()
    g.moveTo(x, 0)
    g.lineTo(x, cv.height)
    g.stroke()
  }
  for (let y = 0; y <= cv.height; y += 16) {
    g.beginPath()
    g.moveTo(0, y)
    g.lineTo(cv.width, y)
    g.stroke()
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// ── Texture cartelloni sponsor stadio ──────────────────────
export function makeBannerTexture(text: string, bg: string) {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 100
  const g = cv.getContext('2d')!
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  const draw = () => {
    g.fillStyle = bg
    g.fillRect(0, 0, cv.width, cv.height)
    g.strokeStyle = '#111111'
    g.lineWidth = 10
    g.strokeRect(5, 5, cv.width - 10, cv.height - 10)
    g.fillStyle = '#111111'
    g.font = '800 56px "Barlow Condensed", "Arial Black", sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, cv.width / 2, cv.height / 2 + 3)
    tex.needsUpdate = true
  }
  draw()
  document.fonts?.ready.then(draw)
  return tex
}

// ── Targhetta nome stile card neo-brutalista ──────────────
export function makeLabel(text: string, color: number) {
  const cv = document.createElement('canvas')
  cv.width = 340
  cv.height = 88
  const g = cv.getContext('2d')!
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  const draw = () => {
    g.clearRect(0, 0, cv.width, cv.height)

    // Ombra dura offset
    g.fillStyle = '#111111'
    g.beginPath()
    g.roundRect(12, 14, 316, 62, 31)
    g.fill()

    // Sfondo colorato squadra + bordo nero
    g.fillStyle = '#' + color.toString(16).padStart(6, '0')
    g.strokeStyle = '#111111'
    g.lineWidth = 5
    g.beginPath()
    g.roundRect(6, 8, 316, 62, 31)
    g.fill()
    g.stroke()

    g.fillStyle = '#111111'
    g.font = '800 36px "Barlow Condensed", "Arial Black", sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text.toUpperCase().slice(0, 12), 164, 41)
    tex.needsUpdate = true
  }
  draw()
  document.fonts?.ready.then(draw)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }))
  s.scale.set(2.7, 0.7, 1)
  s.renderOrder = 10
  return s
}

// ── Texture pavimento a scacchiera bianco/nero per Arena Arcade ──
export function makeCheckerboardTexture() {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 256
  const g = cv.getContext('2d')!

  g.fillStyle = '#FFFFFF'
  g.fillRect(0, 0, 256, 256)

  g.fillStyle = '#141418'
  g.fillRect(0, 0, 128, 128)
  g.fillRect(128, 128, 128, 128)

  const tex = new THREE.CanvasTexture(cv)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(9, 12)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// ── Texture lamiera grecata / nervature verticali container ──
export function makeContainerTexture() {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 128
  const g = cv.getContext('2d')!

  g.fillStyle = '#FFFFFF'
  g.fillRect(0, 0, cv.width, cv.height)

  // Nervature verticali alternate luce/ombra
  const ribs = 16
  const rw = cv.width / ribs
  for (let i = 0; i < ribs; i++) {
    g.fillStyle = i % 2 === 0 ? 'rgba(0, 0, 0, 0.14)' : 'rgba(255, 255, 255, 0.16)'
    g.fillRect(i * rw, 12, rw * 0.55, cv.height - 24)
  }

  // Cornice strutturale del container e cerniere/chiusure
  g.strokeStyle = 'rgba(17, 17, 17, 0.45)'
  g.lineWidth = 8
  g.strokeRect(4, 4, cv.width - 8, cv.height - 8)

  g.fillStyle = 'rgba(17, 17, 17, 0.35)'
  g.fillRect(28, 12, 6, cv.height - 24)
  g.fillRect(cv.width - 34, 12, 6, cv.height - 24)

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// ── Texture strisce diagonali giallo cantiere / nero ─────
export function makeHazardStripeTexture() {
  const cv = document.createElement('canvas')
  cv.width = 128
  cv.height = 128
  const g = cv.getContext('2d')!

  g.fillStyle = '#FFE047'
  g.fillRect(0, 0, 128, 128)

  g.fillStyle = '#111111'
  for (let i = -128; i < 256; i += 32) {
    g.beginPath()
    g.moveTo(i, 0)
    g.lineTo(i + 16, 0)
    g.lineTo(i - 112, 128)
    g.lineTo(i - 128, 128)
    g.closePath()
    g.fill()
  }

  const tex = new THREE.CanvasTexture(cv)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(12, 1)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}