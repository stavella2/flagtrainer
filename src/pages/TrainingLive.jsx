import { useEffect, useRef, useState } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership } from '../lib/membership'
import { addMinutes } from '../lib/utils'
import { BLOCK_LABELS } from '../components/TrainingBlocks'
import DrillViewer from '../components/DrillViewer'
import PlayViewer from '../components/play/PlayViewer'
import PlayCaller from '../components/PlayCaller'

const fmt = (sec) => {
  const s = Math.max(0, Math.round(sec))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

// Sonido: los celulares (sobre todo iPhone) solo dejan sonar una página si el audio
// se "despierta" con un toque del usuario. Por eso lo creamos al tocar Empezar
// y después lo reutilizamos para el pitido final.
let audioCtx = null
function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)()
    if (audioCtx.state === 'suspended') audioCtx.resume()
    // Un sonido mudo para terminar de habilitarlo en iOS
    const o = audioCtx.createOscillator(), g = audioCtx.createGain()
    g.gain.value = 0; o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.01)
  } catch { /* sin audio */ }
}
function beep(times = 3, freq = 880) {
  try {
    if (!audioCtx) return
    for (let i = 0; i < times; i++) {
      const t = audioCtx.currentTime + i * 0.35
      const o = audioCtx.createOscillator(), g = audioCtx.createGain()
      o.frequency.value = freq; o.type = 'square'; o.connect(g); g.connect(audioCtx.destination)
      g.gain.setValueAtTime(0.35, t)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28)
      o.start(t); o.stop(t + 0.3)
    }
  } catch { /* sin audio */ }
}

