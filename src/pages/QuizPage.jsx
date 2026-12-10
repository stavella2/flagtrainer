import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useNavigate, Navigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership } from '../lib/membership'
import PlayViewer from '../components/play/PlayViewer'
import { buildQuiz, scoreAnswer, QUESTION_SECONDS } from '../lib/quiz'
import { toast } from '../lib/ui'

const MEDALS = ['🥇', '🥈', '🥉']
const fmtTime = (ms) => ms == null ? '' : `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}`
const monthName = () => new Date().toLocaleDateString('es-AR', { month: 'long' })

// /team/:teamId/quiz — Quiz del playbook con ranking mensual
export default function QuizPage() {
  const { teamId } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)
  const [team, setTeam] = useState(null)
  const [plays, setPlays] = useState([])
  const [books, setBooks] = useState([])        // [{id, name, order:[plays]}]
  const [loading, setLoading] = useState(true)
  const [source, setSource] = useState('all')
  const [count, setCount] = useState(10)
  const [phase, setPhase] = useState('setup')   // setup | play | done
  const [questions, setQuestions] = useState([])
  const [idx, setIdx] = useState(0)
  const [answers, setAnswers] = useState([])    // [{qid, playId, kind, ok, choice, ms, pts}]
  const [ranking, setRanking] = useState([])
  const [stats, setStats] = useState([])
  const [search, setSearch] = useSearchParams()
  const mode = search.get('modo') === 'reglamento' ? 'rules' : 'playbook'   // playbook | rules
  const setMode = (md) => { setSearch(md === 'rules' ? { modo: 'reglamento' } : {}, { replace: true }); setPhase('setup') }
  const [bank, setBank] = useState([])           // preguntas del reglamento
  const startedAt = useRef(0)

  useEffect(() => { if (m.isMember) load() }, [m.isMember, teamId])

  async function load() {
    const [{ data: t }, { data: p }, { data: pb }] = await Promise.all([
      supabase.from('teams').select('id, name').eq('id', teamId).single(),
      supabase.from('plays').select('id, name, side, diagram').eq('team_id', teamId),
      supabase.from('playbooks').select('id, name').eq('team_id', teamId).order('created_at'),
    ])
    const ids = (pb || []).map(x => x.id)
    const { data: l } = ids.length
      ? await supabase.from('playbook_plays').select('*').in('playbook_id', ids).order('order_index')
      : { data: [] }
    const byId = Object.fromEntries((p || []).map(x => [x.id, x]))
    setTeam(t)
    setPlays(p || [])
    setBooks((pb || []).map(b => ({
      ...b,
      order: (l || []).filter(x => x.playbook_id === b.id).sort((a, c) => a.order_index - c.order_index)
        .map(x => byId[x.play_id]).filter(Boolean),
    })).filter(b => b.order.length >= 2))
    setLoading(false)
  }

  useEffect(() => { if (m.isMember) loadRanking() }, [m.isMember, teamId, mode])
  useEffect(() => {
    if (mode === 'rules' && !bank.length) {
      supabase.from('rules_questions').select('*').eq('active', true).then(({ data }) => setBank(data || []))
    }
  }, [mode])

  async function loadRanking() {
    const { data, error } = await supabase.rpc('quiz_ranking', { p_team: teamId, p_mode: mode })
    if (!error) setRanking(data || [])
    if (m.isCoach && mode === 'playbook') {
      const { data: s } = await supabase.rpc('quiz_play_stats', { p_team: teamId })
      setStats(s || [])
    }
  }

  function start() {
    if (mode === 'rules') {
      if (bank.length < 3) return toast('Todavía no hay preguntas del reglamento cargadas.')
      const shuffle = (a) => [...a].sort(() => Math.random() - 0.5)
      const qs = shuffle(bank).slice(0, count).map((r, i) => ({
        id: `r${i}`, kind: 'rule', questionId: r.id, prompt: r.question,
        options: shuffle(r.options.map((label, k) => ({ key: String(k), label }))),
        answer: String(r.answer), explanation: r.explanation, ruleRef: r.rule_ref,
      }))
      setQuestions(qs); setIdx(0); setAnswers([])
      startedAt.current = Date.now()
      setPhase('play')
      return
    }
    const book = books.find(b => b.id === source)
    const pool = book ? book.order : source === 'offense' || source === 'defense' ? plays.filter(p => p.side === source) : plays
    const qs = buildQuiz(pool, { count, order: book?.order || null })
    if (qs.length < 3) return toast('Hacen falta al menos 2 jugadas dibujadas para armar el quiz.')
    setQuestions(qs); setIdx(0); setAnswers([])
    startedAt.current = Date.now()
    setPhase('play')
  }

  async function finish(all) {
    setPhase('done')
    const correct = all.filter(a => a.ok).length
    const points = all.reduce((s, a) => s + a.pts, 0)
    const { error } = await supabase.from('quiz_attempts').insert({
      team_id: teamId, points, correct, total: all.length, mode,
      duration_ms: Date.now() - startedAt.current,
      answers: all.map(a => a.kind === 'rule'
        ? { question_id: a.questionId, kind: 'rule', ok: a.ok }
        : { play_id: a.playId, kind: a.kind, ok: a.ok }),
    })
    if (error) toast('⚠️ No se pudo guardar el resultado: ' + error.message)
    loadRanking()
  }

  if (m.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!m.isMember) return <Navigate to="/coach" replace />
  if (loading) return <div className="p-6 text-slate-400">Armando el quiz…</div>

  const drawn = plays.filter(p => p.diagram?.players?.length)

  // ------------------------------ JUGANDO ------------------------------
  if (phase === 'play') {
    const q = questions[idx]
    return (
      <QuestionView
        key={q.id} q={q} index={idx} total={questions.length}
        points={answers.reduce((s, a) => s + a.pts, 0)}
        onQuit={() => setPhase('setup')}
        onAnswer={(a) => setAnswers(prev => [...prev, a])}
        onNext={() => {
          if (idx + 1 < questions.length) setIdx(idx + 1)
          else finish(answers)
        }}
      />
    )
  }

  const myBest = ranking.find(r => r.user_id === m.userId)
  const myPos = ranking.findIndex(r => r.user_id === m.userId)

  return (
    <div className="max-w-xl mx-auto p-5 space-y-4">
      <button onClick={() => nav(`/team/${teamId}/playbook`)} className="text-sm text-slate-400 hover:text-slate-200">← Playbook</button>
      <div>
        <p className="text-xs text-slate-500 uppercase tracking-wide">{team?.name}</p>
        <h1 className="text-2xl font-bold">🧠 Quiz</h1>
      </div>

      <div className="grid grid-cols-2 gap-1.5 bg-slate-900 border border-slate-800 rounded-xl p-1">
        {[['playbook', '📘 Playbook'], ['rules', '📜 Reglamento IFAF']].map(([k, label]) => (
          <button key={k} onClick={() => setMode(k)} className={`py-2 rounded-lg text-sm font-semibold ${mode === k ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}>{label}</button>
        ))}
      </div>

      {/* ------------------------------ RESULTADO ------------------------------ */}
      {phase === 'done' && <Result answers={answers} questions={questions} plays={plays} teamId={teamId} nav={nav} myPos={myPos} onAgain={start} />}

      {phase === 'setup' && mode === 'rules' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <p className="text-sm text-slate-300">Preguntas sobre el reglamento IFAF de flag 5 vs 5: cancha, tiempos, puntos, rush, penales. Después de cada respuesta ves la explicación y la regla.</p>
          <div>
            <p className="text-xs text-slate-400 mb-1">Preguntas</p>
            <div className="grid grid-cols-3 gap-2">
              {[5, 10, 15].map(n => (
                <button key={n} onClick={() => setCount(n)} className={`py-2 rounded-lg text-sm font-medium ${count === n ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>{n}</button>
              ))}
            </div>
          </div>
          <button onClick={start} disabled={!bank.length} className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 font-bold text-lg disabled:opacity-50">
            {bank.length ? '¡Jugar! ▶' : 'Cargando preguntas…'}
          </button>
          <p className="text-[11px] text-slate-500">Basado en las reglas internacionales de flag de IFAF. Si tu liga usa adaptaciones locales, pueden cambiar algunos detalles.</p>
        </div>
      )}

      {/* ------------------------------ ARMADO ------------------------------ */}
      {phase === 'setup' && mode === 'playbook' && (
        drawn.length < 2 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 text-center text-slate-400 text-sm">
            {m.isCoach
              ? 'Para jugar el quiz hacen falta al menos 2 jugadas dibujadas en el playbook.'
              : 'Todavía no hay suficientes jugadas compartidas para armar el quiz.'}
          </div>
        ) : (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <p className="text-sm text-slate-300">¿Cuánto sabés del playbook? Nombres, rutas, tareas de la defensa y números de la muñequera. Cuanto más rápido respondés, más puntos.</p>
            <div>
              <p className="text-xs text-slate-400 mb-1">Jugadas</p>
              <select value={source} onChange={e => setSource(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm">
                <option value="all">Todas ({drawn.length})</option>
                {drawn.some(p => p.side === 'offense') && <option value="offense">Solo ofensiva</option>}
                {drawn.some(p => p.side === 'defense') && <option value="defense">Solo defensa</option>}
                {books.map(b => <option key={b.id} value={b.id}>📚 {b.name} ({b.order.length}) · con números</option>)}
              </select>
            </div>
            <div>
              <p className="text-xs text-slate-400 mb-1">Preguntas</p>
              <div className="grid grid-cols-3 gap-2">
                {[5, 10, 15].map(n => (
                  <button key={n} onClick={() => setCount(n)} className={`py-2 rounded-lg text-sm font-medium ${count === n ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>{n}</button>
                ))}
              </div>
            </div>
            <button onClick={start} className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 font-bold text-lg">
              ¡Jugar! ▶
            </button>
          </div>
        )
      )}

      {/* ------------------------------ RANKING ------------------------------ */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
        <div className="flex items-baseline justify-between mb-2">
          <h2 className="font-semibold">🏆 Ranking de {monthName()}{mode === 'rules' && ' · reglamento'}</h2>
          {myBest && <span className="text-xs text-slate-400 whitespace-nowrap">Tu mejor: <b className="text-emerald-300">{myBest.points}</b> pts</span>}
        </div>
        {ranking.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-3">Nadie jugó este mes todavía. ¡Estrenalo!</p>
        ) : (
          <ol className="space-y-1">
            {ranking.slice(0, 15).map((r, i) => (
              <li key={r.user_id} className={`flex items-center gap-2 text-sm px-2 py-1.5 rounded-lg ${r.user_id === m.userId ? 'bg-emerald-900/40 border border-emerald-800' : ''}`}>
                <span className="w-6 text-center">{MEDALS[i] || <span className="text-slate-500">{i + 1}</span>}</span>
                <span className="flex-1 min-w-0 truncate">{r.full_name || 'Sin nombre'}{r.is_coach && <span className="text-[10px] text-slate-500"> · staff</span>}</span>
                <span className="text-xs text-slate-500">{r.correct}/{r.total}</span>
                <span className="w-14 text-right font-semibold text-emerald-300">{r.points}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="text-[11px] text-slate-500 mt-2">Cuenta el mejor intento de cada uno en el mes. Si empatan, gana el más rápido.</p>
      </div>

      {/* ------------------------------ PARA COACHES ------------------------------ */}
      {m.isCoach && mode === 'playbook' && <CoachStats stats={stats} plays={plays} teamId={teamId} nav={nav} />}
    </div>
  )
}

// ---------------------------------------------------------------------
// Una pregunta con su cuenta regresiva
// ---------------------------------------------------------------------
function QuestionView({ q, index, total, points, onAnswer, onNext, onQuit }) {
  const [choice, setChoice] = useState(null)       // key elegida, o '__timeout'
  const [elapsed, setElapsed] = useState(0)
  const [gained, setGained] = useState(0)
  const t0 = useRef(Date.now())
  const done = useRef(false)
  const answered = choice !== null

  useEffect(() => {
    if (answered) return
    const id = setInterval(() => {
      const e = Date.now() - t0.current
      setElapsed(e)
      if (e >= QUESTION_SECONDS * 1000) answer('__timeout')
    }, 100)
    return () => clearInterval(id)
  }, [answered])

  function answer(key) {
    if (done.current) return
    done.current = true
    const ms = Date.now() - t0.current
    const ok = key === q.answer
    setChoice(key)
    setGained(scoreAnswer(ok, ms))
    navigator.vibrate?.(ok ? 30 : [40, 60, 40])
    onAnswer({ qid: q.id, playId: q.playId, questionId: q.questionId, kind: q.kind, ok, choice: key, ms, pts: scoreAnswer(ok, ms) })
  }

  const left = Math.max(0, QUESTION_SECONDS - elapsed / 1000)
  const ok = choice === q.answer
  const isPick = q.kind === 'pick'
  const showDiagram = answered && q.reveal ? q.reveal : q.diagram

  const optClass = (o) => {
    if (!answered) return 'bg-slate-800 border-slate-700 hover:border-emerald-500 active:scale-[0.98]'
    if (o.key === q.answer) return 'bg-emerald-900/60 border-emerald-400'
    if (o.key === choice) return 'bg-rose-900/60 border-rose-400'
    return 'bg-slate-900 border-slate-800 opacity-50'
  }

  return (
    <div className="max-w-xl mx-auto p-4 space-y-3">
      <div className="flex items-center justify-between text-sm">
        <button onClick={onQuit} className="text-slate-400 hover:text-slate-200">✕ Salir</button>
        <span className="text-slate-400">Pregunta <b className="text-slate-200">{index + 1}</b>/{total}</span>
        <span className="font-semibold text-emerald-300">{points} pts</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
        <div className={`h-full transition-[width] duration-100 ${left < 5 ? 'bg-rose-500' : 'bg-emerald-500'}`} style={{ width: `${(left / QUESTION_SECONDS) * 100}%` }} />
      </div>

      <h2 className="text-lg font-bold leading-snug">{q.prompt}</h2>

      {showDiagram && (
        <PlayViewer
          key={answered ? 'reveal' : 'q'}
          diagram={showDiagram} highlightId={q.highlightId} maxScale={1.6}
          animatable={q.animatable && !q.highlightId} compactControls
        />
      )}

      {isPick ? (
        <div className="grid grid-cols-2 gap-2">
          {q.options.map((o, i) => (
            <button key={o.key} disabled={answered} onClick={() => answer(o.key)} className={`rounded-xl border-2 overflow-hidden transition ${optClass(o)}`}>
              <PlayViewer diagram={o.diagram} maxScale={1} className="rounded-none border-0 pointer-events-none" />
              <span className="block text-xs py-1 text-slate-400">{'ABCD'[i]}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {q.options.map(o => (
            <button key={o.key} disabled={answered} onClick={() => answer(o.key)} className={`text-left px-4 py-3 rounded-xl border-2 font-medium transition ${optClass(o)}`}>
              {o.label}
            </button>
          ))}
        </div>
      )}

      {answered && (
        <div className={`rounded-xl p-3 flex items-center gap-3 ${ok ? 'bg-emerald-900/50 border border-emerald-700' : 'bg-rose-900/40 border border-rose-800'}`}>
          <span className="text-2xl">{ok ? '✅' : choice === '__timeout' ? '⏰' : '❌'}</span>
          <span className="flex-1 text-sm">
            {ok ? <>¡Bien! <b className="text-emerald-300">+{gained}</b></> : choice === '__timeout' ? 'Se terminó el tiempo.' : 'No era esa.'}
            {q.reveal && <span className="block text-xs text-slate-300">Arriba ves la jugada completa.</span>}
            {q.explanation && <span className="block text-xs text-slate-200 mt-1">{q.explanation}{q.ruleRef && <span className="text-slate-400"> · {q.ruleRef}</span>}</span>}
          </span>
          <button onClick={onNext} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-900 font-semibold text-sm">
            {index + 1 < total ? 'Siguiente →' : 'Ver resultado'}
          </button>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------
// Resultado final
// ---------------------------------------------------------------------
function Result({ answers, questions, plays, teamId, nav, myPos, onAgain }) {
  const correct = answers.filter(a => a.ok).length
  const points = answers.reduce((s, a) => s + a.pts, 0)
  const pct = answers.length ? correct / answers.length : 0
  const rules = questions[0]?.kind === 'rule'
  const msg = pct === 1 ? (rules ? '¡Perfecto! Podrías ser árbitro 🦓' : '¡Perfecto! Te sabés el playbook de memoria 🔥')
    : pct >= 0.8 ? '¡Muy bien! Casi perfecto.'
    : pct >= 0.5 ? (rules ? 'Bien, pero hay reglas para repasar.' : 'Bien, pero hay jugadas para repasar.')
    : (rules ? 'A repasar el reglamento 💪' : 'A repasar el playbook 💪')
  const missedRules = rules ? answers.filter(a => !a.ok).map(a => questions.find(q => q.id === a.qid)).filter(Boolean) : []
  const missed = [...new Set(answers.filter(a => !a.ok).map(a => a.playId))]
    .map(id => plays.find(p => p.id === id)).filter(Boolean)

  return (
    <div className="bg-gradient-to-b from-emerald-900/60 to-slate-900 border border-emerald-800 rounded-xl p-5 space-y-3 text-center">
      <p className="text-5xl font-black text-emerald-300">{points}</p>
      <p className="text-sm text-slate-300">puntos · {correct}/{answers.length} correctas</p>
      <p className="font-semibold">{msg}</p>
      {myPos >= 0 && <p className="text-xs text-slate-400">Vas {myPos + 1}° en el ranking del mes</p>}
      {missed.length > 0 && (
        <div className="text-left bg-slate-950/50 rounded-lg p-3">
          <p className="text-xs text-slate-400 mb-1">Para repasar:</p>
          {missed.map(p => (
            <button key={p.id} onClick={() => nav(`/team/${teamId}/plays/${p.id}`)} className="w-full text-left text-sm px-2 py-1.5 rounded hover:bg-slate-800 flex justify-between">
              <span>{p.side === 'offense' ? '⚔️' : '🛡️'} {p.name}</span><span className="text-slate-500">ver ›</span>
            </button>
          ))}
        </div>
      )}
      {missedRules.length > 0 && (
        <div className="text-left bg-slate-950/50 rounded-lg p-3 space-y-2">
          <p className="text-xs text-slate-400">Para repasar:</p>
          {missedRules.map(q => (
            <div key={q.id} className="text-sm">
              <p className="text-slate-200">{q.prompt}</p>
              <p className="text-emerald-300 text-xs">✓ {q.options.find(o => o.key === q.answer)?.label}{q.ruleRef && <span className="text-slate-500"> · {q.ruleRef}</span>}</p>
            </div>
          ))}
        </div>
      )}
      <button onClick={onAgain} className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold">🔁 Jugar otra vez</button>
    </div>
  )
}

// ---------------------------------------------------------------------
// Coaches: qué jugadas le cuestan más al equipo
// ---------------------------------------------------------------------
function CoachStats({ stats, plays, teamId, nav }) {
  const rows = useMemo(() => stats
    .map(s => ({ ...s, play: plays.find(p => p.id === s.play_id), pct: Number(s.ok) / Number(s.asked) }))
    .filter(s => s.play && Number(s.asked) >= 3)
    .sort((a, b) => a.pct - b.pct)
    .slice(0, 6), [stats, plays])
  if (!rows.length) return null
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
      <h2 className="font-semibold">📉 Las que más cuestan <span className="text-xs text-slate-500 font-normal">(solo staff · 90 días)</span></h2>
      <div className="mt-2 space-y-1.5">
        {rows.map(r => (
          <button key={r.play_id} onClick={() => nav(`/team/${teamId}/plays/${r.play_id}`)} className="w-full text-left text-sm">
            <div className="flex justify-between">
              <span>{r.play.side === 'offense' ? '⚔️' : '🛡️'} {r.play.name}</span>
              <span className={r.pct < 0.5 ? 'text-rose-300' : r.pct < 0.75 ? 'text-amber-300' : 'text-emerald-300'}>{Math.round(r.pct * 100)}% <span className="text-slate-500 text-xs">({r.asked})</span></span>
            </div>
            <div className="h-1 rounded-full bg-slate-800 mt-1 overflow-hidden">
              <div className={`h-full ${r.pct < 0.5 ? 'bg-rose-500' : r.pct < 0.75 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${r.pct * 100}%` }} />
            </div>
          </button>
        ))}
      </div>
      <p className="text-[11px] text-slate-500 mt-2">Buena pista para elegir qué repasar en el próximo entrenamiento.</p>
    </div>
  )
}
