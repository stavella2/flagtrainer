import { useEffect, useRef, useState } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership } from '../lib/membership'
import { useTeamPeople, markRead, formatWhen } from '../lib/comms'
import { toast, confirmDialog } from '../lib/ui'

const EMOJIS = ['👍', '🔥']

// Convierte los links del texto en enlaces clickeables
function Linkify({ text }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g)
  return parts.map((p, i) =>
    /^https?:\/\//.test(p)
      ? <a key={i} href={p} target="_blank" rel="noreferrer" className="text-emerald-400 underline break-all">{p}</a>
      : <span key={i}>{p}</span>
  )
}

// /team/:teamId/news — novedades del equipo
export default function NewsPage() {
  const { teamId } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)
  const people = useTeamPeople(teamId)
  const [posts, setPosts] = useState([])
  const [loading, setLoading] = useState(true)

  // Composer (solo coaches)
  const [body, setBody] = useState('')
  const [pin, setPin] = useState(false)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [publishing, setPublishing] = useState(false)
  const fileRef = useRef(null)

  useEffect(() => {
    if (!m.isMember) return
    load()
    markRead(teamId, 'news')
    const ch = supabase
      .channel(`news-${teamId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posts', filter: `team_id=eq.${teamId}` }, () => {
        load()
        markRead(teamId, 'news')
      })
      .subscribe()
    return () => { supabase.removeChannel(ch); markRead(teamId, 'news') }
  }, [m.isMember, teamId])

  async function load() {
    const { data, error } = await supabase
      .from('posts')
      .select('*, post_reactions(emoji, user_id)')
      .eq('team_id', teamId)
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) console.error(error)
    setPosts(data || [])
    setLoading(false)
  }

  function pickFile(e) {
    const f = e.target.files?.[0]
    if (!f) return
    if (f.size > 8 * 1024 * 1024) return toast('La imagen pesa más de 8 MB')
    setFile(f)
    setPreview(URL.createObjectURL(f))
  }

  function clearFile() {
    setFile(null); setPreview(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  async function publish(e) {
    e.preventDefault()
    if (!body.trim()) return
    setPublishing(true)
    let image_url = null
    if (file) {
      const ext = file.name.split('.').pop().toLowerCase()
      const path = `${teamId}/${Date.now()}.${ext}`
      const { error: upErr } = await supabase.storage.from('posts').upload(path, file)
      if (upErr) { setPublishing(false); return toast('No se pudo subir la imagen: ' + upErr.message) }
      image_url = supabase.storage.from('posts').getPublicUrl(path).data.publicUrl
    }
    const { error } = await supabase.from('posts').insert({
      team_id: teamId, author_id: m.userId, body: body.trim(), image_url, pinned: pin,
    })
    setPublishing(false)
    if (error) return toast(error.message)
    setBody(''); setPin(false); clearFile()
    load()
  }

  async function toggleReaction(post, emoji) {
    const mine = post.post_reactions.some(r => r.user_id === m.userId && r.emoji === emoji)
    // Actualizamos en pantalla al instante y después en la base
    setPosts(ps => ps.map(p => p.id !== post.id ? p : {
      ...p,
      post_reactions: mine
        ? p.post_reactions.filter(r => !(r.user_id === m.userId && r.emoji === emoji))
        : [...p.post_reactions, { emoji, user_id: m.userId }],
    }))
    const q = mine
      ? supabase.from('post_reactions').delete().eq('post_id', post.id).eq('user_id', m.userId).eq('emoji', emoji)
      : supabase.from('post_reactions').insert({ post_id: post.id, user_id: m.userId, emoji })
    const { error } = await q
    if (error) { toast(error.message); load() }
  }

  async function togglePin(post) {
    const { error } = await supabase.from('posts').update({ pinned: !post.pinned }).eq('id', post.id)
    if (error) return toast(error.message)
    load()
  }

  async function remove(post) {
    if (!await confirmDialog('¿Borrar esta novedad?')) return
    const { error } = await supabase.from('posts').delete().eq('id', post.id)
    if (error) return toast(error.message)
    // Si tenía foto, la borramos del almacenamiento también
    if (post.image_url) {
      const path = post.image_url.split('/storage/v1/object/public/posts/')[1]
      if (path) await supabase.storage.from('posts').remove([decodeURIComponent(path)])
    }
    load()
  }

  if (m.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!m.isMember) return <Navigate to="/coach" replace />

  const backTo = m.isCoach ? `/coach/team/${teamId}` : `/team/${teamId}`

  return (
    <div className="max-w-xl mx-auto p-5 space-y-4">
      <button onClick={() => nav(backTo)} className="text-sm text-slate-400 hover:text-slate-200">← Volver</button>
      <h1 className="text-2xl font-bold">📰 Novedades</h1>

      {m.isCoach && (
        <form onSubmit={publish} className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
          <textarea
            rows={3} value={body} onChange={e => setBody(e.target.value)}
            placeholder="Escribí una novedad para el equipo…"
            className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm outline-none focus:border-emerald-500 resize-none"
          />
          {preview && (
            <div className="relative">
              <img src={preview} alt="" className="max-h-48 rounded-lg border border-slate-700" />
              <button type="button" onClick={clearFile} className="absolute top-1 left-1 bg-black/70 text-white text-xs px-2 py-1 rounded">✕ Quitar</button>
            </div>
          )}
          <div className="flex items-center gap-2">
            <label className="text-xs px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer">
              📷 Foto
              <input ref={fileRef} type="file" accept="image/*" onChange={pickFile} className="hidden" />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-300">
              <input type="checkbox" checked={pin} onChange={e => setPin(e.target.checked)} /> 📌 Fijar arriba
            </label>
            <button disabled={publishing || !body.trim()} className="ml-auto px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold disabled:opacity-40">
              {publishing ? 'Publicando…' : 'Publicar'}
            </button>
          </div>
        </form>
      )}

      {loading && <p className="text-slate-400 text-sm">Cargando…</p>}
      {!loading && posts.length === 0 && (
        <p className="text-sm text-slate-500 text-center py-10">Todavía no hay novedades.</p>
      )}

      <div className="space-y-3">
        {posts.map(p => {
          const author = people[p.author_id]
          const canDelete = p.author_id === m.userId || m.isHead
          return (
            <article key={p.id} className={`bg-slate-900 border rounded-xl p-4 space-y-3 ${p.pinned ? 'border-amber-700' : 'border-slate-800'}`}>
              <header className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">
                    {author?.name || 'Coach'}
                    {author?.isCoach && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-900 text-emerald-300 font-normal">Coach</span>}
                  </p>
                  <p className="text-[11px] text-slate-500">{formatWhen(p.created_at)}{p.pinned && ' · 📌 Fijada'}</p>
                </div>
                {m.isCoach && (
                  <div className="flex gap-1 shrink-0">
                    <button onClick={() => togglePin(p)} className="text-xs px-2 py-1 rounded bg-slate-800 hover:bg-slate-700" title={p.pinned ? 'Desfijar' : 'Fijar arriba'}>{p.pinned ? '📍' : '📌'}</button>
                    {canDelete && <button onClick={() => remove(p)} className="text-xs px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-rose-400">🗑️</button>}
                  </div>
                )}
              </header>

              <p className="text-sm text-slate-200 whitespace-pre-line break-words"><Linkify text={p.body} /></p>

              {p.image_url && (
                <a href={p.image_url} target="_blank" rel="noreferrer">
                  <img src={p.image_url} alt="" loading="lazy" className="w-full max-h-96 object-cover rounded-lg border border-slate-800" />
                </a>
              )}

              <footer className="flex gap-2">
                {EMOJIS.map(e => {
                  const list = p.post_reactions.filter(r => r.emoji === e)
                  const mine = list.some(r => r.user_id === m.userId)
                  return (
                    <button
                      key={e} onClick={() => toggleReaction(p, e)}
                      title={list.map(r => people[r.user_id]?.name).filter(Boolean).join(', ')}
                      className={`text-sm px-3 py-1 rounded-full border transition ${mine ? 'bg-emerald-900/60 border-emerald-600' : 'bg-slate-800 border-slate-700 hover:border-slate-500'}`}
                    >
                      {e} {list.length > 0 && <span className="text-xs text-slate-300">{list.length}</span>}
                    </button>
                  )
                })}
              </footer>
            </article>
          )
        })}
      </div>
    </div>
  )
}
