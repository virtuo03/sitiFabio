// ─────────────────────────────────────────────────────────────
//  I TUOI PERSONAGGI
//  Per ognuno metti il file public/models/<id>.glb.
//  Se il file non c'è, viene mostrato un omino provvisorio.
// ─────────────────────────────────────────────────────────────
export interface CharacterDef {
  id: string
  name: string
  blurb: string
  color: string // colore del personaggio provvisorio e della scheda
  model: string // percorso del file .glb
  scale: number // scala del modello (1 = alto circa 1.9 metri)
  yaw: number // rotazione in radianti se il tuo modello non guarda verso +Z
  speed: number // metri al secondo (5-9)
  power: number // moltiplicatore della potenza (0.8-1.25)
  precision: number // 0-1: più alta = tiri più precisi
}

const modelUrl = (id: string) => `${import.meta.env.BASE_URL}models/${id}.glb`

export const CHARACTERS: CharacterDef[] = [
  { id: 'ugo', name: 'Ugo', blurb: 'Il campione di casa', color: '#ffc94d', model: modelUrl('ugo'), scale: 1, yaw: 0, speed: 7.2, power: 1.05, precision: 0.85 },
  { id: 'Kimono', name: 'Kimono', blurb: 'Velocissimo, tiri leggeri', color: '#f2c230', model: modelUrl('Kimono'), scale: 1, yaw: 0, speed: 8.2, power: 0.9, precision: 0.72 },
  { id: 'alien', name: 'alien', blurb: 'Lento ma devastante', color: '#e5484d', model: modelUrl('alien'), scale: 1, yaw: 0, speed: 5.8, power: 1.2, precision: 0.6 },
  { id: 'Ninja_Sand', name: 'Ninja Sand', blurb: 'Chirurgico, mai fuori', color: '#3e9bff', model: modelUrl('Ninja_Sand'), scale: 1, yaw: 0, speed: 6.6, power: 1.0, precision: 0.95 },
  { id: 'Pirate', name: 'Pirate', blurb: 'Il giusto equilibrio', color: '#6fd18c', model: modelUrl('Pirate'), scale: 1, yaw: 0, speed: 7.0, power: 1.0, precision: 0.8 },
  { id: 'Knight', name: 'Knight', blurb: 'Tiri potenti ma imprecisi', color: '#b0e0ff', model: modelUrl('Knight'), scale: 1, yaw: 0, speed: 6.8, power: 1.15, precision: 0.65 },
  { id: 'Wizard', name: 'Wizard', blurb: 'Magico, sempre presente', color: '#8b4513', model: modelUrl('Wizard'), scale: 1, yaw: 0, speed: 7.5, power: 1.1, precision: 0.85 },
]

export const getChar = (id: string): CharacterDef => CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]
