import { createClient, type RealtimeChannel } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const hasSupabase = Boolean(url && key)

const supabase = hasSupabase
  ? createClient(url!, key!, { realtime: { params: { eventsPerSecond: 40 } } })
  : null

export type Team = 'A' | 'B'
export type ShotKind = 'normal' | 'lob' | 'drop' | 'smash' | 'super'
export type Difficulty = 'easy' | 'normal' | 'pro'
export type MatchLength = 'blitz' | 'standard' | 'tournament'
export type StadiumId = 'arena' | 'rooftop' | 'arcade'| 'harbor'

export const CPU_LEVELS: { id: Difficulty; label: string }[] = [
  { id: 'easy', label: 'Facile' },
  { id: 'normal', label: 'Normale' },
  { id: 'pro', label: 'Pro' },
]

export const MATCH_LENGTHS: { id: MatchLength; label: string; desc: string }[] = [
  { id: 'blitz', label: 'Lampo', desc: 'Tie-break 7 pt' },
  { id: 'standard', label: 'Standard', desc: '3 Game' },
  { id: 'tournament', label: 'Torneo', desc: '5 Game' },
]

export const STADIUMS: { id: StadiumId; label: string }[] = [
  { id: 'arena', label: '🏟️' },
  { id: 'rooftop', label: '🏙️' },
  { id: 'arcade', label: '🕹️' },
  { id: 'harbor', label: '🚢' },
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
  length?: MatchLength
  stadium?: StadiumId
}

export interface StateMsg {
  phase: 'serve' | 'rally' | 'point' | 'ended'
  pts: [string, string]
  games: [number, number]
  server: Team
  serverId: string
  message: string
  lastShotBy: string
  shotFeedback: string
  charge: Record<string, number>
  matchPoint: Team | null
}

export function openRoom(code: string, presenceKey: string): RealtimeChannel {
  if (!supabase) throw new Error('Configura VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY')
  return supabase.channel(`room:${code.toUpperCase()}`, { config: { presence: { key: presenceKey } } })
}

export function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  let s = ''
  for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)]
  return s
}

export function playerId() {
  let id = sessionStorage.getItem('gs-id')
  if (!id) {
    id = Math.random().toString(36).slice(2, 10)
    sessionStorage.setItem('gs-id', id)
  }
  return id
}