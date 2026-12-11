// Motor de animación de jugadas: calcula dónde está cada jugador en cada instante.
//
// Reglas:
//   - Si hay "motion", primero se mueven esos jugadores (antes del snap) y recién
//     después arranca el resto.
//   - Cada jugador corre su ruta a velocidad constante (las rutas largas tardan más).
//   - El QB sin ruta retrocede un par de yardas (drop back).
//   - Defensor "al hombre": persigue a su receptor.
//   - Defensor con zona: cae hasta el centro de su zona y se queda.
//   - Bloqueos: el jugador llega al punto y se queda.
//   - Pelota: sale del centro en el snap hacia quien la recibe y después sigue
//     la cadena de pases / handoffs / pitches (diagram.ball).
import { YD, H, LOS_Y, CENTER_X } from './field'

const SPEED = 6.5 * YD          // yardas por segundo (en unidades de la cancha)
const RUSH_SPEED = 7 * YD
const DROP_YARDS = 1.5
const HOLD_END = 0.6            // segundos quietos al final

// Curva suave que pasa por los puntos (igual idea que la pizarra)
function sampleCurve(pts, steps = 12) {
  if (pts.length < 3) return pts
  const out = [pts[0]]
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t
      const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])])
    }
  }
  return out
}

// Recorrido: lista de puntos absolutos + largo acumulado
function makePath(points) {
  const cum = [0]
  for (let i = 1; i < points.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  }
  return { points, cum, length: cum[cum.length - 1] }
}

function pointAt(path, dist) {
  const { points, cum, length } = path
  if (dist <= 0) return points[0]
  if (dist >= length) return points[points.length - 1]
  let i = 1
  while (cum[i] < dist) i++
  const seg = cum[i] - cum[i - 1] || 1
  const k = (dist - cum[i - 1]) / seg
  return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * k, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * k]
}

function absPoints(origin, rel, curved) {
  const pts = []
  for (let i = 0; i < rel.length; i += 2) pts.push([origin[0] + rel[i], origin[1] + rel[i + 1]])
  return curved ? sampleCurve(pts) : pts
}

