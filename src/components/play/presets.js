import { CENTER_X, LOS_Y, YD, W, H, RUSH_YARDS, fromYards, uid } from './field'

// Radio de los jugadores en la pizarra (unidades lógicas)
export const PLAYER_R = 9

// ---------------------------------------------------------------------
// FORMACIONES OFENSIVAS 5v5: Centro, QB y 3 receptores (X, Y, Z)
// dx: yardas a la derecha del balón (negativo = izquierda)
// dy: yardas hacia adelante (negativo = detrás de la línea)
// ---------------------------------------------------------------------
const C = { label: 'C', dx: 0, dy: 0 }
const QB = { label: 'QB', dx: 0, dy: -5 }

export const OFFENSE_FORMATIONS = [
  { key: 'spread',   name: 'Spread (2x1)',    players: [C, QB, { label: 'X', dx: -10, dy: 0 }, { label: 'Y', dx: 6, dy: -1 }, { label: 'Z', dx: 10, dy: 0 }] },
  { key: 'trips_r',  name: 'Trips derecha',   players: [C, QB, { label: 'Z', dx: 4, dy: -1 }, { label: 'Y', dx: 7, dy: -1 }, { label: 'X', dx: 10, dy: 0 }] },
  { key: 'trips_l',  name: 'Trips izquierda', players: [C, QB, { label: 'Z', dx: -4, dy: -1 }, { label: 'Y', dx: -7, dy: -1 }, { label: 'X', dx: -10, dy: 0 }] },
  { key: 'bunch_r',  name: 'Bunch derecha',   players: [C, QB, { label: 'X', dx: 6, dy: 0 }, { label: 'Y', dx: 7.5, dy: -1.5 }, { label: 'Z', dx: 4.5, dy: -1.5 }] },
  { key: 'bunch_l',  name: 'Bunch izquierda', players: [C, QB, { label: 'X', dx: -6, dy: 0 }, { label: 'Y', dx: -7.5, dy: -1.5 }, { label: 'Z', dx: -4.5, dy: -1.5 }] },
  { key: 'stack',    name: 'Stack',           players: [C, QB, { label: 'X', dx: -10, dy: 0 }, { label: 'Y', dx: 8, dy: 0 }, { label: 'Z', dx: 8, dy: -2 }] },
]

// ---------------------------------------------------------------------
// ÁRBOL DE RUTAS. Puntos en yardas relativos al jugador:
// dx positivo = hacia AFUERA (la banda más cercana), dy positivo = hacia adelante.
// Se espejan solos según de qué lado del balón esté el jugador.
// ---------------------------------------------------------------------
export const ROUTES = [
  { key: 'go',       name: 'Go',       pts: [[0, 14]] },
  { key: 'slant',    name: 'Slant',    pts: [[0, 2], [-4, 6]] },
  { key: 'out',      name: 'Out',      pts: [[0, 5], [5, 5]] },
  { key: 'in',       name: 'In',       pts: [[0, 5], [-7, 5]] },
  { key: 'post',     name: 'Post',     pts: [[0, 6], [-4, 13]] },
  { key: 'corner',   name: 'Corner',   pts: [[0, 6], [4, 12]] },
  { key: 'curl',     name: 'Curl',     pts: [[0, 7], [-1, 5.5]] },
  { key: 'hitch',    name: 'Hitch',    pts: [[0, 5], [0, 4]] },
  { key: 'comeback', name: 'Comeback', pts: [[0, 9], [2, 7]] },
  { key: 'flat',     name: 'Flat',     pts: [[2, 1], [6, 1.5]] },
  { key: 'drag',     name: 'Drag',     pts: [[-1, 2], [-12, 3]] },
  { key: 'wheel',    name: 'Wheel',    pts: [[3, 0.5], [5, 3], [5, 13]], curved: true },
  { key: 'fade',     name: 'Fade',     pts: [[1, 4], [3, 13]], curved: true },
  { key: 'stopgo',   name: 'Stop & Go', pts: [[0, 5], [0, 4], [0, 14]] },
  { key: 'outup',    name: 'Out & Up',  pts: [[0, 5], [3, 5], [3, 14]] },
]

// Signo de "afuera" según la posición del jugador (en el medio: derecha)
const outsideSign = (x) => (x < CENTER_X - 1 ? -1 : 1)

export function buildRoutePoints(routeKey, player) {
  const r = ROUTES.find(r => r.key === routeKey)
  if (!r) return null
  return { points: yardsToPoints(r.pts, player), curved: !!r.curved }
}

// Convierte quiebres en yardas (dx hacia afuera, dy hacia adelante) en puntos relativos al jugador.
// sign: 1 = afuera es la derecha, -1 = la izquierda (por defecto, según el lado del jugador).
// Recorta cada quiebre para que la ruta no se salga de la cancha.
export function yardsToPoints(ydPts, player, sign = outsideSign(player.x)) {
  const pts = [0, 0]
  ydPts.forEach(([dx, dy]) => {
    const ax = Math.max(6, Math.min(W - 6, player.x + dx * YD * sign))
    const ay = Math.max(6, Math.min(H - 6, player.y - dy * YD))
    pts.push(ax - player.x, ay - player.y)
  })
  return pts
}

