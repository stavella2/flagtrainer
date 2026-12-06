// Generador de jugadas ofensivas 5v5.
// Arma rutas que se complementan según un concepto clásico, una situación
// o la defensa rival; también tiene un modo libre con reglas básicas.
import { CENTER_X, YD, emptyDiagram, uid } from '../components/play/field'
import { OFFENSE_FORMATIONS, buildFormation, buildDefense, yardsToPoints } from '../components/play/presets'
import { rng, randomCodename } from './playNames'
import { POSITIONS, positionScore } from './skills'

// ---------------------------------------------------------------------
// Rutas (en yardas; dx positivo = hacia afuera, dy positivo = hacia adelante)
// ---------------------------------------------------------------------
export const GEN_ROUTES = {
  go:       { name: 'Go',       depth: 'deep',  pts: [[0, 14]] },
  fade:     { name: 'Fade',     depth: 'deep',  pts: [[1, 4], [3, 13]], curved: true },
  seam:     { name: 'Seam',     depth: 'deep',  pts: [[-0.5, 5], [-1, 14]] },
  post:     { name: 'Post',     depth: 'deep',  pts: [[0, 6], [-4, 13]] },
  corner:   { name: 'Corner',   depth: 'deep',  pts: [[0, 6], [4, 12]] },
  wheel:    { name: 'Wheel',    depth: 'deep',  pts: [[3, 0.5], [5, 3], [5, 13]], curved: true },
  out_deep: { name: 'Out',      depth: 'mid',   pts: [[0, 8], [4.5, 8]] },
  out:      { name: 'Out',      depth: 'mid',   pts: [[0, 5], [5, 5]] },
  in:       { name: 'In',       depth: 'mid',   pts: [[0, 6], [-7, 6]] },
  curl:     { name: 'Curl',     depth: 'mid',   pts: [[0, 7], [-1, 5.5]] },
  comeback: { name: 'Comeback', depth: 'mid',   pts: [[0, 9], [2, 7]] },
  hitch:    { name: 'Hitch',    depth: 'short', pts: [[0, 5], [0, 4]] },
  check:    { name: 'Check',    depth: 'short', pts: [[0, 3], [0, 2.5]] },
  slant:    { name: 'Slant',    depth: 'short', pts: [[0, 2], [-4, 6]] },
  flat:     { name: 'Flat',     depth: 'short', pts: [[2, 1], [6, 1.5]] },
  drag:     { name: 'Drag',     depth: 'short', pts: [[-1, 2], [-12, 3]] },
  drag_hi:  { name: 'Drag',     depth: 'short', pts: [[-1, 4], [-12, 5]] },
}

