// Quiz del playbook: arma preguntas a partir de las jugadas del equipo.
//
// Tipos de pregunta:
//   name    → se muestra el dibujo, ¿cómo se llama la jugada?
//   pick    → se dice el nombre, ¿cuál de estos dibujos es?
//   route   → se esconde la ruta de un receptor, ¿qué ruta corre?
//   assign  → (defensa) se esconde la tarea de un defensor, ¿qué hace?
//   number  → (con playbook elegido) ¿cuál es la jugada N° X de la muñequera?
import { CENTER_X, YD, W } from '../components/play/field'
import { CODENAMES } from './playNames'

export const QUESTION_SECONDS = 20
export const MAX_POINTS_PER_Q = 150   // 100 por acertar + hasta 50 por rapidez

// Puntaje de una respuesta: 100 si acertó + bonus por rapidez
export function scoreAnswer(ok, ms) {
  if (!ok) return 0
  const frac = Math.max(0, 1 - ms / (QUESTION_SECONDS * 1000))
  return 100 + Math.round(50 * frac)
}

const shuffle = (arr, random = Math.random) => {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const pick = (arr, random = Math.random) => arr[Math.floor(random() * arr.length)]
const hasDrawing = (p) => (p.diagram?.players?.length || 0) > 0

// ---------------------------------------------------------------------
// Reconocer una ruta a partir del dibujo
// points: relativos al jugador (unidades lógicas). Devuelve el nombre o null si no está claro.
// ---------------------------------------------------------------------
export function classifyRoute(route, player) {
  const pts = route?.points
  if (!pts || pts.length < 4 || !player) return null
  const sign = player.x < CENTER_X - 1 ? -1 : 1      // hacia dónde queda "afuera"
  const yd = []
  for (let i = 0; i < pts.length; i += 2) yd.push([(pts[i] * sign) / YD, -pts[i + 1] / YD])
  const [fx, fy] = yd[yd.length - 1]
  const [px, py] = yd[yd.length - 2]
  const lx = fx - px, ly = fy - py
  const first = yd[1]
  const segLen = Math.hypot(lx, ly)
  if (segLen < 0.5) return null
  // Si la ruta quedó pegada a la banda (recortada), no se sabe bien cuál era
  const endX = player.x + pts[pts.length - 2]
  const clamped = yd.length > 2 && (endX <= 8 || endX >= W - 8)
  // El centro no tiene "afuera": solo reconocemos los cruces cortos
  const isMiddle = Math.abs(player.x - CENTER_X) < 2.5 * YD

  // Dobles movimientos: amaga y después sale profundo
  if (!route.curved && yd.length >= 4 && ly > 0 && fy >= 9 && Math.abs(lx) <= ly * 0.35) {
    const segs = []
    for (let i = 1; i < yd.length - 1; i++) segs.push([yd[i][0] - yd[i - 1][0], yd[i][1] - yd[i - 1][1], yd[i - 1][1]])
    if (segs.some(([dx, dy]) => dy < -0.5)) return 'Stop & Go'
    if (segs.some(([dx, dy, y0]) => y0 >= 3 && dx > 1.5 && Math.abs(dy) <= Math.abs(dx) * 0.5)) return 'Out & Up'
  }

  // Vuelve hacia la línea: hitch / curl / comeback
  if (ly < -0.5 && Math.abs(ly) >= Math.abs(lx) * 0.5) {
    if (lx > 0.6) return 'Comeback'
    if (lx < -0.6) return 'Curl'
    return fy >= 6.5 ? 'Curl' : 'Hitch'
  }
  const horizontal = Math.abs(ly) <= Math.abs(lx) * 0.4
  if (isMiddle && (horizontal || fy <= 3.5)) {
    if (fy > 5.5 || Math.abs(fx) < 3) return null
    return fy <= 1.8 ? 'Flat' : 'Drag'
  }
  // Cruce largo y bajo
  if (fy <= 5.5 && fx <= -9) return 'Drag'
  // Rutas cortas que van en horizontal
  if (fy <= 3.5 && Math.abs(fx) >= 3) return fx > 0 ? 'Flat' : 'Drag'
  // Último tramo horizontal
  if (horizontal) return lx > 0 ? 'Out' : 'In'
  // Tramo final hacia adelante
  if (ly > 0) {
    const vertical = Math.abs(lx) <= ly * 0.35
    if (fy >= 9) {
      if (vertical) {
        if (clamped) return null
        if (route.curved && first[1] < 1.5 && first[0] > 1) return 'Wheel'
        if (route.curved && fx > 1.5) return 'Fade'
        return 'Go'
      }
      if (route.curved && lx > 0) return 'Fade'
      return lx < 0 ? 'Post' : 'Corner'
    }
    if (lx < 0 && !vertical) return 'Slant'
  }
  return null
}

const ROUTE_NAMES = ['Go', 'Slant', 'Out', 'In', 'Post', 'Corner', 'Curl', 'Hitch', 'Comeback', 'Flat', 'Drag', 'Wheel', 'Fade', 'Stop & Go', 'Out & Up']
// Distractores "parecidos" para que no sea tan obvio
const ROUTE_CONFUSABLE = {
  Go: ['Fade', 'Post', 'Corner'], Fade: ['Go', 'Corner', 'Wheel'], Wheel: ['Go', 'Fade', 'Flat'],
  Post: ['Corner', 'Slant', 'Go'], Corner: ['Post', 'Fade', 'Out'], Slant: ['Post', 'In', 'Drag'],
  Out: ['In', 'Flat', 'Comeback'], In: ['Out', 'Drag', 'Slant'], Curl: ['Hitch', 'Comeback', 'In'],
  Hitch: ['Curl', 'Comeback', 'Out'], Comeback: ['Curl', 'Out', 'Hitch'], Flat: ['Out', 'Drag', 'Wheel'],
  Drag: ['In', 'Slant', 'Flat'],
  'Stop & Go': ['Hitch', 'Go', 'Out & Up'], 'Out & Up': ['Out', 'Stop & Go', 'Wheel'],
}

function routeOptions(correct, random) {
  const pool = [...(ROUTE_CONFUSABLE[correct] || [])]
  const rest = shuffle(ROUTE_NAMES.filter(n => n !== correct && !pool.includes(n)), random)
  const distract = shuffle(pool, random).slice(0, 2).concat(rest).slice(0, 3)
  return shuffle([correct, ...distract], random)
}

// Saca del dibujo lo que hace un jugador y lo resalta
function hidePlayer(diagram, playerId, kinds) {
  return {
    ...diagram,
    routes: (diagram.routes || []).filter(r => !(r.playerId === playerId && kinds.includes(r.type))),
    zones: kinds.includes('zone') ? (diagram.zones || []).filter(z => z.playerId !== playerId) : (diagram.zones || []),
  }
}

// ---------------------------------------------------------------------
// Generadores de cada tipo de pregunta. Devuelven null si no aplica.
// Una pregunta: { kind, playId, prompt, diagram?, highlightId?, options: [{key,label?,diagram?}], answer }
// ---------------------------------------------------------------------
function qName(play, all, random) {
  if (!hasDrawing(play)) return null
  const others = shuffle(all.filter(p => p.id !== play.id && p.name !== play.name), random)
  const sameSide = others.filter(p => p.side === play.side)
  const names = [...new Set([...sameSide, ...others].map(p => p.name))].slice(0, 3)
  for (const n of shuffle(CODENAMES, random)) {           // si hay pocas jugadas, completamos
    if (names.length >= 3) break
    if (n !== play.name && !names.includes(n)) names.push(n)
  }
  const opts = shuffle([play.name, ...names], random)
  return {
    kind: 'name', playId: play.id,
    prompt: play.side === 'offense' ? '¿Cómo se llama esta jugada?' : '¿Cómo se llama esta defensa?',
    diagram: play.diagram, animatable: true,
    options: opts.map((n, i) => ({ key: `o${i}`, label: n })),
    answer: `o${opts.indexOf(play.name)}`,
  }
}

function qPick(play, all, random) {
  const drawn = all.filter(p => hasDrawing(p) && p.id !== play.id && p.name !== play.name)
  if (!hasDrawing(play) || drawn.length < 1) return null
  const sameSide = shuffle(drawn.filter(p => p.side === play.side), random)
  const other = shuffle(drawn.filter(p => p.side !== play.side), random)
  const distract = [...sameSide, ...other].slice(0, 3)
  const opts = shuffle([play, ...distract], random)
  return {
    kind: 'pick', playId: play.id,
    prompt: `¿Cuál es «${play.name}»?`,
    options: opts.map(p => ({ key: p.id, diagram: p.diagram })),
    answer: play.id,
  }
}

function qRoute(play, all, random) {
  if (play.side !== 'offense' || !hasDrawing(play)) return null
  const players = play.diagram.players || []
  const candidates = (play.diagram.routes || [])
    .filter(r => r.type === 'route')
    .map(r => {
      const pl = players.find(p => p.id === r.playerId)
      return pl && pl.team !== 'D' && pl.label !== 'QB' ? { r, pl, name: classifyRoute(r, pl) } : null
    })
    .filter(c => c && c.name)
  if (!candidates.length) return null
  const c = pick(candidates, random)
  const opts = routeOptions(c.name, random)
  return {
    kind: 'route', playId: play.id,
    prompt: `En «${play.name}», ¿qué ruta corre la ${c.pl.label}?`,
    diagram: hidePlayer(play.diagram, c.pl.id, ['route', 'alt']), highlightId: c.pl.id,
    reveal: play.diagram,
    options: opts.map(n => ({ key: n, label: n })),
    answer: c.name,
  }
}

function qAssign(play, all, random) {
  if (play.side !== 'defense' || !hasDrawing(play)) return null
  const players = play.diagram.players || []
  const byId = Object.fromEntries(players.map(p => [p.id, p]))
  const routes = play.diagram.routes || [], zones = play.diagram.zones || []
  const offense = players.filter(p => p.team !== 'D' && p.label !== 'QB')
  const jobOf = (d) => {
    if (routes.some(r => r.playerId === d.id && r.type === 'rush')) return 'rush'
    const man = routes.find(r => r.playerId === d.id && r.type === 'man')
    if (man && byId[man.target]) return `man:${byId[man.target].label}`
    if (zones.some(z => z.playerId === d.id)) return 'zone'
    return null
  }
  const label = (job) => job === 'rush' ? '🏃 Va al QB (rush)'
    : job === 'zone' ? '🟥 Cubre una zona'
    : `🔒 Marca al hombre a la ${job.slice(4)}`
  const defenders = players.filter(p => p.team === 'D').map(d => ({ d, job: jobOf(d) })).filter(x => x.job)
  if (!defenders.length) return null
  const c = pick(defenders, random)
  const pool = ['rush', 'zone', ...offense.map(o => `man:${o.label}`)].filter(j => j !== c.job)
  const opts = shuffle([c.job, ...shuffle([...new Set(pool)], random).slice(0, 3)], random)
  return {
    kind: 'assign', playId: play.id,
    prompt: `En «${play.name}», ¿qué hace el defensor resaltado (${c.d.label})?`,
    diagram: hidePlayer(play.diagram, c.d.id, ['rush', 'man', 'zone']), highlightId: c.d.id,
    reveal: play.diagram,
    options: opts.map(j => ({ key: j, label: label(j) })),
    answer: c.job,
  }
}

// order: jugadas del playbook en orden (número de muñequera = posición + 1)
function qNumber(play, all, random, order) {
  const n = order?.findIndex(p => p.id === play.id)
  if (n == null || n < 0 || order.length < 2) return null
  const num = n + 1
  const others = shuffle(order.filter(p => p.id !== play.id), random).slice(0, 3)
  const opts = shuffle([play, ...others], random)
  return {
    kind: 'number', playId: play.id,
    prompt: `En la muñequera, ¿cuál es la jugada N° ${num}?`,
    options: opts.map(p => ({ key: p.id, label: p.name })),
    answer: play.id,
  }
}

const GENERATORS = { name: qName, pick: qPick, route: qRoute, assign: qAssign, number: qNumber }

// Arma el quiz: count preguntas, variando tipos y jugadas.
// order: si se eligió un playbook, sus jugadas en orden (habilita las preguntas de número)
export function buildQuiz(plays, { count = 10, order = null, random = Math.random } = {}) {
  const usable = plays.filter(hasDrawing)
  if (usable.length < 2) return []
  const kinds = ['name', 'pick', 'route', 'assign', ...(order ? ['number', 'number'] : [])]
  const questions = []
  const usedCombo = new Set()
  let playQueue = []
  let guard = 0
  while (questions.length < count && guard++ < count * 25) {
    if (!playQueue.length) playQueue = shuffle(usable, random)
    const play = playQueue.pop()
    // Variamos el tipo, pero si no aplica probamos los otros
    for (const kind of shuffle(kinds, random)) {
      const combo = `${play.id}:${kind}`
      if (usedCombo.has(combo) && guard < count * 15) continue
      const q = GENERATORS[kind](play, plays, random, order)
      if (!q) continue
      // Evitamos dos preguntas iguales seguidas
      const last = questions[questions.length - 1]
      if (last && last.playId === q.playId && usable.length > 1) continue
      usedCombo.add(combo)
      questions.push({ ...q, id: `q${questions.length}` })
      break
    }
  }
  return questions
}
