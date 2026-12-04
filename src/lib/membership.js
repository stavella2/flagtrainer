import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export const COACH_ROLES = [
  { value: 'head_coach',     label: 'Head Coach',               color: 'bg-amber-900 text-amber-200' },
  { value: 'coach_training', label: 'Coach de entrenamiento',   color: 'bg-emerald-900 text-emerald-200' },
  { value: 'coach_offense',  label: 'Coach de ofensiva',        color: 'bg-sky-900 text-sky-200' },
  { value: 'coach_defense',  label: 'Coach de defensa',         color: 'bg-rose-900 text-rose-200' },
]

export const roleInfo = (value) => COACH_ROLES.find(r => r.value === value) || { value, label: value, color: 'bg-slate-800 text-slate-300' }

export const isCoachRoles = (roles) => Array.isArray(roles) && roles.length > 0

// Quién edita jugadas: Head Coach + el coach del lado correspondiente
export const canEditSide = (roles = [], side) =>
  roles.includes('head_coach') || roles.includes(side === 'offense' ? 'coach_offense' : 'coach_defense')

// Quién arma playbooks: Head Coach, coach de ofensiva o de defensa
export const canManagePlaybooks = (roles = []) =>
  ['head_coach', 'coach_offense', 'coach_defense'].some(r => roles.includes(r))

// Todas las membresías del usuario actual, con los datos del equipo
export async function getMyMemberships() {
  // getSession lee la sesión guardada en el celular (rápido y funciona sin señal);
  // la seguridad real la controla la base de datos con cada consulta
  const { data: { session } } = await supabase.auth.getSession()
  const user = session?.user
  if (!user) return { user: null, memberships: [] }
  const { data, error } = await supabase
    .from('team_members')
    .select('id, team_id, roles, player_id, teams(*), players(name, number)')
    .eq('user_id', user.id)
  if (error) console.error(error)
  return { user, memberships: data || [] }
}

// Membresía del usuario actual en un equipo concreto
export function useMembership(teamId) {
  const [state, setState] = useState({ loading: true, membership: null, userId: null })

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      const user = session?.user
      if (!user) { if (!cancelled) setState({ loading: false, membership: null, userId: null }); return }
      const key = `ft_m_${user.id}_${teamId}`
      const { data, error } = await supabase
        .from('team_members')
        .select('id, team_id, roles, player_id')
        .eq('team_id', teamId)
        .eq('user_id', user.id)
        .maybeSingle()
      let membership = data
      if (error) {
        // Sin señal: usamos la última membresía conocida para no sacar al usuario de la pantalla
        try { membership = JSON.parse(localStorage.getItem(key) || 'null') } catch { membership = null }
      } else {
        try { data ? localStorage.setItem(key, JSON.stringify(data)) : localStorage.removeItem(key) } catch { /* sin storage */ }
      }
      if (!cancelled) setState({ loading: false, membership, userId: user.id, offline: !!error })
    })()
    return () => { cancelled = true }
  }, [teamId])

  const roles = state.membership?.roles || []
  return {
    ...state,
    roles,
    isMember: !!state.membership,
    isCoach: isCoachRoles(roles),
    isHead: roles.includes('head_coach'),
    playerId: state.membership?.player_id || null,
  }
}

// Comparte un link: en el celular abre el menú de compartir (WhatsApp, etc.),
// en la compu lo copia al portapapeles. Devuelve 'shared' | 'copied' | 'failed'.
export async function shareLink(url, text) {
  if (navigator.share) {
    try { await navigator.share({ title: 'FlagTrainer', text, url }); return 'shared' }
    catch (e) { if (e?.name === 'AbortError') return 'cancelled' }
  }
  try { await navigator.clipboard.writeText(url); return 'copied' }
  catch { return 'failed' }
}

export async function createInvite({ teamId, playerId = null, roles = [] }) {
  const { data, error } = await supabase
    .from('team_invites')
    .insert({ team_id: teamId, player_id: playerId, roles })
    .select('code')
    .single()
  if (error) throw error
  return `${window.location.origin}/join/${data.code}`
}
