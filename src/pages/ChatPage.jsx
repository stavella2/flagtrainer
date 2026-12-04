import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership } from '../lib/membership'
import { useTeamPeople, markRead, dayLabel, CHANNELS } from '../lib/comms'
import { toast, confirmDialog } from '../lib/ui'

const PAGE = 200

// /team/:teamId/chat/:channel — chat del equipo ('team') o de coaches ('coaches'), en tiempo real
export default function ChatPage() {
  const { teamId, channel } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)
  const people = useTeamPeople(teamId)
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [selected, setSelected] = useState(null)   // mensaje tocado (para borrar)
  const [hasMore, setHasMore] = useState(false)     // hay mensajes más viejos para cargar
  const [loadingOlder, setLoadingOlder] = useState(false)
  const scrollRef = useRef(null)
  const stickToBottom = useRef(true)
  const readTimer = useRef(null)

  const allowed = channel === 'team' ? m.isMember : channel === 'coaches' ? m.isCoach : false

  const markReadSoon = () => {
    clearTimeout(readTimer.current)
    readTimer.current = setTimeout(() => markRead(teamId, channel), 500)
  }

  useEffect(() => {
    if (!allowed) return
    setLoading(true)
    setMessages([])
    load()
    markRead(teamId, channel)

    const ch = supabase
      .channel(`chat-${teamId}-${channel}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `team_id=eq.${teamId}` }, (payload) => {
        const msg = payload.new
        if (msg.channel !== channel) return
        setMessages(ms => ms.some(x => x.id === msg.id) ? ms : [...ms, msg])
        markReadSoon()
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (payload) => {
        setMessages(ms => ms.filter(x => x.id !== payload.old.id))
      })
      .subscribe()

    return () => {
      clearTimeout(readTimer.current)
      supabase.removeChannel(ch)
      markRead(teamId, channel)
    }
  }, [allowed, teamId, channel])

  async function load() {
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('team_id', teamId)
      .eq('channel', channel)
      .order('created_at', { ascending: false })
      .limit(PAGE)
    if (error) console.error(error)
    stickToBottom.current = true
    setHasMore((data || []).length === PAGE)
    setMessages((data || []).reverse())
    setLoading(false)
  }

  // Trae los mensajes anteriores al más viejo que se ve, sin mover la pantalla
  async function loadOlder() {
    if (!messages.length) return
    setLoadingOlder(true)
    const el = scrollRef.current
    const prevHeight = el.scrollHeight
    const { data, error } = await supabase
      .from('messages').select('*')
      .eq('team_id', teamId).eq('channel', channel)
      .lt('created_at', messages[0].created_at)
      .order('created_at', { ascending: false })
      .limit(PAGE)
    setLoadingOlder(false)
    if (error) return toast('⚠️ No se pudieron cargar: ' + error.message)
    stickToBottom.current = false
    setHasMore((data || []).length === PAGE)
    setMessages(ms => [...(data || []).reverse(), ...ms])
    requestAnimationFrame(() => { el.scrollTop = el.scrollHeight - prevHeight })
  }

  // Bajamos al último mensaje si el usuario ya estaba abajo de todo
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  }, [messages])

  function onScroll() {
    const el = scrollRef.current
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  async function send(e) {
    e?.preventDefault()
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    const { data, error } = await supabase
      .from('messages')
      .insert({ team_id: teamId, channel, author_id: m.userId, body })
      .select()
      .single()
    setSending(false)
    if (error) return toast('No se pudo enviar: ' + error.message)
    setText('')
    stickToBottom.current = true
    setMessages(ms => ms.some(x => x.id === data.id) ? ms : [...ms, data])
  }

  function onKeyDown(e) {
    // Enter envía; Shift+Enter hace un salto de línea
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  async function remove(msg) {
    setSelected(null)
    if (!await confirmDialog('¿Borrar este mensaje?')) return
    const { error } = await supabase.from('messages').delete().eq('id', msg.id)
    if (error) return toast(error.message)
    setMessages(ms => ms.filter(x => x.id !== msg.id))
  }

  if (m.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!m.isMember) return <Navigate to="/coach" replace />
  if (!allowed) return <Navigate to={`/team/${teamId}/chat/team`} replace />

  const info = CHANNELS[channel]
  const backTo = m.isCoach ? `/coach/team/${teamId}` : `/team/${teamId}`

  return (
    <div className="max-w-xl mx-auto flex flex-col" style={{ height: '100dvh' }}>
      {/* Encabezado */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800 bg-slate-950">
        <button onClick={() => nav(backTo)} className="text-sm text-slate-400 hover:text-slate-200">←</button>
        <div>
          <h1 className="font-bold leading-tight">{info.icon} {info.label}</h1>
          {channel === 'coaches' && <p className="text-[11px] text-slate-500">Solo el staff ve este chat</p>}
        </div>
      </div>

      {/* Mensajes */}
      <div ref={scrollRef} onScroll={onScroll} onClick={() => setSelected(null)} className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {loading && <p className="text-center text-sm text-slate-500">Cargando…</p>}
        {!loading && hasMore && (
          <div className="flex justify-center pb-2">
            <button onClick={(e) => { e.stopPropagation(); loadOlder() }} disabled={loadingOlder} className="text-xs px-3 py-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-50">
              {loadingOlder ? 'Cargando…' : '⬆️ Ver mensajes anteriores'}
            </button>
          </div>
        )}
        {!loading && messages.length === 0 && (
          <p className="text-center text-sm text-slate-500 py-10">Todavía no hay mensajes. ¡Escribí el primero!</p>
        )}
        {messages.map((msg, i) => {
          const prev = messages[i - 1]
          const mine = msg.author_id === m.userId
          const author = people[msg.author_id]
          const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(msg.created_at).toDateString()
          const sameAuthor = prev && !newDay && prev.author_id === msg.author_id &&
            (new Date(msg.created_at) - new Date(prev.created_at)) < 5 * 60000
          const canDelete = mine || m.isHead
          const time = new Date(msg.created_at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })

          return (
            <div key={msg.id}>
              {newDay && (
                <div className="flex justify-center my-3">
                  <span className="text-[11px] text-slate-400 bg-slate-900 px-3 py-1 rounded-full capitalize">{dayLabel(msg.created_at)}</span>
                </div>
              )}
              <div className={`flex ${mine ? 'justify-end' : 'justify-start'} ${sameAuthor ? '' : 'mt-2'}`}>
                <div
                  onClick={(e) => { e.stopPropagation(); if (canDelete) setSelected(selected === msg.id ? null : msg.id) }}
                  className={`max-w-[80%] rounded-2xl px-3 py-1.5 ${mine ? 'bg-emerald-700 text-white rounded-br-sm' : 'bg-slate-800 text-slate-100 rounded-bl-sm'}`}
                >
                  {!mine && !sameAuthor && (
                    <p className="text-[11px] font-semibold text-emerald-300 mb-0.5">
                      {author?.name || 'Ex miembro'}
                      {author?.number != null && <span className="text-slate-400 font-normal"> #{author.number}</span>}
                      {author?.isCoach && <span className="ml-1 text-[9px] px-1 py-px rounded bg-emerald-900 text-emerald-200 font-normal">Coach</span>}
                    </p>
                  )}
                  <p className="text-sm whitespace-pre-line break-words">{msg.body}</p>
                  <p className={`text-[10px] text-right ${mine ? 'text-emerald-200/70' : 'text-slate-500'}`}>{time}</p>
                </div>
              </div>
              {selected === msg.id && (
                <div className={`flex ${mine ? 'justify-end' : 'justify-start'} mt-1`}>
                  <button onClick={(e) => { e.stopPropagation(); remove(msg) }} className="text-xs text-rose-400 bg-slate-900 border border-slate-700 px-3 py-1 rounded-full">🗑️ Borrar mensaje</button>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Escribir */}
      <form onSubmit={send} className="flex items-end gap-2 px-3 py-3 border-t border-slate-800 bg-slate-950" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
        <textarea
          rows={1} value={text} onChange={e => setText(e.target.value)} onKeyDown={onKeyDown}
          maxLength={2000} placeholder="Escribí un mensaje…"
          className="flex-1 px-3 py-2 rounded-2xl bg-slate-800 border border-slate-700 text-sm outline-none focus:border-emerald-500 resize-none max-h-32"
          style={{ fieldSizing: 'content' }}
        />
        <button disabled={!text.trim() || sending} className="w-10 h-10 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 flex items-center justify-center text-lg shrink-0" aria-label="Enviar">➤</button>
      </form>
    </div>
  )
}