// ---------------------------------------------------------------------
// Conceptos. Cada línea: [roles posibles, ruta]. El orden es el orden de
// lectura del QB. Roles: S1/S2/S3 = lado fuerte de afuera hacia adentro,
// W1 = lado débil, C = centro.
// ---------------------------------------------------------------------
export const CONCEPTS = {
  smash: {
    name: 'Smash',
    plan: [[['S2'], 'corner'], [['S1'], 'hitch'], [['S3', 'C'], 'flat'], [['W1'], 'fade'], [['C'], 'check']],
    why: 'El de afuera corta corto (hitch) y el de adentro sale al córner. El defensor de la esquina queda en conflicto: si baja, el córner queda libre; si se va atrás, el hitch.',
  },
  flood: {
    name: 'Flood',
    plan: [[['S2'], 'out_deep'], [['S3', 'C'], 'flat'], [['S1'], 'go'], [['W1'], 'post'], [['C'], 'check']],
    why: 'Tres receptores en tres niveles hacia la misma banda: profundo, medio y corto. Sobrecarga una zona y el QB lee de arriba hacia abajo.',
  },
  mesh: {
    name: 'Mesh',
    plan: [[['S2', 'S3'], 'drag'], [['W1', 'C'], 'drag_hi'], [['S1'], 'corner'], [['C'], 'check'], [['S3'], 'seam']],
    why: 'Dos cruces cortos que se cruzan en el medio y generan "bloqueos" naturales a los marcadores. Muy difícil de seguir al hombre.',
  },
  slant_flat: {
    name: 'Slant-Flat',
    plan: [[['S1'], 'slant'], [['S2'], 'flat'], [['W1'], 'slant'], [['C'], 'check'], [['S3'], 'seam']],
    why: 'El de afuera hace slant y el de adentro sale al flat. Pase rápido que castiga el blitz y sirve para ganar pocas yardas.',
  },
  four_verts: {
    name: 'Verticales',
    plan: [[['S2', 'S3'], 'seam'], [['S1'], 'fade'], [['W1'], 'go'], [['S3'], 'seam'], [['C'], 'check']],
    why: 'Todos profundo: el de afuera abre en fade y los de adentro van por los seams. Estira la defensa: contra tres profundos siempre hay uno más que defensores atrás.',
  },
  curl_flat: {
    name: 'Curl-Flat',
    plan: [[['S1'], 'curl'], [['S2', 'C'], 'flat'], [['W1'], 'curl'], [['S3'], 'seam'], [['C'], 'drag']],
    why: 'Curl afuera y flat abajo: el QB lee al defensor del flat. Si sube, curl; si se queda atrás, flat. Seguro contra zona.',
  },
  post_wheel: {
    name: 'Post-Wheel',
    plan: [[['S2', 'C'], 'wheel'], [['S1'], 'post'], [['W1'], 'hitch'], [['S3'], 'hitch'], [['C'], 'drag']],
    why: 'El de afuera corta al post y se lleva a su marca hacia el medio; el de adentro sale en wheel por la banda que quedó libre. Ideal contra hombre.',
  },
  stick: {
    name: 'Stick',
    plan: [[['S2'], 'hitch'], [['S3', 'C'], 'flat'], [['S1'], 'go'], [['W1'], 'slant'], [['C'], 'drag']],
    why: 'Hitch a 5 yardas con un flat al lado y un go que limpia la zona. Pase corto, rápido y seguro.',
  },
}

export const SITUATIONS = [
  { key: 'corto',     label: 'Pocas yardas',   concepts: ['slant_flat', 'stick', 'mesh', 'curl_flat'] },
  { key: 'profundo',  label: 'Pase profundo',  concepts: ['four_verts', 'post_wheel', 'flood', 'smash'] },
  { key: 'red_zone',  label: 'Red zone',       concepts: ['smash', 'slant_flat', 'mesh', 'post_wheel', 'stick'] },
  { key: 'vs_hombre', label: 'Contra hombre',  concepts: ['mesh', 'post_wheel', 'slant_flat', 'stick'] },
  { key: 'vs_zona',   label: 'Contra zona',    concepts: ['smash', 'flood', 'curl_flat', 'four_verts'] },
]

export const VS_DEFENSE = {
  cover0: { concepts: ['slant_flat', 'mesh', 'stick'],        tip: 'Sin safety y todos al hombre: pases rápidos antes de que llegue el rusher.' },
  cover1: { concepts: ['post_wheel', 'mesh', 'slant_flat'],   tip: 'Un safety y el resto al hombre: cruces y rutas que separan de la marca.' },
  cover2: { concepts: ['smash', 'four_verts', 'flood'],       tip: 'Dos safeties profundos: atacá la esquina (smash) o el medio entre ellos (seams).' },
  cover3: { concepts: ['flood', 'curl_flat', 'four_verts'],   tip: 'Tres profundos y uno abajo: sobrecargá una banda o castigá el espacio debajo.' },
}

const FORMATION_SHORT = {
  spread: 'Spread', trips_r: 'Trips Der', trips_l: 'Trips Izq',
  bunch_r: 'Bunch Der', bunch_l: 'Bunch Izq', stack: 'Stack',
}

// ---------------------------------------------------------------------
// Roles: identifica lado fuerte/débil y ordena receptores de afuera hacia adentro
// ---------------------------------------------------------------------
function assignRoles(players) {
  const qb = players.find(p => p.label === 'QB')
  const c = players.find(p => p.label === 'C')
  const wrs = players.filter(p => p !== qb && p !== c)
  const right = wrs.filter(p => p.x >= CENTER_X).sort((a, b) => b.x - a.x)
  const left = wrs.filter(p => p.x < CENTER_X).sort((a, b) => a.x - b.x)
  const strongRight = right.length >= left.length
  const strong = strongRight ? right : left
  const weak = strongRight ? left : right
  const roles = { C: c, QB: qb }
  strong.forEach((p, i) => { roles[`S${i + 1}`] = p })
  weak.forEach((p, i) => { roles[`W${i + 1}`] = p })
  return { roles, strongSign: strongRight ? 1 : -1 }
}