// Prepara la animación de una jugada. Devuelve { duration, at(t) → { id: {x, y} } }
export function buildAnimation(diagram) {
  const players = diagram?.players || []
  const routes = diagram?.routes || []
  const zones = diagram?.zones || []

  // 1) Motion (antes del snap)
  const motion = {}
  let snap = 0
  for (const r of routes.filter(r => r.type === 'motion' && r.points?.length >= 4)) {
    const p = players.find(x => x.id === r.playerId)
    if (!p) continue
    const path = makePath(absPoints([p.x, p.y], r.points, r.curved))
    motion[p.id] = path
    snap = Math.max(snap, path.length / SPEED)
  }

  // 2) Recorrido principal de cada jugador (después del snap)
  const main = {}       // id → { path, speed }
  const chase = {}      // defensor → receptor
  let longest = 0
  for (const p of players) {
    const start = motion[p.id] ? motion[p.id].points[motion[p.id].points.length - 1] : [p.x, p.y]
    const r = routes.find(x => x.playerId === p.id && ['route', 'block', 'rush'].includes(x.type) && x.points?.length >= 4)
    const man = routes.find(x => x.playerId === p.id && x.type === 'man')
    const zone = zones.find(z => z.playerId === p.id)
    let path = null, speed = SPEED

    if (r) {
      path = makePath(absPoints(start, r.points, r.curved))
      if (r.type === 'rush') speed = RUSH_SPEED
    } else if (man) {
      chase[p.id] = man.target
    } else if (zone) {
      path = makePath([start, zoneTarget(zone)])
    } else if (p.team === 'O' && p.label === 'QB') {
      // sin salirse de la cancha por abajo
      path = makePath([start, [start[0], Math.min(start[1] + DROP_YARDS * YD, H - 12)]])
      speed = SPEED * 0.6
    }
    if (path) {
      main[p.id] = { path, speed }
      longest = Math.max(longest, path.length / speed)
    }
  }

  const duration = snap + Math.max(longest, 1.5) + HOLD_END

  // Posición propia (sin persecuciones) en el instante t
  function ownPos(p, t) {
    if (t < snap) {
      return motion[p.id] ? pointAt(motion[p.id], t * SPEED) : [p.x, p.y]
    }
    const m = main[p.id]
    const base = motion[p.id] ? motion[p.id].points[motion[p.id].points.length - 1] : [p.x, p.y]
    return m ? pointAt(m.path, (t - snap) * m.speed) : base
  }

  function at(t) {
    const pos = {}
    for (const p of players) {
      const [x, y] = ownPos(p, t)
      pos[p.id] = { x, y }
    }
    // Al hombre: el defensor sigue a su receptor con un pequeño retraso,
    // cerrando la distancia inicial de a poco
    for (const [defId, recId] of Object.entries(chase)) {
      const d = players.find(x => x.id === defId), rec = players.find(x => x.id === recId)
      if (!d || !rec) continue
      const lag = Math.max(0, t - 0.3)
      const [rx, ry] = ownPos(rec, lag)
      const k = Math.exp(-Math.max(0, t - snap) / 0.9)
      const offX = (d.x - rec.x) * k, offY = (d.y - rec.y) * k - (1 - k) * 1.2 * YD
      pos[defId] = { x: rx + offX, y: ry + offY }
    }
    return pos
  }

  // 3) Pelota
  const ball = planBall(diagram, ownPos, snap)
  const fullDuration = Math.max(duration, ball.end + HOLD_END)

  function atWithBall(t) {
    const pos = at(t)
    pos.__ball = ball.at(t, pos)
    return pos
  }

  return { duration: fullDuration, snap, at: atWithBall, ball }
}

// Versión de la jugada con las rutas alternativas en lugar de las principales
export const hasAltRoutes = (d) => (d?.routes || []).some(r => r.type === 'alt' && r.points?.length >= 4)
export function withAltRoutes(d) {
  const routes = d?.routes || []
  const withAlt = new Set(routes.filter(r => r.type === 'alt' && r.points?.length >= 4).map(r => r.playerId))
  if (!withAlt.size) return d
  return {
    ...d,
    routes: routes
      .filter(r => !(withAlt.has(r.playerId) && r.type === 'route'))
      .map(r => r.type === 'alt' ? { ...r, type: 'route' } : r),
  }
}

// ------------------------------------------------------------------
// Pelota
// ------------------------------------------------------------------
const SNAP_SPEED = 14 * YD
const PASS_SPEED = 17 * YD
const PITCH_SPEED = 10 * YD
export const BALL_KINDS = [
  { value: 'pass',    label: 'Pase',    icon: '🎯' },
  { value: 'handoff', label: 'Handoff', icon: '🤝' },
  { value: 'pitch',   label: 'Pitch',   icon: '↩️' },
]

// El center: el ofensivo etiquetado "C" o, si no hay, el más cercano a la pelota.
export function findCenter(players) {
  const off = players.filter(p => p.team === 'O')
  const c = off.find(p => p.label === 'C')
  if (c) return c
  let best = null, bd = Infinity
  for (const p of off) {
    const d = Math.hypot(p.x - CENTER_X, p.y - LOS_Y)
    if (d < bd) { bd = d; best = p }
  }
  return bd <= 2 * YD ? best : null
}

// Quién recibe el snap: el elegido, o el QB, o el ofensivo más cercano detrás de la pelota.
export function snapReceiver(diagram) {
  const players = diagram?.players || []
  const off = players.filter(p => p.team === 'O')
  const chosen = diagram?.ball?.snapTo && off.find(p => p.id === diagram.ball.snapTo)
  if (chosen) return chosen
  const qb = off.find(p => p.label === 'QB')
  if (qb) return qb
  const center = findCenter(players)
  let best = null, bd = Infinity
  for (const p of off) {
    if (p === center || p.y <= LOS_Y) continue
    const d = Math.hypot(p.x - CENTER_X, p.y - LOS_Y)
    if (d < bd) { bd = d; best = p }
  }
  return best
}

