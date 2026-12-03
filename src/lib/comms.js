import { useEffect, useRef, useState, useCallback } from 'react'
import { supabase } from './supabase'

export const CHANNELS = {
  team:    { label: 'Chat del equipo', icon: '💬' },
  coaches: { label: 'Chat de coaches', icon: '🔒' },
}

export async function markRead(teamId, channel) {
  await supabase.rpc('mark_read', { p_team: teamId, p_channel: channel })
}

// Contadores de no leídos (novedades, chat del equipo, chat de coaches).
// Se actualizan solos cuando llega algo nuevo.
export function useUnread(teamId) {
  const [counts, setCounts] = useState({ news: 0, team: 0, coaches: 0 })
  const timer = useRef(null)

  const refresh = useCallback(async () => {
    const { data } = await supabase.rpc('get_unread_counts', { p_team: teamId })
    if (data) setCounts(data)
  }, [teamId])

  useEffect(() => {
    refresh()
    const later = () => { clearTimeout(timer.current); timer.current = setTimeout(refresh, 400) }
    const ch = supabase
      .channel(`unread-${teamId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `team_id=eq.${teamId}` }, later)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'posts', filter: `team_id=eq.${teamId}` }, later)
      .subscribe()
    // Al volver a la app (por ejemplo, desde otra pestaña) refrescamos
    const onFocus = () => refresh()
    window.addEventListener('focus', onFocus)
    return () => {
      clearTimeout(timer.current)
      supabase.removeChannel(ch)
      window.removeEventListener('focus', onFocus)
    }
  }, [teamId, refresh])

  return { counts, refresh }
}

// Nombres y roles de todos los miembros del equipo: { [user_id]: { name, isCoach, number } }
export function useTeamPeople(teamId) {
  const [people, setPeople] = useState({})
  useEffect(() => {
    supabase
      .from('team_members')
      .select('user_id, roles, player_id, profiles(full_name), players(number)')
      .eq('team_id', teamId)
      .then(({ data }) => {
        const map = {}
        for (const m of data || []) {
          map[m.user_id] = {
            name: m.profiles?.full_name || 'Sin nombre',
            isCoach: m.roles.length > 0,
            number: m.players?.number ?? null,
          }
        }
        setPeople(map)
      })
  }, [teamId])
  return people
}

// "hace 5 min", "ayer 18:30", "12/11 09:15"
export function formatWhen(iso) {
  const d = new Date(iso)
  const now = new Date()
  const diffMin = Math.floor((now - d) / 60000)
  const hhmm = d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })
  if (diffMin < 1) return 'recién'
  if (diffMin < 60) return `hace ${diffMin} min`
  const sameDay = d.toDateString() === now.toDateString()
  if (sameDay) return `hoy ${hhmm}`
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return `ayer ${hhmm}`
  return `${d.toLocaleDateString('es', { day: '2-digit', month: '2-digit' })} ${hhmm}`
}

export function dayLabel(iso) {
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return 'Hoy'
  const y = new Date(now); y.setDate(now.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return 'Ayer'
  return d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })
}
