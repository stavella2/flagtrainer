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
import { YD, H } from './field'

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
      path = makePath([start, [zone.x, zone.y]])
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

  return { duration, snap, at }
}