// Cadena válida de pases: cada uno sale de quien tiene la pelota en ese momento
export function ballChain(diagram) {
  const players = diagram?.players || []
  const ids = new Set(players.filter(p => p.team === 'O').map(p => p.id))
  const first = snapReceiver(diagram)
  const chain = []
  let holder = first?.id
  for (const e of diagram?.ball?.events || []) {
    if (!holder || e.from !== holder || !ids.has(e.to) || e.to === holder) break
    chain.push(e)
    holder = e.to
  }
  return { first, chain, holder }
}

// Calcula cuándo y por dónde viaja la pelota
function planBall(diagram, ownPos, snapT) {
  const players = diagram?.players || []
  const byId = Object.fromEntries(players.map(p => [p.id, p]))
  const posAt = (id, t) => ownPos(byId[id], t)
  const { first, chain } = ballChain(diagram)
  const start = [CENTER_X, LOS_Y - 2]
  if (!first) return { flights: [], holds: [], end: 0, at: () => ({ x: start[0], y: start[1] }), first: null }

  // Vuelo hacia un jugador que se mueve: apuntamos adonde va a estar
  const fly = (from, t0, toId, speed) => {
    let tc = t0 + 0.15
    for (let i = 0; i < 6; i++) {
      const p = posAt(toId, tc)
      tc = t0 + Math.max(0.12, Math.hypot(p[0] - from[0], p[1] - from[1]) / speed)
    }
    return { t0, t1: tc, from, to: posAt(toId, tc) }
  }

  const flights = []
  const holds = []                 // { id, t0, t1 } quién la tiene y cuándo
  let f = fly(start, snapT, first.id, SNAP_SPEED)
  flights.push({ kind: 'snap', fromId: null, toId: first.id, ...f })
  let holder = first.id, tHold = f.t1

  for (const e of chain) {
    let tThrow
    if (e.kind === 'handoff') {
      // Cuando los dos jugadores están más cerca
      let best = tHold + 0.25, bd = Infinity
      for (let t = tHold + 0.1; t <= tHold + 3; t += 0.05) {
        const a = posAt(holder, t), b = posAt(e.to, t)
        const d = Math.hypot(a[0] - b[0], a[1] - b[1])
        if (d < bd - 0.01) { bd = d; best = t }
      }
      tThrow = best
    } else if (e.kind === 'pitch') {
      tThrow = tHold + 0.45
    } else {
      // Pase: cuando el receptor llega a su último quiebre (con un mínimo de tiempo en mano)
      const r = (diagram.routes || []).find(x => x.playerId === e.to && x.type === 'route' && x.points?.length >= 4)
      let tBreak = tHold + 1.4
      if (r) {
        const n = r.points.length / 2
        const rec = byId[e.to]
        const target = [rec.x + r.points[(n - 2) * 2], rec.y + r.points[(n - 2) * 2 + 1]]
        for (let t = snapT; t <= snapT + 8; t += 0.05) {
          const p = posAt(e.to, t)
          if (Math.hypot(p[0] - target[0], p[1] - target[1]) < 2) { tBreak = t; break }
        }
      }
      tThrow = Math.max(tHold + 0.9, tBreak)
    }
    holds.push({ id: holder, t0: tHold, t1: tThrow })
    const from = posAt(holder, tThrow)
    const speed = e.kind === 'pass' ? PASS_SPEED : e.kind === 'pitch' ? PITCH_SPEED : 30 * YD
    f = fly(from, tThrow, e.to, speed)
    flights.push({ kind: e.kind, fromId: holder, toId: e.to, id: e.id, ...f })
    holder = e.to
    tHold = f.t1
  }
  holds.push({ id: holder, t0: tHold, t1: Infinity })
  const end = tHold + 1.2

  function at(t, pos) {
    if (t < snapT) return { x: start[0], y: start[1] }
    for (const fl of flights) {
      if (t >= fl.t0 && t < fl.t1) {
        const k = (t - fl.t0) / (fl.t1 - fl.t0)
        return { x: fl.from[0] + (fl.to[0] - fl.from[0]) * k, y: fl.from[1] + (fl.to[1] - fl.from[1]) * k, flying: true }
      }
    }
    const h = holds.find(h => t >= h.t0 && t < h.t1) || holds[holds.length - 1]
    const p = pos?.[h.id] || { x: posAt(h.id, t)[0], y: posAt(h.id, t)[1] }
    return { x: p.x + 3, y: p.y - 3 }
  }

  return { flights, holds, end, at, first }
}

