import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import PlayViewer from './play/PlayViewer'
import { loadPlayStats, pctCls } from '../lib/playStats'
import { toast } from '../lib/ui'

// 📣 Llamador de jugadas
// Pantalla completa para la cancha: el coach marca el número de la muñequera y
// aparece la jugada en grande (o la canta el celular). También sirve para practicar:
// "🎲 Al azar" canta un número, los jugadores la arman y después se muestra cuál era.
//
// La numeración es la del playbook (1, 2, 3… en el orden del playbook), igual que
// la muñequera impresa con todas sus jugadas.
// extraSources: fuentes armadas por quien lo abre, ej. [{ id:'block', name:'Jugadas del bloque', plays:[...] }]

const cacheKey = (teamId) => `ft_caller_${teamId}`

function speak(text) {
  try {
    const s = window.speechSynthesis
    if (!s) return
    s.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'es-AR'
    const v = s.getVoices().find(v => v.lang?.startsWith('es'))
    if (v) u.voice = v
    u.rate = 1.05
    s.speak(u)
  } catch { /* sin voz */ }
}

// canLog: el coach puede marcar si cada jugada "salió" o "no salió" (matchId / trainingId dicen dónde)
export default function PlayCaller({ teamId, onClose, extraSources = [], initialSource = null, canLog = false, matchId = null, trainingId = null, title = null }) {
  const [books, setBooks] = useState([])      // [{id, name, plays:[...] }]
  const [loading, setLoading] = useState(true)
  const [offline, setOffline] = useState(false)
  const [sourceId, setSourceId] = useState(initialSource)
  const [typed, setTyped] = useState('')      // número que se está marcando
  const [current, setCurrent] = useState(null)  // número llamado
  const [hidden, setHidden] = useState(false) // modo práctica: número sin mostrar la jugada
  const [voice, setVoice] = useState(true)
  const [history, setHistory] = useState([])  // números llamados, último primero
  const wakeLock = useRef(null)
  const [stats, setStats] = useState({})
  const [logged, setLogged] = useState({})    // número de llamada → true/false ya marcado
  const [callSeq, setCallSeq] = useState(0)   // cada llamada es una nueva oportunidad de marcar
  const [tally, setTally] = useState({ ok: 0, fail: 0 })

  useEffect(() => { load(); if (canLog) loadPlayStats(teamId).then(setStats) }, [teamId])

  // Pantalla siempre prendida mientras está abierto
  useEffect(() => {
    let alive = true
    const lock = async () => {
      try { if (alive && document.visibilityState === 'visible' && navigator.wakeLock) wakeLock.current = await navigator.wakeLock.request('screen') } catch { /* no soportado */ }
    }
    lock()
    document.addEventListener('visibilitychange', lock)
    return () => { alive = false; document.removeEventListener('visibilitychange', lock); wakeLock.current?.release?.() }
  }, [])

  async function load() {
    try {
      const { data: pb, error } = await supabase.from('playbooks').select('id, name').eq('team_id', teamId).order('created_at')
      if (error) throw error
      const ids = (pb || []).map(b => b.id)
      const { data: links } = ids.length
        ? await supabase.from('playbook_plays').select('playbook_id, play_id, order_index').in('playbook_id', ids).order('order_index')
        : { data: [] }
      const playIds = [...new Set((links || []).map(l => l.play_id))]
      const { data: ps } = playIds.length
        ? await supabase.from('plays').select('id, name, side, diagram, notes').in('id', playIds)
        : { data: [] }
      const byId = Object.fromEntries((ps || []).map(p => [p.id, p]))
      const list = (pb || []).map(b => ({
        id: b.id, name: b.name,
        plays: (links || []).filter(l => l.playbook_id === b.id)
          .sort((a, c) => a.order_index - c.order_index).map(l => byId[l.play_id]).filter(Boolean),
      })).filter(b => b.plays.length)
      setBooks(list)
      try { localStorage.setItem(cacheKey(teamId), JSON.stringify(list)) } catch { /* sin espacio */ }
    } catch {
      // Sin señal: la última copia guardada
      try { setBooks(JSON.parse(localStorage.getItem(cacheKey(teamId)) || '[]')); setOffline(true) } catch { /* nada */ }
    }
    setLoading(false)
  }

  const sources = useMemo(() => [...extraSources.filter(s => s.plays?.length), ...books], [extraSources, books])
  const source = sources.find(s => s.id === sourceId) || sources[0]
  const plays = source?.plays || []
  const play = current ? plays[current - 1] : null

  function call(n, { practice = false } = {}) {
    if (!n || n < 1 || n > plays.length) return
    setCurrent(n)
    setCallSeq(x => x + 1)
    setTyped('')
    setHidden(practice)
    setHistory(h => [n, ...h.filter(x => x !== n)].slice(0, 12))
    navigator.vibrate?.(40)
    if (voice) speak(practice ? `¡${n}! ¡${n}!` : `${n}, ${plays[n - 1].name}`)
  }

  async function logResult(success) {
    if (!play || logged[callSeq] !== undefined) return
    setLogged(l => ({ ...l, [callSeq]: success }))
    setTally(t => success ? { ...t, ok: t.ok + 1 } : { ...t, fail: t.fail + 1 })
    navigator.vibrate?.(20)
    const { error } = await supabase.from('play_results').insert({ play_id: play.id, team_id: teamId, success, match_id: matchId, training_id: trainingId })
    if (error) { toast('No se pudo guardar: ' + error.message); return }
    setStats(st => {
      const cur = st[play.id] || { tries: 0, ok: 0 }
      const tries = cur.tries + 1, ok = cur.ok + (success ? 1 : 0)
      return { ...st, [play.id]: { ...cur, tries, ok, pct: Math.round((ok / tries) * 100) } }
    })
  }

  function press(d) {
    const next = (typed + d).replace(/^0+/, '')
    if (!next || Number(next) > plays.length) return
    // Si con otro dígito ya no hay jugada posible, la llamamos directo
    if (Number(next) * 10 > plays.length) return call(Number(next))
    setTyped(next)
  }

  function random() {
    if (!plays.length) return
    let n
    do { n = 1 + Math.floor(Math.random() * plays.length) } while (plays.length > 1 && n === current)
    call(n, { practice: true })
  }

  const key = 'h-14 rounded-2xl bg-slate-800 active:bg-slate-600 text-3xl font-bold'

  return (
    <div className="fixed inset-0 z-40 bg-slate-950 overflow-y-auto">
      <div className="max-w-xl mx-auto p-4 space-y-3 pb-10">
        <div className="flex items-center justify-between gap-2">
          <button onClick={onClose} className="text-sm text-slate-400 hover:text-slate-200 shrink-0">✕ Cerrar</button>
          <h1 className="font-bold truncate">📣 {title || 'Llamador'}</h1>
          <button onClick={() => { setVoice(v => !v); if (!voice) speak('Voz activada') }} className="text-sm px-2 py-1 rounded-lg bg-slate-800 shrink-0" title="Cantar la jugada en voz alta">{voice ? '🗣️ Voz' : '🔇 Voz'}</button>
        </div>

        {offline && <p className="text-xs text-amber-300 bg-amber-950/40 border border-amber-800 rounded-lg px-3 py-2">📴 Sin señal: usando la última copia guardada del playbook.</p>}

        {loading ? <p className="text-slate-400 text-sm">Cargando playbooks…</p> : !sources.length ? (
          <p className="text-sm text-slate-400 bg-slate-900 border border-slate-800 rounded-xl p-4">Para usar el llamador armá un playbook con jugadas (📘 Playbook → 📚 Playbooks). El número de cada jugada es su lugar en el playbook, igual que en la muñequera.</p>
        ) : (
          <>
            <select value={source?.id} onChange={e => { setSourceId(e.target.value); setCurrent(null); setTyped(''); setHistory([]) }}
              className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm">
              {sources.map(s => <option key={s.id} value={s.id}>{s.name} ({s.plays.length})</option>)}
            </select>

            {/* Jugada llamada */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-3">
                <span className={`font-black tabular-nums leading-none ${typed ? 'text-amber-300' : 'text-emerald-300'}`} style={{ fontSize: 'clamp(56px, 18vw, 96px)' }}>
                  {typed || current || '–'}
                </span>
                <div className="flex-1 min-w-0">
                  {typed ? <p className="text-sm text-slate-400">Marcando… tocá ✓</p>
                    : play && hidden ? <p className="text-lg font-semibold text-slate-300">¿Cuál es? 🤔</p>
                    : play ? (
                      <>
                        <p className="text-2xl font-bold leading-tight truncate">{play.name}</p>
                        <p className="text-xs text-slate-400">
                          {play.side === 'offense' ? '⚔️ Ofensiva' : '🛡️ Defensa'}
                          {stats[play.id] && <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[10px] ${pctCls(stats[play.id].pct)}`}>📈 {stats[play.id].pct}% · {stats[play.id].tries}</span>}
                        </p>
                      </>
                    ) : <p className="text-sm text-slate-400">Marcá un número de la muñequera o tocá 🎲.</p>}
                </div>
              </div>
              {play && !typed && hidden && (
                <button onClick={() => setHidden(false)} className="w-full py-4 bg-emerald-700 hover:bg-emerald-600 font-bold text-lg">👀 Mostrar la jugada</button>
              )}
              {canLog && play && !typed && (
                logged[callSeq] === undefined ? (
                  <div className="grid grid-cols-2 border-t border-slate-800">
                    <button onClick={() => logResult(true)} className="py-3 bg-emerald-900/40 hover:bg-emerald-800/60 font-semibold">✅ Salió</button>
                    <button onClick={() => logResult(false)} className="py-3 bg-rose-900/30 hover:bg-rose-800/50 font-semibold border-l border-slate-800">❌ No salió</button>
                  </div>
                ) : (
                  <p className="text-center text-xs py-2 border-t border-slate-800 text-slate-400">
                    Anotado: {logged[callSeq] ? '✅ salió' : '❌ no salió'} · hoy {tally.ok}/{tally.ok + tally.fail}
                  </p>
                )
              )}
            </div>

            {/* Teclado */}
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => (
                <button key={d} onClick={() => press(String(d))} disabled={d > plays.length && !typed} className={`${key} disabled:opacity-25`}>{d}</button>
              ))}
              <button onClick={() => setTyped(t => t.slice(0, -1))} disabled={!typed} className={`${key} text-2xl disabled:opacity-25`}>⌫</button>
              <button onClick={() => press('0')} disabled={!typed} className={`${key} disabled:opacity-25`}>0</button>
              <button onClick={() => call(Number(typed))} disabled={!typed || Number(typed) > plays.length} className={`h-14 rounded-2xl bg-emerald-600 active:bg-emerald-500 text-3xl font-bold disabled:opacity-25`}>✓</button>
            </div>

            <button onClick={random} className="w-full py-4 rounded-2xl bg-gradient-to-r from-violet-700 to-indigo-700 active:from-violet-600 font-bold text-lg">
              🎲 Al azar <span className="text-sm font-normal text-violet-200">· canta el número y la muestra después</span>
            </button>

            {play && !typed && !hidden && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
                <PlayViewer key={`${source.id}-${current}`} diagram={play.diagram} className="rounded-none border-0" maxScale={1.8} animatable compactControls />
                {play.notes && <p className="px-4 py-2 text-xs text-slate-400 whitespace-pre-line">{play.notes}</p>}
              </div>
            )}

            {history.length > 1 && (
              <div>
                <p className="text-[11px] text-slate-500 mb-1">Últimas llamadas</p>
                <div className="flex flex-wrap gap-1.5">
                  {history.map(n => (
                    <button key={n} onClick={() => call(n)} className={`px-2.5 py-1 rounded-lg text-sm ${n === current ? 'bg-emerald-800 text-emerald-100' : 'bg-slate-800 text-slate-300'}`}>
                      <b>{n}</b> <span className="text-xs">{plays[n - 1]?.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Chuleta: todas las jugadas con su número */}
            <details className="bg-slate-900 border border-slate-800 rounded-xl">
              <summary className="px-4 py-2.5 text-sm text-slate-300 cursor-pointer">📋 Lista completa ({plays.length})</summary>
              <div className="px-2 pb-2 grid grid-cols-2 gap-1">
                {plays.map((p, i) => (
                  <button key={p.id} onClick={() => call(i + 1)} className="text-left text-sm px-2 py-1.5 rounded hover:bg-slate-800 truncate">
                    <b className="text-emerald-300 tabular-nums">{i + 1}</b> {p.name}
                  </button>
                ))}
              </div>
            </details>
          </>
        )}
      </div>
    </div>
  )
}
