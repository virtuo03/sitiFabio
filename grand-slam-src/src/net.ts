import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const hasSupabase = Boolean(url && key)

export const supabase = createClient(url ?? 'http://invalid.local', key ?? 'missing', {
  realtime: { params: { eventsPerSecond: 40 } },
})

export type Team = 'A' | 'B'

/** Tipi di colpo. 'smash' è deciso dall'host (palla alta + buon tempismo), non si può richiedere dal telefono. */
export type ShotKind = 'normal' | 'lob' | 'drop' | 'smash' | 'super'

/** Livello della CPU. */
export type Difficulty = 'easy' | 'normal' | 'pro'

export const CPU_LEVELS: { id: Difficulty; label: string }[] = [
  { id: 'easy', label: 'Facile' },
  { id: 'normal', label: 'Normale' },
  { id: 'pro', label: 'Pro' },
]

export interface PlayerInfo {
  id: string
  name: string
  character: string
  joinedAt: number
}

export interface RosterPlayer extends PlayerInfo {
  team: Team
  leader: boolean
}

export interface Roster {
  phase: 'lobby' | 'playing'
  players: RosterPlayer[]
  cpu?: Difficulty
}

export interface StateMsg {
  phase: 'serve' | 'rally' | 'point' | 'ended'
  pts: [string, string]
  games: [number, number]
  server: Team
  serverId: string
  message: string
  lastShotBy?: string
  shotFeedback?: string
  /** Carica del super tiro per ogni giocatore (0..1). */
  charge?: Record<string, number>
  matchPoint?: Team | null
}

export function openRoom(code: string, presenceKey: string) {
  return supabase.channel(`room:${code}`, {
    config: { broadcast: { self: false }, presence: { key: presenceKey } },
  })
}

export function makeCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  let s = ''
  for (let i = 0; i < 4; i++) s += letters[Math.floor(Math.random() * letters.length)]
  return s
}

export function playerId(): string {
  let id = sessionStorage.getItem('gs-player-id')
  if (!id) {
    id = Math.random().toString(36).slice(2, 10)
    sessionStorage.setItem('gs-player-id', id)
  }
  return id
}