function makeRoute(player, routeKey, strongSign, isCenter, crossToStrong = false) {
  const def = GEN_ROUTES[routeKey]
  // El centro está en el medio: "afuera" para él es el lado fuerte.
  // crossToStrong: su cruce va hacia el lado fuerte (para que se cruce con el otro drag en el Mesh)
  const sign = isCenter ? (crossToStrong ? -strongSign : strongSign) : undefined
  return {
    id: uid('r'), playerId: player.id, type: 'route', curved: !!def.curved,
    points: yardsToPoints(def.pts, player, sign),
    _key: routeKey,
  }
}

// Aplica un concepto: devuelve rutas + orden de lectura [{label, route}]
function applyConcept(conceptKey, players) {
  const { roles, strongSign } = assignRoles(players)
  const used = new Set()
  const routes = [], reads = []
  for (const [options, routeKey] of CONCEPTS[conceptKey].plan) {
    const role = options.find(r => roles[r] && !used.has(r))
    if (!role) continue
    used.add(role)
    const p = roles[role]
    const cross = conceptKey === 'mesh' && role === 'C' && routeKey === 'drag_hi'
    routes.push(makeRoute(p, routeKey, strongSign, role === 'C', cross))
    reads.push({ label: p.label, route: GEN_ROUTES[routeKey].name, depth: GEN_ROUTES[routeKey].depth, playerId: p.id })
  }
  return { routes, reads }
}

// Modo libre: rutas al azar con reglas (una profunda, una corta, sin terminar todos en el mismo lugar)
function freeRoutes(players, random) {
  const { roles, strongSign } = assignRoles(players)
  const order = ['S1', 'S2', 'S3', 'W1', 'C'].filter(r => roles[r])
  const pool = {
    deep: ['go', 'post', 'corner', 'fade', 'seam', 'wheel'],
    mid: ['out', 'in', 'curl', 'comeback', 'out_deep'],
    short: ['slant', 'hitch', 'flat', 'drag'],
  }
  const pick = (arr) => arr[Math.floor(random() * arr.length)]

  for (let attempt = 0; attempt < 80; attempt++) {
    const keys = {}
    for (const role of order) {
      if (role === 'C') { keys[role] = pick(['check', 'drag', 'flat', 'hitch']); continue }
      const r = random()
      keys[role] = pick(r < 0.4 ? pool.deep : r < 0.7 ? pool.mid : pool.short)
    }
    const depths = order.map(r => GEN_ROUTES[keys[r]].depth)
    if (!depths.includes('deep') || !depths.includes('short')) continue
    if (order.filter(r => keys[r].startsWith('drag')).length > 1) continue
    // Wheel solo desde adentro (si no, choca con el de afuera)
    if (keys.S1 === 'wheel' || keys.W1 === 'wheel') continue

    const routes = order.map(role => makeRoute(roles[role], keys[role], strongSign, role === 'C'))
    // Que no terminen dos rutas a menos de 3,5 yardas
    const ends = routes.map(r => {
      const p = players.find(x => x.id === r.playerId)
      return [p.x + r.points[r.points.length - 2], p.y + r.points[r.points.length - 1]]
    })
    let tooClose = false
    for (let i = 0; i < ends.length && !tooClose; i++)
      for (let j = i + 1; j < ends.length; j++)
        if (Math.hypot(ends[i][0] - ends[j][0], ends[i][1] - ends[j][1]) < 3.5 * YD) { tooClose = true; break }
    if (tooClose) continue

    // Orden de lectura: primero la intermedia/profunda del lado fuerte, al final el check del centro
    const rank = { mid: 0, deep: 1, short: 2 }
    const reads = order
      .map(role => ({ role, label: roles[role].label, route: GEN_ROUTES[keys[role]].name, depth: GEN_ROUTES[keys[role]].depth, playerId: roles[role].id }))
      .sort((a, b) => (a.role === 'C') - (b.role === 'C') || rank[a.depth] - rank[b.depth])
    return { routes, reads }
  }
  return { routes: [], reads: [] }
}