// Revisa la jugada contra el reglamento IFAF 5v5. Devuelve una lista de avisos.
export function checkBallRules(diagram, anim) {
  const out = []
  const ball = anim?.ball
  if (!ball?.first) return out
  const players = diagram.players || []
  const byId = Object.fromEntries(players.map(p => [p.id, p]))
  const name = (id) => byId[id]?.label || '?'
  const center = findCenter(players)
  let forward = 0
  let crossed = false   // la pelota ya pasó la línea
  for (const fl of ball.flights) {
    if (fl.kind === 'snap') continue
    const isForward = fl.to[1] < fl.from[1] - 2
    // Un pitch hacia adelante cuenta como pase hacia adelante
    if (fl.kind !== 'handoff' && isForward) {
      forward++
      if (forward === 2) out.push('Hay más de un pase hacia adelante: el reglamento permite uno solo por jugada.')
      if (fl.from[1] < LOS_Y - 1 || crossed) out.push(`El ${fl.kind === 'pitch' ? 'pitch (va hacia adelante, cuenta como pase)' : 'pase'} de ${name(fl.fromId)} a ${name(fl.toId)} sale desde más allá de la línea de scrimmage: el pase hacia adelante tiene que salir de atrás de la línea.`)
    }
    if (fl.kind === 'handoff' && isForward && (fl.from[1] < LOS_Y - 1 || crossed)) {
      out.push(`El handoff de ${name(fl.fromId)} a ${name(fl.toId)} es hacia adelante pasando la línea: más allá de la línea solo se permiten pases hacia atrás.`)
    }
    if (center && fl.toId === center.id && fl.kind !== 'pass' && isForward) {
      out.push(`${name(center.id)} es el center: no puede recibir la pelota hacia adelante con un ${fl.kind === 'pitch' ? 'pitch' : 'handoff'}.`)
    }
    if (fl.to[1] < LOS_Y - 1) crossed = true
  }
  // Quien recibe el snap no puede cruzar la línea corriendo con la pelota
  // (salvo que la pelota haya pasado por otro jugador y le vuelva)
  const firstHold = ball.holds[0]
  if (firstHold) {
    const last = Math.min(firstHold.t1, firstHold.t0 + 8)
    for (let t = firstHold.t0; t <= last; t += 0.1) {
      const p = anim.at(t)[firstHold.id]
      if (p && p.y < LOS_Y - 3) {
        out.push(`${name(firstHold.id)} recibe el snap y cruza la línea con la pelota: el que recibe el snap no puede correrla más allá de la línea (salvo que la pelota le vuelva después de un handoff o pase).`)
        break
      }
    }
  }
  return [...new Set(out)]
}

// Punto al que va un defensor de zona. En un carril, a la parte profunda del carril.
export function zoneTarget(z) {
  if (z.shape === 'lane') return [z.x, Math.max(z.y - z.ry + 3 * YD, LOS_Y - 13 * YD)]
  return [z.x, z.y]
}