// /coach/team/:teamId/training/:trainingId/live — el entrenamiento en la cancha, bloque por bloque
export default function TrainingLive() {
  const { teamId, trainingId } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)
  const [training, setTraining] = useState(null)
  const [blocks, setBlocks] = useState([])
  const [plays, setPlays] = useState({})
  const [idx, setIdx] = useState(0)
  const [remaining, setRemaining] = useState(0)   // segundos
  const [running, setRunning] = useState(false)
  const [finished, setFinished] = useState(false) // terminó el tiempo del bloque actual
  const [offline, setOffline] = useState(false)   // usando la copia guardada (sin señal)
  const [loadError, setLoadError] = useState(false)
  const [sound, setSound] = useState(true)
  const [caller, setCaller] = useState(false)     // 📣 llamador de jugadas abierto
  const warned = useRef(false)                    // ya avisó que queda 1 minuto
  const endAt = useRef(null)                      // momento en que termina el bloque (ms)
  const wakeLock = useRef(null)

  useEffect(() => { if (m.isCoach) load() }, [m.isCoach, trainingId])

  async function load() {
    const key = `ft_live_${trainingId}`
    const [{ data: t, error: tErr }, { data: b }] = await Promise.all([
      supabase.from('trainings').select('*').eq('id', trainingId).single(),
      supabase.from('training_blocks').select('*').eq('training_id', trainingId).order('order_index'),
    ])

    if (tErr || !t) {
      // Sin señal: usamos la copia guardada la última vez que se abrió con conexión
      let cached = null
      try { cached = JSON.parse(localStorage.getItem(key) || 'null') } catch { /* sin storage */ }
      if (cached) {
        setOffline(true)
        setTraining(cached.training); setBlocks(cached.blocks); setPlays(cached.plays || {})
        setRemaining((cached.blocks?.[0]?.duration_min || 0) * 60)
      } else {
        setLoadError(true)
      }
      return
    }

    setTraining(t); setBlocks(b || [])
    setRemaining((b?.[0]?.duration_min || 0) * 60)
    const ids = [...new Set((b || []).flatMap(x => x.play_ids || []))]
    let playMap = {}
    if (ids.length) {
      const { data: ps } = await supabase.from('plays').select('id, name, diagram, notes').in('id', ids)
      playMap = Object.fromEntries((ps || []).map(p => [p.id, p]))
      setPlays(playMap)
    }
    // Guardamos una copia para poder usar el modo cancha aunque se corte la señal
    try { localStorage.setItem(key, JSON.stringify({ training: t, blocks: b || [], plays: playMap, savedAt: Date.now() })) } catch { /* sin espacio */ }
  }

  // Cronómetro: calculamos contra la hora real para que no se atrase si el celular se pausa
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => {
      const left = (endAt.current - Date.now()) / 1000
      if (left <= 0) {
        setRemaining(0); setRunning(false); setFinished(true)
        if (sound) beep(4, 880)
        navigator.vibrate?.([400, 150, 400, 150, 400])
      } else {
        // Aviso cortito cuando falta 1 minuto (si el bloque dura más de 2)
        if (!warned.current && left <= 60 && left > 58 && sound && (blocks[idx]?.duration_min || 0) > 2) { warned.current = true; beep(1, 660) }
        setRemaining(left)
      }
    }, 250)
    return () => clearInterval(t)
  }, [running, sound, idx, blocks])

  // Mantener la pantalla prendida mientras corre
  useEffect(() => {
    async function lock() {
      try { if (running && navigator.wakeLock) wakeLock.current = await navigator.wakeLock.request('screen') } catch { /* no soportado */ }
    }
    lock()
    return () => { wakeLock.current?.release?.(); wakeLock.current = null }
  }, [running])

  function play() {
    if (remaining <= 0) return
    unlockAudio()
    endAt.current = Date.now() + remaining * 1000
    setRunning(true); setFinished(false)
  }
  function pause() { setRunning(false) }
  function addMinute() {
    if (running) endAt.current += 60000
    setRemaining(r => r + 60); setFinished(false)
  }
  function goTo(i) {
    if (i < 0 || i >= blocks.length) return
    warned.current = false
    setIdx(i); setRunning(false); setFinished(false)
    setRemaining((blocks[i].duration_min || 0) * 60)
  }
  function nextAndStart() {
    const i = idx + 1
    if (i >= blocks.length) return
    unlockAudio()
    goTo(i)
    endAt.current = Date.now() + (blocks[i].duration_min || 0) * 60000
    setRunning(true)
  }

  if (m.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!m.isCoach && !offline) return <Navigate to={m.isMember ? `/team/${teamId}` : '/coach'} replace />
  if (loadError) return <div className="p-6 text-slate-400">No hay conexión y este entrenamiento todavía no se guardó en el celular. Abrilo una vez con señal y después va a andar sin internet.</div>
  if (!training) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!blocks.length) return <div className="p-6 text-slate-400">Este entrenamiento no tiene bloques.</div>

  const b = blocks[idx]
  const next = blocks[idx + 1]
  const total = (b.duration_min || 0) * 60
  const pct = total ? (1 - remaining / total) * 100 : 100
  const totalAll = blocks.reduce((s, x) => s + (x.duration_min || 0), 0)
  const doneMin = blocks.slice(0, idx).reduce((s, x) => s + (x.duration_min || 0), 0) + (total - remaining) / 60
  const start = training.start_time?.slice(0, 5)
  const linked = (b.play_ids || []).map(id => plays[id]).filter(Boolean)
  const warn = running && remaining <= 60

  return (
    <div className="max-w-xl mx-auto p-4 space-y-4 pb-10">
      <div className="flex items-center justify-between">
        <button onClick={() => nav(`/coach/team/${teamId}/training/${trainingId}`)} className="text-sm text-slate-400 hover:text-slate-200">← Salir del modo cancha</button>
        <span className="text-xs text-slate-500">Bloque {idx + 1} de {blocks.length}</span>
      </div>

      <button onClick={() => setCaller(true)} className="w-full py-2.5 rounded-xl bg-slate-900 border border-violet-800 hover:border-violet-500 text-sm font-semibold">
        📣 Llamador de jugadas <span className="text-xs font-normal text-slate-400">· el cronómetro sigue corriendo</span>
      </button>
      {caller && (
        <PlayCaller
          teamId={teamId} onClose={() => setCaller(false)} canLog trainingId={trainingId}
          extraSources={linked.length ? [{ id: 'block', name: `Jugadas del bloque: ${b.title}`, plays: linked }] : []}
        />
      )}

      {offline && (
        <p className="text-xs text-amber-300 bg-amber-950/40 border border-amber-800 rounded-lg px-3 py-2">📴 Sin señal: estás usando la copia guardada en el celular. El cronómetro funciona igual.</p>
      )}

      {/* Progreso total del entrenamiento */}
      <div className="flex gap-0.5">
        {blocks.map((x, i) => (
          <button key={x.id} onClick={() => goTo(i)} className="h-2 rounded-full transition"
            style={{ flex: Math.max(1, x.duration_min || 1), background: i < idx ? '#059669' : i === idx ? '#34d399' : '#1e293b' }}
            title={x.title} />
        ))}
      </div>
      <p className="text-[11px] text-slate-500 text-center">{Math.floor(doneMin)} de {totalAll} min{start && ` · termina ${addMinutes(start, totalAll)}`}</p>

      {/* Bloque actual + cronómetro */}
      <div className={`rounded-2xl border p-5 text-center space-y-3 transition ${finished ? 'bg-rose-950/50 border-rose-600 animate-pulse' : warn ? 'bg-amber-950/40 border-amber-700' : 'bg-slate-900 border-slate-800'}`}>
        <p className="text-sm text-slate-400">{BLOCK_LABELS[b.type] || b.type}</p>
        <h1 className="text-2xl font-bold">{b.title}</h1>
        <p className={`font-mono font-bold tabular-nums leading-none ${finished ? 'text-rose-300' : warn ? 'text-amber-300' : 'text-white'}`} style={{ fontSize: 'clamp(64px, 22vw, 120px)' }}>
          {finished ? '¡Tiempo!' : fmt(remaining)}
        </p>
        <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="grid grid-cols-4 gap-2 pt-1">
          <button onClick={() => goTo(idx - 1)} disabled={idx === 0} className="py-3 rounded-xl bg-slate-800 text-xl disabled:opacity-30">⏮</button>
          {running
            ? <button onClick={pause} className="col-span-2 py-3 rounded-xl bg-amber-600 text-xl font-bold">⏸ Pausa</button>
            : <button onClick={play} disabled={remaining <= 0} className="col-span-2 py-3 rounded-xl bg-emerald-600 text-xl font-bold disabled:opacity-40">▶ {remaining < total ? 'Seguir' : 'Empezar'}</button>}
          <button onClick={() => goTo(idx + 1)} disabled={!next} className="py-3 rounded-xl bg-slate-800 text-xl disabled:opacity-30">⏭</button>
        </div>
        <div className="flex flex-wrap gap-2 justify-center">
          <button onClick={addMinute} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800">+1 min</button>
          <button onClick={() => { setSound(v => !v); unlockAudio() }} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800" title="Sonido al terminar cada bloque">{sound ? '🔊' : '🔇'}</button>
          <button onClick={() => { unlockAudio(); beep(1, 880) }} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800" title="Probar el sonido">Probar sonido</button>
          {finished && next && <button onClick={nextAndStart} className="text-sm px-4 py-1.5 rounded-lg bg-emerald-600 font-semibold">Siguiente: {next.title} ▶</button>}
          {finished && !next && <span className="text-sm text-emerald-300">🏁 ¡Fin del entrenamiento!</span>}
        </div>
      </div>

      {/* Contenido del bloque */}
      {b.description && <p className="text-sm text-slate-200 bg-slate-900 border border-slate-800 rounded-xl p-4 whitespace-pre-line">{b.description}</p>}
      {b.diagram?.items?.length > 0 && <DrillViewer data={b.diagram} />}
      {linked.length > 0 && (
        <div className="space-y-3">
          <p className="text-xs text-slate-500 uppercase tracking-wide">📘 Jugadas del bloque</p>
          {linked.map(p => (
            <div key={p.id} className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <p className="px-3 py-2 font-semibold">{p.name}</p>
              <PlayViewer diagram={p.diagram} className="rounded-none border-0" animatable />
              {p.notes && <p className="px-3 py-2 text-xs text-slate-400 whitespace-pre-line">{p.notes}</p>}
            </div>
          ))}
        </div>
      )}

      {next && (
        <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3 flex items-center justify-between">
          <div>
            <p className="text-[11px] text-slate-500">Después</p>
            <p className="text-sm">{BLOCK_LABELS[next.type]?.split(' ')[0]} {next.title}</p>
          </div>
          <span className="text-xs text-slate-400">{next.duration_min} min</span>
        </div>
      )}
    </div>
  )
}
