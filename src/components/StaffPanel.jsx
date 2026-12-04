import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { COACH_ROLES, roleInfo, createInvite, shareLink } from '../lib/membership'
import { toast, confirmDialog } from '../lib/ui'

// Pestaña "Staff": coaches del equipo, sus roles e invitaciones.
// Solo el Head Coach puede invitar coaches, cambiar roles y sacar gente.
export default function StaffPanel({ teamId, teamName, members, isHead, currentUserId, onChange, notify }) {
  const coaches = members.filter(m => m.roles.length > 0)
  const headCount = coaches.filter(m => m.roles.includes('head_coach')).length

  const [editingId, setEditingId] = useState(null)
  const [editRoles, setEditRoles] = useState([])
  const [inviteRoles, setInviteRoles] = useState(['coach_training'])
  const [inviteLink, setInviteLink] = useState('')
  const [busy, setBusy] = useState(false)

  const toggle = (list, value) => list.includes(value) ? list.filter(v => v !== value) : [...list, value]

  function startEdit(m) {
    setEditingId(m.id)
    setEditRoles(m.roles)
  }

  async function saveRoles(m) {
    if (m.roles.includes('head_coach') && !editRoles.includes('head_coach') && headCount <= 1) {
      return toast('El equipo tiene que tener al menos un Head Coach.')
    }
    if (editRoles.length === 0 && !m.player_id) {
      return toast('Si le sacás todos los roles, usá "Quitar del equipo".')
    }
    const { error } = await supabase.from('team_members').update({ roles: editRoles }).eq('id', m.id)
    if (error) return toast(error.message)
    setEditingId(null)
    onChange()
  }

  async function removeMember(m) {
    if (m.roles.includes('head_coach') && headCount <= 1) {
      return toast('No podés quitar al único Head Coach del equipo.')
    }
    const name = m.profiles?.full_name || 'este coach'
    if (!await confirmDialog(`¿Quitar a ${name} del staff?`)) return
    // Si además es jugador, solo le sacamos los roles de coach
    const { error } = m.player_id
      ? await supabase.from('team_members').update({ roles: [] }).eq('id', m.id)
      : await supabase.from('team_members').delete().eq('id', m.id)
    if (error) return toast(error.message)
    onChange()
  }

  async function generateInvite() {
    if (inviteRoles.length === 0) return toast('Elegí al menos un rol')
    setBusy(true)
    try {
      const link = await createInvite({ teamId, roles: inviteRoles })
      setInviteLink(link)
    } catch (e) {
      toast(e.message)
    }
    setBusy(false)
  }

  async function share() {
    const r = await shareLink(inviteLink, `Te invito a sumarte al staff de ${teamName} en FlagTrainer`)
    if (r === 'copied') notify('✅ Link copiado')
    else if (r === 'failed') notify('No se pudo copiar, copialo a mano')
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {coaches.map(m => {
          const isMe = m.user_id === currentUserId
          const isEditing = editingId === m.id
          return (
            <div key={m.id} className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">
                    {m.profiles?.full_name || 'Sin nombre'}
                    {isMe && <span className="text-xs text-slate-500 font-normal"> (vos)</span>}
                    {m.player_id && <span className="text-xs text-slate-500 font-normal"> · también juega</span>}
                  </p>
                  {!isEditing && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {m.roles.map(r => (
                        <span key={r} className={`text-[10px] px-2 py-0.5 rounded-full ${roleInfo(r).color}`}>{roleInfo(r).label}</span>
                      ))}
                    </div>
                  )}
                </div>
                {isHead && !isEditing && (
                  <div className="flex gap-1 shrink-0">
                    <button onClick={() => startEdit(m)} className="text-xs bg-slate-800 hover:bg-slate-700 text-amber-400 px-2 py-1.5 rounded">✏️</button>
                    {!isMe && <button onClick={() => removeMember(m)} className="text-xs text-rose-400 hover:text-rose-300 px-2 py-1.5">✕</button>}
                  </div>
                )}
              </div>

              {isEditing && (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 gap-1">
                    {COACH_ROLES.map(r => (
                      <label key={r.value} className="flex items-center gap-2 text-xs bg-slate-800 rounded px-2 py-1.5 cursor-pointer">
                        <input type="checkbox" checked={editRoles.includes(r.value)} onChange={() => setEditRoles(toggle(editRoles, r.value))} />
                        {r.label}
                      </label>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setEditingId(null)} className="flex-1 py-1.5 text-xs rounded bg-slate-800 hover:bg-slate-700">Cancelar</button>
                    <button onClick={() => saveRoles(m)} className="flex-1 py-1.5 text-xs rounded bg-emerald-600 hover:bg-emerald-500 font-medium">Guardar</button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {isHead ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <p className="text-sm font-medium">Invitar a un coach</p>
          <div className="grid grid-cols-2 gap-1">
            {COACH_ROLES.map(r => (
              <label key={r.value} className="flex items-center gap-2 text-xs bg-slate-800 rounded px-2 py-1.5 cursor-pointer">
                <input type="checkbox" checked={inviteRoles.includes(r.value)} onChange={() => { setInviteRoles(toggle(inviteRoles, r.value)); setInviteLink('') }} />
                {r.label}
              </label>
            ))}
          </div>
          {!inviteLink ? (
            <button onClick={generateInvite} disabled={busy} className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-medium disabled:opacity-50">
              {busy ? 'Generando…' : 'Generar link de invitación'}
            </button>
          ) : (
            <div className="space-y-2">
              <p className="text-xs font-mono break-all bg-slate-950 border border-slate-800 rounded p-2 text-slate-300">{inviteLink}</p>
              <button onClick={share} className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-medium">📤 Compartir / copiar link</button>
              <p className="text-[11px] text-slate-500 text-center">Sirve para una sola persona y vence en 7 días.</p>
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs text-slate-500 text-center">Solo el Head Coach puede invitar coaches y cambiar roles.</p>
      )}
    </div>
  )
}