// ---------------------------------------------------------------------
// DEFENSAS 5v5: un rusher (R) a 7 yardas + 4 en cobertura
// ---------------------------------------------------------------------
export const DEFENSE_SETS = [
  { key: 'cover0', name: 'Cover 0 (todos al hombre)' },
  { key: 'cover1', name: 'Cover 1 (hombre + safety)' },
  { key: 'cover2', name: 'Cover 2 (zona)' },
  { key: 'cover3', name: 'Cover 3 (zona)' },
]

const ZONE_COLOR = '#ef4444'

// Arma los jugadores de la ofensiva a partir de una formación
export function buildFormation(key) {
  const f = OFFENSE_FORMATIONS.find(f => f.key === key)
  if (!f) return []
  return f.players.map(p => {
    const { x, y } = fromYards(p.dx, p.dy)
    return { id: uid('o'), team: 'O', label: p.label, x, y: y + PLAYER_R }
  })
}

const defender = (label, dx, dy) => {
  const { x, y } = fromYards(dx, dy)
  return { id: uid('d'), team: 'D', label, x, y: y - PLAYER_R }
}

const zone = (playerId, dx, dy, rxYd, ryYd) => {
  const { x, y } = fromYards(dx, dy)
  return { id: uid('z'), playerId, x, y, rx: rxYd * YD, ry: ryYd * YD, color: ZONE_COLOR }
}

// Arma la defensa. Si hay ofensiva en la pizarra, la cobertura al hombre
// se alinea contra esos receptores.
export function buildDefense(key, offensePlayers = []) {
  const qb = offensePlayers.find(p => p.label === 'QB')
  const receivers = offensePlayers.filter(p => p !== qb).sort((a, b) => a.x - b.x)
  const players = [], routes = [], zones = []

  // Rusher a 7 yardas, corrido un poco al costado: baja por fuera del centro y va al QB
  const r = defender('R', 2, RUSH_YARDS)
  players.push(r)
  const target = qb ? { x: qb.x, y: qb.y } : { x: CENTER_X, y: LOS_Y + 5 * YD }
  routes.push({
    id: uid('r'), playerId: r.id, type: 'rush', curved: true,
    points: [0, 0, 0, LOS_Y - r.y, target.x - r.x + PLAYER_R + 2, target.y - r.y - PLAYER_R],
  })

  // Defensor al hombre, alineado frente a un receptor
  const manOn = (label, rec, fallbackDx, depth = 4) => {
    const d = rec
      ? { id: uid('d'), team: 'D', label, x: rec.x, y: LOS_Y - depth * YD - PLAYER_R }
      : defender(label, fallbackDx, depth)
    players.push(d)
    if (rec) routes.push({ id: uid('m'), playerId: d.id, type: 'man', target: rec.id })
    return d
  }

  if (key === 'cover0') {
    const outside = receivers.filter(p => p.label !== 'C')
    const center = receivers.find(p => p.label === 'C')
    const fallback = [-10, 6, 10]
    for (let i = 0; i < 3; i++) manOn(i === 1 ? 'N' : 'CB', outside[i], fallback[i])
    manOn('LB', center, 0, 5)
  }

  if (key === 'cover1') {
    const outside = receivers.filter(p => p.label !== 'C')
    const fallback = [-10, 6, 10]
    for (let i = 0; i < 3; i++) manOn(i === 1 ? 'N' : 'CB', outside[i], fallback[i])
    const s = defender('S', 0, 13); players.push(s)
    zones.push(zone(s.id, 0, 15, 9, 4))
  }

  if (key === 'cover2') {
    const s1 = defender('S', -6, 12), s2 = defender('S', 6, 12)
    const c1 = defender('CB', -9, 4), c2 = defender('CB', 9, 4)
    players.push(s1, s2, c1, c2)
    zones.push(zone(s1.id, -6, 15, 6.2, 5), zone(s2.id, 6, 15, 6.2, 5),
               zone(c1.id, -8.5, 4.5, 4, 3), zone(c2.id, 8.5, 4.5, 4, 3))
  }

  if (key === 'cover3') {
    const c1 = defender('CB', -8.5, 10), s = defender('S', 0, 13), c2 = defender('CB', 8.5, 10)
    const lb = defender('LB', 0, 5)
    players.push(c1, s, c2, lb)
    zones.push(zone(c1.id, -8.3, 14, 4.2, 5.5), zone(s.id, 0, 15, 4.2, 5.5), zone(c2.id, 8.3, 14, 4.2, 5.5),
               zone(lb.id, 0, 5, 7, 3))
  }

  return { players, routes, zones }
}

// Espeja toda la jugada izquierda ↔ derecha
export function mirrorDiagram(d) {
  const mx = (x) => 2 * CENTER_X - x
  return {
    ...d,
    players: d.players.map(p => ({ ...p, x: mx(p.x) })),
    zones: d.zones.map(z => ({ ...z, x: mx(z.x) })),
    routes: d.routes.map(r => r.points ? { ...r, points: r.points.map((v, i) => (i % 2 === 0 ? -v : v)) } : r),
  }
}
