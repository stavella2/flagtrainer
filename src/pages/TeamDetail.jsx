import { useEffect, useState } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { toLocalDateStr, TRAINING_STATUS, formatTrainingDate } from '../lib/utils'
import { useMembership, createInvite, shareLink } from '../lib/membership'
import TeamLeagues from '../components/TeamLeagues'
import StaffPanel from '../components/StaffPanel'
import CommsButtons from '../components/CommsButtons'
import { toast, confirmDialog, promptDialog } from '../lib/ui'

export default function TeamDetail() {
  const { teamId } = useParams()
  const nav = useNavigate()
  const membership = useMembership(teamId)
  const [team, setTeam] = useState(null)
  const [tab, setTab] = useState('players')
  const [players, setPlayers] = useState([])          // activos
  const [inactivePlayers, setInactivePlayers] = useState([])
  const [showInactive, setShowInactive] = useState(false)
  const [trainings, setTrainings] = useState([])
  const [attendanceRecords, setAttendanceRecords] = useState([])
  const [members, setMembers] = useState([])
  const [trainingRsvps, setTrainingRsvps] = useState([])
  const [showPast, setShowPast] = useState(false)
  const [loading, setLoading] = useState(true)
  const [invitingId, setInvitingId] = useState(null)
  const [showInvites, setShowInvites] = useState(false)
  const [invitedNow, setInvitedNow] = useState([])   // a quiénes ya les mandé link en esta visita
  const [selfPick, setSelfPick] = useState('')
  const [noPlay, setNoPlay] = useState(() => { try { return localStorage.getItem(`ft_noplay_${teamId}`) === '1' } catch { return false } })

  const [newPlayer, setNewPlayer] = useState({ name: '', number: '', position: '' })
  const [editingId, setEditingId] = useState(null)
  const [expandedPlayer, setExpandedPlayer] = useState(null)
  
  // Estado para el selector de lesión
  const [editingInjury, setEditingInjury] = useState(null)

  useEffect(() => { load() }, [teamId])

  async function load() {
    setLoading(true)
    const [{ data: t }, { data: p }, { data: tr }, { data: m }] = await Promise.all([
      supabase.from('teams').select('*').eq('id', teamId).single(),
      supabase.from('players').select('*').eq('team_id', teamId).order('name'),
      supabase.from('trainings').select('*').eq('team_id', teamId).order('date', { ascending: false }),
      supabase.from('team_members').select('id, user_id, roles, player_id, profiles(full_name)').eq('team_id', teamId),
    ])
    setMembers(m || [])
    
    const { data: att } = await supabase
      .from('attendance')
      .select('*, trainings!inner(team_id, status)')
      .eq('trainings.team_id', teamId)
      .eq('trainings.status', 'done')

    // Confirmaciones de los próximos entrenamientos publicados (para mostrar cuántos van)
    const today = toLocalDateStr()
    const upcomingIds = (tr || []).filter(x => x.status === 'published' && x.date >= today).map(x => x.id)
    const { data: rs } = upcomingIds.length
      ? await supabase.from('rsvps').select('training_id, status').in('training_id', upcomingIds)
      : { data: [] }
    setTrainingRsvps(rs || [])

    setTeam(t); setPlayers((p || []).filter(x => x.active !== false)); setInactivePlayers((p || []).filter(x => x.active === false)); setTrainings(tr || []); setAttendanceRecords(att || [])
    setLoading(false)
  }

  async function handleSubmitPlayer(e) {
    e.preventDefault()
    if (!newPlayer.name.trim()) return toast('El nombre es obligatorio')

    const playerData = {
      name: newPlayer.name.trim(),
      number: newPlayer.number ? parseInt(newPlayer.number) : null,
      position: newPlayer.position || null,
    }

    if (editingId) {
      const { error } = await supabase.from('players').update(playerData).eq('id', editingId)
      if (error) return toast(error.message)
      setEditingId(null)
    } else {
      const { error } = await supabase.from('players').insert({ ...playerData, team_id: teamId })
      if (error) return toast(error.message)
    }
    
    setNewPlayer({ name: '', number: '', position: '' })
    load()
  }

  function handleEditClick(p) {
    setNewPlayer({ name: p.name, number: p.number || '', position: p.position || '' })
    setEditingId(p.id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function cancelEdit() {
    setEditingId(null)
    setNewPlayer({ name: '', number: '', position: '' })
  }

  // Dar de baja: deja de aparecer (plantel, entrenamientos, ranking) pero se conserva su historial
  async function deactivatePlayer(p) {
    if (!await confirmDialog(`¿Dar de baja a ${p.name}?\nDeja de aparecer en el plantel, los entrenamientos y el ranking. Su historial se guarda y lo podés reactivar cuando quieras.`, { okText: 'Dar de baja', danger: false })) return
    const { error } = await supabase.from('players').update({ active: false }).eq('id', p.id)
    if (error) return toast('⚠️ ' + error.message)
    toast(`${p.name} quedó dado de baja`)
    load()
  }

  async function reactivatePlayer(p) {
    const { error } = await supabase.from('players').update({ active: true }).eq('id', p.id)
    if (error) return toast('⚠️ ' + error.message)
    toast(`✅ ${p.name} volvió al plantel`)
    load()
  }

  async function deletePlayerForever(p) {
    if (!await confirmDialog(`¿Borrar a ${p.name} para siempre?\nSe pierde TODO su historial: asistencia, confirmaciones y calificaciones. No se puede deshacer.`, { okText: 'Borrar para siempre', danger: true })) return
    const { error } = await supabase.from('players').delete().eq('id', p.id)
    if (error) return toast('⚠️ ' + error.message)
    load()
  }

  async function createTraining() {
    const { data, error } = await supabase.from('trainings').insert({
      team_id: teamId, date: toLocalDateStr(), status: 'draft',
    }).select().single()
    if (error) return toast(error.message)
    nav(`/coach/team/${teamId}/training/${data.id}`)
  }

  function getPlayerStats(playerId) {
    const records = attendanceRecords.filter(a => a.player_id === playerId)
    const total = records.length
    const present = records.filter(r => r.status === 'present' || r.status === 'late').length
    const absent = records.filter(r => r.status === 'absent').length
    const injured = records.filter(r => r.status === 'injured').length
    
    const sortedRecords = records.map(r => {
      const training = trainings.find(t => t.id === r.training_id)
      return { ...r, date: training?.date }
    }).sort((a, b) => new Date(b.date) - new Date(a.date))

    let streak = 0
    for (const r of sortedRecords) {
      if (r.status === 'present' || r.status === 'late') streak++
      else break
    }

    const percentage = total > 0 ? Math.round((present / total) * 100) : 0
    return { total, present, absent, injured, percentage, streak }
  }

  const notify = (text) => toast(text)

  // Genera un link de invitación personal para que el jugador cree su cuenta
  async function invitePlayer(p) {
    setInvitingId(p.id)
    try {
      const link = await createInvite({ teamId, playerId: p.id })
      const r = await shareLink(link, `${p.name}, sumate a ${team.name} en FlagTrainer`)
      if (r === 'copied') notify(`✅ Link para ${p.name} copiado. Mandáselo por WhatsApp.`)
      else if (r === 'failed') await promptDialog('Copiá este link y mandáselo:', { defaultValue: link, okText: 'Listo' })
      if (r !== 'cancelled') setInvitedNow(list => [...new Set([...list, p.id])])
    } catch (e) {
      toast(e.message)
    }
    setInvitingId(null)
  }

  // Un coach que también juega: vincula su cuenta con su ficha (sin segunda cuenta)
  async function linkSelf(p) {
    if (!await confirmDialog(`¿Vos sos ${p.name}? Tu cuenta queda vinculada a esta ficha: vas a poder confirmar asistencia y ver tu perfil de jugador, sin perder tu rol de coach.`)) return
    const { data, error } = await supabase.rpc('link_self_to_player', { p_player: p.id })
    if (error) return toast(error.message)
    if (data?.error) return toast(data.error)
    notify(`🙋 Listo, ahora también sos ${p.name} en el plantel`)
    setTimeout(() => window.location.reload(), 1200)
  }

  // Solo coaches: si un jugador entra acá, lo mandamos a su vista
  if (!membership.loading && !membership.isCoach) {
    return <Navigate to={membership.isMember ? `/team/${teamId}` : '/coach'} replace />
  }
  if (loading || membership.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!team) return <div className="p-6 text-red-400">Equipo no encontrado</div>

  const coachCount = members.filter(m => m.roles.length > 0).length

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-5">
      <button onClick={() => nav('/coach')} className="text-sm text-slate-400 hover:text-slate-200">← Volver</button>
      <div className="flex items-center gap-3">
        {team.logo_url ? (
          <img src={team.logo_url} alt="Logo" className="w-12 h-12 rounded-full object-cover border border-slate-700" />
        ) : (
          <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center text-xl border border-slate-700">🏈</div>
        )}
        <div>
          <h1 className="text-2xl font-bold">{team.name}</h1>
        </div>
      </div>

      <div className="flex gap-2">
        <button onClick={() => setTab('players')} className={`flex-1 py-2 px-1 rounded-lg text-sm font-medium transition ${tab === 'players' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>Jugadores ({players.length})</button>
        <button onClick={() => setTab('trainings')} className={`flex-1 py-2 px-1 rounded-lg text-sm font-medium transition ${tab === 'trainings' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>Entrenamientos ({trainings.length})</button>
        <button onClick={() => setTab('staff')} className={`flex-1 py-2 px-1 rounded-lg text-sm font-medium transition ${tab === 'staff' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>Staff ({coachCount})</button>
      </div>

      <CommsButtons teamId={teamId} isCoach />

      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => nav(`/team/${teamId}/playbook`)} className="py-3 rounded-lg bg-slate-900 border border-slate-700 hover:border-emerald-600 font-semibold transition">
          📘 Playbook
        </button>
        <button onClick={() => nav(`/coach/team/${teamId}/ratings`)} className="py-3 rounded-lg bg-slate-900 border border-slate-700 hover:border-emerald-600 font-semibold transition">
          📊 Habilidades
        </button>
        <button onClick={() => nav(`/team/${teamId}/quiz`)} className="py-2.5 rounded-lg bg-slate-900 border border-amber-800/70 hover:border-amber-500 text-sm font-semibold transition">
          🧠 Quiz
        </button>
        <button onClick={() => nav(`/team/${teamId}/calendario`)} className="py-2.5 rounded-lg bg-slate-900 border border-sky-800/70 hover:border-sky-500 text-sm font-semibold transition">
          📆 Calendario
        </button>
      </div>

      <TeamLeagues teamId={teamId} isHead={membership.isHead} isCoach playerId={membership.playerId} />

      {membership.playerId && (
        <button onClick={() => nav(`/team/${teamId}`)} className="w-full text-xs py-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200">
          🏃 Ver mi vista de jugador
        </button>
      )}

      {tab === 'staff' && (
        <StaffPanel
          teamId={teamId}
          teamName={team.name}
          members={members}
          isHead={membership.isHead}
          currentUserId={membership.userId}
          onChange={load}
          notify={notify}
        />
      )}

      {tab === 'players' && (
        <>
          {/* COACH QUE TAMBIÉN JUEGA */}
          {!membership.playerId && !noPlay && (() => {
            const free = players.filter(p => !members.some(m => m.player_id === p.id))
            return (
              <div className="bg-amber-950/30 border border-amber-800 rounded-xl p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">🙋 ¿Vos también jugás?</p>
                    <p className="text-[11px] text-slate-400">
                      {free.length
                        ? 'Elegí tu ficha del plantel y queda vinculada a tu cuenta de coach. No hace falta otra cuenta.'
                        : 'Primero agregate como jugador en el formulario de abajo, y después elegí tu ficha acá.'}
                    </p>
                  </div>
                  <button
                    onClick={() => { try { localStorage.setItem(`ft_noplay_${teamId}`, '1') } catch { /* sin storage */ } setNoPlay(true) }}
                    className="text-[11px] text-slate-500 hover:text-slate-300 shrink-0"
                  >No juego ✕</button>
                </div>
                {free.length > 0 && (
                  <div className="flex gap-2">
                    <select value={selfPick} onChange={e => setSelfPick(e.target.value)} className="flex-1 min-w-0 px-2 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm">
                      <option value="">Elegí tu ficha…</option>
                      {free.map(p => <option key={p.id} value={p.id}>{p.number != null ? `#${p.number} ` : ''}{p.name}</option>)}
                    </select>
                    <button
                      onClick={() => linkSelf(players.find(p => p.id === selfPick))} disabled={!selfPick}
                      className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-sm font-semibold disabled:opacity-40 shrink-0"
                    >Soy yo</button>
                  </div>
                )}
              </div>
            )
          })()}

          {/* INVITACIONES */}
          {players.length > 0 && (() => {
            const pending = players.filter(p => !members.some(m => m.player_id === p.id))
            return (
              <div className="bg-sky-950/40 border border-sky-800 rounded-xl p-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">📱 {players.length - pending.length} de {players.length} jugadores tienen cuenta</p>
                    {pending.length > 0 && <p className="text-[11px] text-slate-400">Invitalos para que confirmen asistencia, vean el playbook y usen el chat.</p>}
                  </div>
                  {pending.length > 0 && (
                    <button onClick={() => setShowInvites(s => !s)} className="shrink-0 text-sm px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 font-semibold">
                      {showInvites ? 'Cerrar' : '📲 Invitar'}
                    </button>
                  )}
                </div>
                {showInvites && pending.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-slate-400 leading-snug">
                      Cada jugador recibe un <strong>link personal</strong>: lo abre, crea su cuenta con su email y queda vinculado a su ficha (con sus estadísticas).
                      En el celular se abre el menú para mandarlo por WhatsApp; en la compu se copia. Vence en 7 días y sirve para una sola persona.
                    </p>
                    {pending.map(p => (
                      <div key={p.id} className="flex items-center justify-between gap-2 bg-slate-900 rounded-lg px-3 py-2">
                        <span className="text-sm">{p.number != null && <span className="text-slate-500">#{p.number} </span>}{p.name}</span>
                        <button
                          onClick={() => invitePlayer(p)} disabled={invitingId === p.id}
                          className={`text-xs px-3 py-1.5 rounded-lg font-medium disabled:opacity-50 ${invitedNow.includes(p.id) ? 'bg-slate-800 text-sky-300' : 'bg-sky-600 hover:bg-sky-500 text-white'}`}
                        >
                          {invitingId === p.id ? 'Generando…' : invitedNow.includes(p.id) ? '✓ Enviado · otra vez' : 'Enviar link'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })()}

          <form onSubmit={handleSubmitPlayer} className={`border rounded-xl p-4 space-y-3 transition ${editingId ? 'bg-amber-950/30 border-amber-600' : 'bg-slate-900 border-slate-800'}`}>
            <div className="flex justify-between items-center border-b border-slate-800 pb-2">
              <p className="text-sm font-medium">{editingId ? '✏️ Editando jugador' : 'Agregar jugador'}</p>
              {editingId && <button type="button" onClick={cancelEdit} className="text-xs text-slate-400 hover:text-white">Cancelar</button>}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Nombre" required value={newPlayer.name} onChange={e => setNewPlayer({ ...newPlayer, name: e.target.value })} className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700" />
              <input placeholder="Posición (opcional)" value={newPlayer.position} onChange={e => setNewPlayer({ ...newPlayer, position: e.target.value })} className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700" />
            </div>
            <input placeholder="Número de camiseta (opcional)" type="number" value={newPlayer.number} onChange={e => setNewPlayer({ ...newPlayer, number: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700" />
            <button className={`w-full py-2 mt-2 rounded-lg font-medium transition ${editingId ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'}`}>
              {editingId ? 'Guardar Cambios' : '+ Agregar'}
            </button>
          </form>

          <div className="space-y-2">
            {players.map(p => {
              const stats = getPlayerStats(p.id)
              const isExpanded = expandedPlayer === p.id
              const isInjured = p.injured_until && new Date(p.injured_until) >= new Date(new Date().setHours(0,0,0,0))
              const isEditingThisInjury = editingInjury === p.id
              const hasAccount = members.some(m => m.player_id === p.id)

              return (
                <div key={p.id} className={`border rounded-xl overflow-hidden transition ${isInjured ? 'bg-rose-950/20 border-rose-900' : 'bg-slate-900 border-slate-800'}`}>
                  <div className="p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {p.number && <span className="bg-slate-800 text-slate-300 text-xs px-2 py-0.5 rounded">#{p.number}</span>}
                        {p.name}
                        {isInjured && <span className="text-rose-400 text-xs font-normal">| 🤕 Lesionado</span>}
                      </p>
                      {hasAccount && <p className="text-[10px] text-emerald-400 mt-1">📱 Tiene cuenta</p>}
                      {p.position && <p className="text-xs text-slate-500 mt-1">{p.position}</p>}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1 ml-auto">
                      {!hasAccount && (
                        <button onClick={() => invitePlayer(p)} disabled={invitingId === p.id} className="text-xs bg-sky-900/60 hover:bg-sky-800 text-sky-300 px-2 py-1.5 rounded transition disabled:opacity-50" title="Mandarle el link para que cree su cuenta">📲 Invitar</button>
                      )}
                      <button onClick={() => setExpandedPlayer(isExpanded ? null : p.id)} className={`text-xs px-2 py-1.5 rounded transition ${isExpanded ? 'bg-emerald-700 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>📊</button>
                      <button onClick={() => handleEditClick(p)} className="text-xs bg-slate-800 hover:bg-slate-700 text-amber-400 px-2 py-1.5 rounded transition">✏️</button>
                      <button onClick={() => setEditingInjury(isEditingThisInjury ? null : p.id)} className={`text-xs px-2 py-1.5 rounded transition ${isInjured ? 'bg-rose-900 text-rose-200 hover:bg-rose-800' : 'bg-slate-800 hover:bg-slate-700 text-slate-400'}`} title="Marcar lesión">🤕</button>
                      <button onClick={() => deactivatePlayer(p)} className="text-xs text-rose-400 hover:text-rose-300 px-2 py-1.5" title="Dar de baja">✕</button>
                    </div>
                  </div>

                  {/* SELECTOR DE LESIÓN EN LÍNEA */}
                  {isEditingThisInjury && (
                    <div className="bg-slate-950 p-3 border-t border-slate-800 flex items-center gap-2">
                      <input 
                        type="date" 
                        defaultValue={p.injured_until || ''} 
                        onChange={async (e) => {
                          const { error } = await supabase.from('players').update({ injured_until: e.target.value || null }).eq('id', p.id)
                          if (error) toast('⚠️ No se pudo guardar la lesión: ' + error.message)
                          setEditingInjury(null)
                          load()
                        }}
                        className="bg-slate-800 border border-slate-700 text-sm px-2 py-1.5 rounded text-white outline-none"
                      />
                      <span className="text-xs text-slate-400">¿Hasta cuándo estará lesionado?</span>
                    </div>
                  )}

                  {/* Panel de Estadísticas Desplegable */}
                  {isExpanded && (
                    <div className="bg-slate-950 p-4 border-t border-slate-800 grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <p className="text-slate-500 text-xs mb-1">Asistencia total</p>
                        <p className="font-bold text-lg">{stats.percentage}%</p>
                        <p className="text-xs text-slate-400">{stats.present} de {stats.total} entrenos</p>
                      </div>
                      <div>
                        <p className="text-slate-500 text-xs mb-1">Racha actual</p>
                        <p className="font-bold text-lg text-amber-400">🔥 {stats.streak}</p>
                        <p className="text-xs text-slate-400">entrenos seguidos</p>
                      </div>
                      <div className="col-span-2 flex gap-4 border-t border-slate-800 pt-2 mt-1">
                        <p className="text-xs text-emerald-400">✅ {stats.present} Presentes</p>
                        <p className="text-xs text-rose-400">❌ {stats.absent} Faltas</p>
                        <p className="text-xs text-amber-400">🤕 {stats.injured} Lesiones</p>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {inactivePlayers.length > 0 && (
            <div className="space-y-2">
              <button onClick={() => setShowInactive(v => !v)} className="w-full flex items-center justify-between text-xs text-slate-500 uppercase tracking-wide py-1">
                <span>De baja ({inactivePlayers.length})</span><span>{showInactive ? '▲' : '▼'}</span>
              </button>
              {showInactive && inactivePlayers.map(p => (
                <div key={p.id} className="bg-slate-900/50 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-slate-400">{p.number != null && <span className="text-slate-600">#{p.number} </span>}{p.name}</span>
                  <div className="flex gap-1 ml-auto">
                    <button onClick={() => reactivatePlayer(p)} className="text-xs px-3 py-1.5 rounded bg-emerald-800 hover:bg-emerald-700">Reactivar</button>
                    <button onClick={() => deletePlayerForever(p)} className="text-xs px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-rose-400" title="Borrar para siempre">🗑️</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'trainings' && (() => {
        const today = toLocalDateStr()
        const upcoming = trainings.filter(t => t.date >= today).sort((a, b) => (a.date + (a.start_time || '')).localeCompare(b.date + (b.start_time || '')))
        const past = trainings.filter(t => t.date < today)
        const card = (t, isNext = false) => {
          const st = TRAINING_STATUS[t.status] || TRAINING_STATUS.draft
          const rs = trainingRsvps.filter(r => r.training_id === t.id)
          const count = (v) => rs.filter(r => r.status === v).length
          return (
            <div key={t.id} onClick={() => nav(`/coach/team/${teamId}/training/${t.id}`)} className="bg-slate-900 border border-slate-800 rounded-xl p-4 cursor-pointer hover:border-emerald-600 transition">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{formatTrainingDate(t.date)}</p>
                <span className={`text-xs px-2 py-1 rounded-full shrink-0 ${st.cls}`}>{st.label}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-sm text-slate-400">
                {t.start_time && <span>🕐 {t.start_time.slice(0, 5)}</span>}
                {t.location && <span>📍 {t.location}</span>}
                {t.status === 'published' && t.date >= today && (
                  <span className="text-xs ml-auto">✅ {count('yes')} · ❔ {count('maybe')} · ❌ {count('no')} · ⏳ {Math.max(0, players.filter(p => p.active !== false).length - rs.length)}</span>
                )}
              </div>
              {isNext && (
                <button
                  onClick={(e) => { e.stopPropagation(); nav(`/coach/team/${teamId}/training/${t.id}/live`) }}
                  className="mt-3 w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-sm font-semibold"
                >▶️ Modo cancha</button>
              )}
            </div>
          )
        }
        return (
          <>
            <button onClick={createTraining} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold">+ Nuevo entrenamiento</button>
            <div className="space-y-2">
              <p className="text-xs text-slate-500 uppercase tracking-wide">Próximos</p>
              {upcoming.length === 0 && <p className="text-sm text-slate-500 text-center py-4">No hay entrenamientos programados.</p>}
              {upcoming.map((t, i) => card(t, i === 0))}
            </div>
            {past.length > 0 && (
              <div className="space-y-2">
                <button onClick={() => setShowPast(s => !s)} className="w-full flex items-center justify-between text-xs text-slate-500 uppercase tracking-wide py-1">
                  <span>Anteriores ({past.length})</span><span>{showPast ? '▲' : '▼'}</span>
                </button>
                {showPast && past.map(t => card(t))}
              </div>
            )}
          </>
        )
      })()}
    </div>
  )
}