// ---------------------------------------------------------------------
// Sugerir jugadores para cada puesto según el ranking
// ratings: { player_id: { skill: avg } }, overrides: { player_id: { pos: value } }
// ---------------------------------------------------------------------
export function suggestLineup(reads, roster, ratings, overrides = {}) {
  const pos = Object.fromEntries(POSITIONS.map(p => [p.key, p]))
  const score = (pl, key) => {
    const o = overrides[pl.id]?.[key]
    if (o != null) return Number(o)
    return positionScore(pos[key], ratings[pl.id] || {})
  }
  const anyRated = roster.some(pl => Object.keys(ratings[pl.id] || {}).length > 0)
  if (!anyRated) return null

  const available = [...roster]
  const take = (metric) => {
    let best = null, bestV = -1
    for (const pl of available) {
      const v = metric(pl)
      if (v != null && v > bestV) { best = pl; bestV = v }
    }
    if (!best) best = available[0]
    if (best) available.splice(available.indexOf(best), 1)
    return best
  }

  const lineup = {}
  lineup.QB = take(pl => score(pl, 'qb'))
  for (const r of reads) {
    if (r.label === 'C') {
      lineup.C = take(pl => score(pl, 'centro'))
    } else if (r.depth === 'deep') {
      lineup[r.label] = take(pl => {
        const wr = score(pl, 'wr'), v = ratings[pl.id]?.velocidad
        return wr == null && v == null ? null : ((wr ?? v) + (v ?? wr)) / 2
      })
    } else {
      lineup[r.label] = take(pl => score(pl, r.depth === 'short' ? 'slot' : 'wr'))
    }
  }
  return lineup
}

// ---------------------------------------------------------------------
// Generar opciones
//   opts: { formation, mode: 'situation'|'defense'|'free', situation, defense,
//           showDefense, seed, usedNames }
// ---------------------------------------------------------------------
export function generatePlays(opts, count = 3) {
  const random = rng(opts.seed)
  const formation = OFFENSE_FORMATIONS.find(f => f.key === opts.formation)
  const fShort = FORMATION_SHORT[opts.formation] || formation?.name || ''

  let conceptKeys = []
  if (opts.mode === 'situation') conceptKeys = SITUATIONS.find(s => s.key === opts.situation)?.concepts || []
  if (opts.mode === 'defense') conceptKeys = VS_DEFENSE[opts.defense]?.concepts || []
  // Mezclamos para que cada "Generar" traiga un orden distinto.
  // Si sabemos qué conceptos le funcionan al equipo (conceptWeights), van primero
  // (con un poco de azar para que no salga siempre lo mismo).
  const w = opts.conceptWeights || {}
  conceptKeys = conceptKeys
    .map(k => ({ k, score: (w[k]?.score ?? 0.5) + random() * 0.2 }))
    .sort((a, b) => b.score - a.score)
    .map(x => x.k)

  const usedNames = [...(opts.usedNames || [])]
  const results = []
  for (let i = 0; i < count; i++) {
    const players = buildFormation(opts.formation)
    let routes, reads, conceptKey = null, why
    if (opts.mode === 'free' || conceptKeys.length === 0) {
      ;({ routes, reads } = freeRoutes(players, random))
      why = 'Combinación libre: una ruta profunda para estirar, una corta como salida segura y el resto en el medio.'
    } else {
      conceptKey = conceptKeys[i % conceptKeys.length]
      ;({ routes, reads } = applyConcept(conceptKey, players))
      why = CONCEPTS[conceptKey].why
    }

    const diagram = { ...emptyDiagram(), players, routes: routes.map(({ _key, ...r }) => r) }
    if ((opts.mode === 'defense' && opts.showDefense) && opts.defense) {
      const def = buildDefense(opts.defense, players)
      diagram.players = [...players, ...def.players]
      diagram.routes = [...diagram.routes, ...def.routes]
      diagram.zones = def.zones
    }

    const descriptive = conceptKey
      ? `${fShort} ${CONCEPTS[conceptKey].name}`
      : `${fShort} ${reads.filter(r => r.label !== 'C').map(r => r.route).join('-')}`
    const codename = randomCodename(usedNames, random)
    usedNames.push(codename)

    results.push({
      key: `${opts.seed}-${i}`,
      conceptKey,
      conceptName: conceptKey ? CONCEPTS[conceptKey].name : 'Libre',
      formationName: formation?.name,
      descriptive, codename,
      why, reads, diagram,
    })
  }
  return results
}

export const DEFENSE_TIPS = VS_DEFENSE
