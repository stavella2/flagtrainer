// Generador de jugadas ofensivas 5v5.
// Arma rutas que se complementan según un concepto clásico, una situación
// o la defensa rival; también tiene un modo libre con reglas básicas.
import { CENTER_X, YD, emptyDiagram, uid } from '../components/play/field'
import { OFFENSE_FORMATIONS, buildFormation, buildDefense, yardsToPoints } from '../components/play/presets'
import { rng, randomCodename } from './playNames'
import { buildAnimation, checkBallRules } from '../components/play/animation'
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
  // Variantes y rutas nuevas para que Houdini no repita
  hitch6:   { name: 'Hitch',    depth: 'short', pts: [[0, 6], [-0.5, 5]] },
  sit:      { name: 'Sit',      depth: 'short', pts: [[-1.5, 5], [-1.5, 4.5]] },
  arrow:    { name: 'Arrow',    depth: 'short', pts: [[4, 2.5]] },
  whip:     { name: 'Whip',     depth: 'short', pts: [[-2, 3], [-0.5, 3.5], [3, 3]] },
  snag:     { name: 'Snag',     depth: 'short', pts: [[0, 3], [-3, 5.5], [-3, 5]] },
  slant_q:  { name: 'Slant',    depth: 'short', pts: [[0, 1], [-5, 5]] },
  dig:      { name: 'Dig',      depth: 'mid',   pts: [[0, 10], [-8, 10]] },
  in_low:   { name: 'In',       depth: 'mid',   pts: [[0, 5], [-6, 5]] },
  out7:     { name: 'Out',      depth: 'mid',   pts: [[0, 7], [5, 7]] },
  curl8:    { name: 'Curl',     depth: 'mid',   pts: [[0, 8.5], [-1, 7]] },
  sail:     { name: 'Sail',     depth: 'deep',  pts: [[0, 6], [4.5, 11]] },
  post_corner: { name: 'Post-Corner', depth: 'deep', pts: [[0, 6], [-2, 9], [3, 13]] },
  stop_go:  { name: 'Stop & Go', depth: 'deep', pts: [[0, 5], [0, 4], [0, 14]] },
  out_up:   { name: 'Out & Up', depth: 'deep',  pts: [[0, 5], [3, 5], [3, 14]] },
  slant_go: { name: 'Sluggo',   depth: 'deep',  pts: [[0, 2], [-2, 4], [-2, 14]] },
  go_bend:  { name: 'Go',       depth: 'deep',  pts: [[0.5, 8], [1.5, 14]] },
  // Corridas (dy negativo = hacia atrás de la línea)
  jet:      { name: 'Jet sweep', depth: 'run',  pts: [[-2, -3], [-6, -4.5], [-11, -3], [-14, 1], [-14, 12]], curved: true },
  sweep_w:  { name: 'Sweep',    depth: 'run',   pts: [[-3, -3], [-8, -4.5], [-16, -3], [-19, 1], [-19, 12]], curved: true },
  toss:     { name: 'Toss',     depth: 'run',   pts: [[1, -3], [4, -7.5], [7, -8], [9.5, -4], [10, 12]], curved: true },
  rev_in:   { name: 'Reverse',  depth: 'run',   pts: [[-2, -3], [-6, -4.5], [-9, -4]], curved: true },
  rev_out:  { name: 'Reverse',  depth: 'run',   pts: [[-3, -4], [-9, -5], [-17, -4], [-20, 1], [-20, 12]], curved: true },
  // Para jugadas con más de un pasador
  fake_run: { name: 'Amague de corrida', depth: 'run', pts: [[-2, -2.5], [-5.5, -4], [-5.5, -2]], curved: true },
  fake_hold:{ name: 'Recibe y lanza', depth: 'run', pts: [[-2, -2.5], [-5, -4.5], [-4, -6]], curved: true },
  step_back:{ name: 'Atrás (pase lateral)', depth: 'run', pts: [[-1, -6]] },
  trail:    { name: 'Trail',    depth: 'short', pts: [[0, 2], [3, 3.5], [6, 4.5], [8, 4.8]], curved: true },
  qb_wheel: { name: 'Wheel (QB)', depth: 'deep', pts: [[3, 0], [6, 3], [6, 14]], curved: true },
  qb_stay:  { name: 'Recibe atrás', depth: 'short', pts: [[0.5, -1]] },
}

// Elige una variante: la ruta de un plan puede ser una clave o una lista de claves
const pickRoute = (r, random) => (Array.isArray(r) ? r[Math.floor(random() * r.length)] : r)

// ---------------------------------------------------------------------
// Conceptos. Cada línea: [roles posibles, ruta]. El orden es el orden de
// lectura del QB. Roles: S1/S2/S3 = lado fuerte de afuera hacia adentro,
// W1 = lado débil, C = centro.
// ---------------------------------------------------------------------
export const CONCEPTS = {
  smash: {
    name: 'Smash',
    plan: [[['S2'], ['corner', 'corner', 'post_corner']], [['S1'], ['hitch', 'hitch6']], [['S3', 'C'], ['flat', 'arrow']], [['W1'], ['fade', 'slant', 'curl', 'stop_go']], [['C'], ['check', 'sit', 'drag']]],
    why: 'El de afuera corta corto (hitch) y el de adentro sale al córner. El defensor de la esquina queda en conflicto: si baja, el córner queda libre; si se va atrás, el hitch.',
  },
  flood: {
    name: 'Flood',
    plan: [[['S2'], ['out_deep', 'sail']], [['S3', 'C'], ['flat', 'arrow']], [['S1'], ['go', 'go_bend']], [['W1'], ['post', 'dig', 'curl']], [['C'], ['check', 'sit']]],
    why: 'Tres receptores en tres niveles hacia la misma banda: profundo, medio y corto. Sobrecarga una zona y el QB lee de arriba hacia abajo.',
  },
  mesh: {
    name: 'Mesh',
    plan: [[['S2', 'S3'], 'drag'], [['W1', 'C'], 'drag_hi'], [['S1'], ['corner', 'go', 'out7']], [['C'], ['check', 'sit']], [['S3'], ['seam', 'sit']]],
    why: 'Dos cruces cortos que se cruzan en el medio y generan "bloqueos" naturales a los marcadores. Muy difícil de seguir al hombre.',
  },
  slant_flat: {
    name: 'Slant-Flat',
    plan: [[['S1'], ['slant', 'slant_q']], [['S2'], ['flat', 'arrow']], [['W1'], ['slant', 'hitch', 'slant_go']], [['C'], ['check', 'sit', 'whip']], [['S3'], ['seam', 'go']]],
    why: 'El de afuera hace slant y el de adentro sale al flat. Pase rápido que castiga el blitz y sirve para ganar pocas yardas.',
  },
  four_verts: {
    name: 'Verticales',
    plan: [[['S2', 'S3'], 'seam'], [['S1'], ['fade', 'go', 'stop_go']], [['W1'], ['go', 'fade', 'out_up']], [['S3'], 'seam'], [['C'], ['check', 'sit']]],
    why: 'Todos profundo: el de afuera abre en fade y los de adentro van por los seams. Estira la defensa: contra tres profundos siempre hay uno más que defensores atrás.',
  },
  curl_flat: {
    name: 'Curl-Flat',
    plan: [[['S1'], ['curl', 'curl8', 'comeback']], [['S2', 'C'], ['flat', 'arrow']], [['W1'], ['curl', 'out', 'hitch6']], [['S3'], ['seam', 'go']], [['C'], ['drag', 'sit']]],
    why: 'Curl afuera y flat abajo: el QB lee al defensor del flat. Si sube, curl; si se queda atrás, flat. Seguro contra zona.',
  },
  post_wheel: {
    name: 'Post-Wheel',
    plan: [[['S2', 'C'], 'wheel'], [['S1'], ['post', 'slant_go']], [['W1'], ['hitch', 'slant', 'curl']], [['S3'], ['hitch', 'sit']], [['C'], ['drag', 'check']]],
    why: 'El de afuera corta al post y se lleva a su marca hacia el medio; el de adentro sale en wheel por la banda que quedó libre. Ideal contra hombre.',
  },
  stick: {
    name: 'Stick',
    plan: [[['S2'], ['hitch', 'hitch6']], [['S3', 'C'], ['flat', 'arrow']], [['S1'], ['go', 'fade']], [['W1'], ['slant', 'in_low', 'out']], [['C'], ['drag', 'check']]],
    why: 'Hitch a 5 yardas con un flat al lado y un go que limpia la zona. Pase corto, rápido y seguro.',
  },
  snag: {
    name: 'Snag',
    plan: [[['S2'], 'snag'], [['S1'], ['corner', 'fade']], [['S3', 'C'], ['flat', 'arrow']], [['W1'], ['slant', 'hitch', 'dig']], [['C'], ['check', 'drag']]],
    why: 'Triángulo en un costado: el de afuera se va al córner, el slot se sienta adentro (snag) y otro sale al flat. Tres lecturas rápidas sobre dos defensores.',
  },
  levels: {
    name: 'Levels',
    plan: [[['S2', 'S3'], 'in_low'], [['S1'], 'dig'], [['W1'], ['go', 'fade', 'curl']], [['C'], ['check', 'sit']], [['S3'], ['seam', 'flat']]],
    why: 'Dos "in" del mismo lado a distinta altura (5 y 10 yardas). El defensor de zona sólo puede tapar uno: el QB lee de abajo hacia arriba.',
  },
  dagger: {
    name: 'Dagger',
    plan: [[['S2'], 'seam'], [['S1'], 'dig'], [['W1'], ['post', 'go', 'curl']], [['C'], ['check', 'drag']], [['S3'], ['flat', 'sit']]],
    why: 'El slot sube por el seam y se lleva al profundo; detrás aparece el de afuera cortando al medio a 10 yardas (dig) en el espacio que dejó.',
  },
  sail: {
    name: 'Sail',
    plan: [[['S1'], ['go', 'go_bend']], [['S2'], 'sail'], [['S3', 'C'], ['flat', 'arrow']], [['W1'], ['dig', 'post', 'curl']], [['C'], ['check', 'sit']]],
    why: 'Flood a tres alturas con un out profundo (sail): go que limpia, sail a 11 y flat. Muy bueno contra cover 3.',
  },
  drive: {
    name: 'Drive',
    plan: [[['S2', 'S3'], 'drag'], [['S1'], 'dig'], [['W1'], ['go', 'fade', 'post']], [['C'], ['check', 'sit']], [['S3'], ['flat', 'seam']]],
    why: 'Drag por debajo y dig por arriba en la misma línea: el linebacker no puede tapar a los dos.',
  },
  // ---------------- Corridas ----------------
  jet: {
    name: 'Jet', kind: 'run',
    plan: [[['S2', 'S3'], 'jet'], [['S1'], ['go', 'fade']], [['W1'], ['go', 'post']], [['C'], ['seam', 'go']]],
    ball: [['handoff', 'QB', 0]],
    why: 'El slot cruza por detrás a toda velocidad, recibe el handoff y dobla por la banda contraria. Los demás corren profundo para llevarse a sus marcas.',
  },
  sweep: {
    name: 'Sweep', kind: 'run',
    plan: [[['W1'], 'sweep_w'], [['S1'], ['go', 'fade']], [['S2'], ['go', 'post', 'corner']], [['C'], ['seam', 'drag']], [['S3'], ['go', 'seam']]],
    ball: [['handoff', 'QB', 0]],
    why: 'El receptor del lado débil viene hacia el QB, recibe y sale por el lado fuerte, donde los receptores ya se llevaron a los defensores hacia el fondo.',
  },
  toss: {
    name: 'Toss', kind: 'run',
    plan: [[['C'], 'toss'], [['S1'], ['go', 'fade']], [['S2'], ['go', 'corner']], [['W1'], ['go', 'post', 'slant']], [['S3'], ['go', 'seam']]],
    ball: [['pitch', 'QB', 0]],
    why: 'El center sale hacia afuera por detrás de la línea y el QB le tira un pitch. Corrida rápida por afuera cuando el rusher viene encima.',
  },
  reverse: {
    name: 'Reverse', kind: 'run',
    plan: [[['S2', 'S3'], 'rev_in'], [['W1'], 'rev_out'], [['S1'], ['go', 'fade']], [['C'], ['seam', 'go']]],
    ball: [['handoff', 'QB', 0], ['handoff', 0, 1]],
    why: 'Parece un jet hacia un lado, pero el que recibe se la entrega al que viene en sentido contrario. La defensa persigue el primer movimiento y queda mal parada.',
  },
  // ---------------- Múltiples QB ----------------
  flea: {
    name: 'Flea flicker', kind: 'multi',
    plan: [[['S2', 'S3'], 'fake_run'], [['S1'], ['post', 'go', 'post_corner']], [['W1'], ['go', 'stop_go']], [['C'], ['seam', 'drag']]],
    ball: [['handoff', 'QB', 0], ['pitch', 0, 'QB'], ['pass', 'QB', 1]],
    why: 'Amague de corrida: el QB entrega, el que recibe se la devuelve con un pitch y el QB lanza profundo mientras la defensa se fue encima de la corrida.',
  },
  double_pass: {
    name: 'Doble pase', kind: 'multi',
    plan: [[['S1'], 'step_back'], [['W1'], ['go', 'post', 'fade']], [['S2'], ['corner', 'seam']], [['C'], ['check', 'drag']], [['S3'], ['seam', 'go']]],
    ball: [['pitch', 'QB', 0], ['pass', 0, 1]],
    why: 'Pase lateral hacia atrás al receptor de afuera, que lanza en profundidad. El pase lateral no cuenta como pase adelantado: sigue habiendo un solo pase hacia adelante.',
  },
  qb_receptor: {
    name: 'QB receptor', kind: 'multi',
    plan: [[['S2', 'S3'], 'fake_hold'], [['QB'], 'qb_wheel'], [['S1'], ['go', 'post']], [['W1'], ['go', 'slant']], [['C'], ['seam', 'check']]],
    ball: [['handoff', 'QB', 0], ['pass', 0, 1]],
    why: 'El QB entrega y sale como receptor por la banda. El que recibió lanza hacia el QB, que nadie marca porque "ya no tiene la pelota".',
  },
  hook_lateral: {
    name: 'Hook & Ladder', kind: 'multi',
    plan: [[['S1'], ['curl', 'hitch6']], [['S2'], 'trail'], [['W1'], ['go', 'post']], [['C'], ['check', 'drag']], [['S3'], ['seam', 'go']]],
    ball: [['pass', 'QB', 0], ['pitch', 0, 1]],
    why: 'Pase al curl y, cuando la defensa se cierra sobre él, pitch hacia atrás al compañero que pasa por detrás a toda velocidad.',
  },
  double_move: {
    name: 'Doble movimiento',
    plan: [[['S1'], ['stop_go', 'out_up', 'slant_go']], [['W1'], ['stop_go', 'out_up', 'post_corner']], [['S2'], ['hitch', 'out', 'slant']], [['C'], ['check', 'drag']], [['S3'], ['flat', 'sit']]],
    why: 'Se vende la ruta corta (hitch, out o slant) y cuando el defensor salta, se va profundo. Ideal después de haber completado esas rutas cortas.',
  },
}

export const SITUATIONS = [
  { key: 'corto',     label: 'Pocas yardas',   concepts: ['slant_flat', 'stick', 'mesh', 'curl_flat', 'snag', 'levels'] },
  { key: 'profundo',  label: 'Pase profundo',  concepts: ['four_verts', 'post_wheel', 'flood', 'smash', 'sail', 'double_move', 'dagger'] },
  { key: 'red_zone',  label: 'Red zone',       concepts: ['smash', 'slant_flat', 'mesh', 'post_wheel', 'stick', 'snag'] },
  { key: 'vs_hombre', label: 'Contra hombre',  concepts: ['mesh', 'post_wheel', 'slant_flat', 'stick', 'double_move', 'drive'] },
  { key: 'corrida',   label: 'Corrida',        concepts: ['jet', 'sweep', 'toss', 'reverse'] },
  { key: 'multi_qb',  label: 'Múltiples QB',   concepts: ['flea', 'double_pass', 'qb_receptor', 'hook_lateral'] },
  { key: 'vs_zona',   label: 'Contra zona',    concepts: ['smash', 'flood', 'curl_flat', 'four_verts', 'levels', 'dagger', 'sail', 'snag'] },
]

export const VS_DEFENSE = {
  cover0: { concepts: ['slant_flat', 'mesh', 'stick', 'drive'],        tip: 'Sin safety y todos al hombre: pases rápidos antes de que llegue el rusher.' },
  cover1: { concepts: ['post_wheel', 'mesh', 'slant_flat', 'double_move', 'drive'],   tip: 'Un safety y el resto al hombre: cruces y rutas que separan de la marca.' },
  cover2: { concepts: ['smash', 'four_verts', 'flood', 'dagger', 'snag'],       tip: 'Dos safeties profundos: atacá la esquina (smash) o el medio entre ellos (seams).' },
  cover3: { concepts: ['flood', 'curl_flat', 'four_verts', 'sail', 'levels'],   tip: 'Tres profundos y uno abajo: sobrecargá una banda o castigá el espacio debajo.' },
}

const FORMATION_SHORT = {
  spread: 'Spread', trips_r: 'Trips Der', trips_l: 'Trips Izq',
  bunch_r: 'Bunch Der', bunch_l: 'Bunch Izq', stack: 'Stack',
}

// ---------------------------------------------------------------------
// Roles: identifica lado fuerte/débil y ordena receptores de afuera hacia adentro
// ---------------------------------------------------------------------
function assignRoles(players, flip = false) {
  const qb = players.find(p => p.label === 'QB')
  const c = players.find(p => p.label === 'C')
  const wrs = players.filter(p => p !== qb && p !== c)
  const right = wrs.filter(p => p.x >= CENTER_X).sort((a, b) => b.x - a.x)
  const left = wrs.filter(p => p.x < CENTER_X).sort((a, b) => a.x - b.x)
  const strongRight = right.length === left.length ? !flip : right.length > left.length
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
function applyConcept(conceptKey, players, random = Math.random) {
  const { roles, strongSign } = assignRoles(players, random() < 0.5)
  // El QB también puede ser receptor en algunas jugadas
  const used = new Set()
  const routes = [], reads = []
  for (const [options, routeOpt] of CONCEPTS[conceptKey].plan) {
    const routeKey = pickRoute(routeOpt, random)
    const role = options.find(r => roles[r] && !used.has(r))
    if (!role) continue
    used.add(role)
    const p = roles[role]
    const cross = conceptKey === 'mesh' && role === 'C' && routeKey === 'drag_hi'
    const r = makeRoute(p, routeKey, strongSign, role === 'C' || role === 'QB', cross)
    routes.push(r)
    reads.push({ label: p.label, route: GEN_ROUTES[routeKey].name, depth: GEN_ROUTES[routeKey].depth, playerId: p.id })
  }
  // Cadena de la pelota: los números apuntan a las líneas del plan (0 = primera)
  let ball
  const spec = CONCEPTS[conceptKey].ball
  if (spec) {
    const who = (x) => (x === 'QB' ? roles.QB?.id : reads[x]?.playerId)
    const events = spec.map(([kind, f, t], i) => ({ id: uid('b'), kind, from: who(f), to: who(t) }))
    if (events.every(e => e.from && e.to)) ball = { snapTo: null, events }
  }
  return { routes, reads, ball }
}

// Modo libre: rutas al azar con reglas (una profunda, una corta, sin terminar todos en el mismo lugar)
function freeRoutes(players, random) {
  const { roles, strongSign } = assignRoles(players, random() < 0.5)
  const order = ['S1', 'S2', 'S3', 'W1', 'C'].filter(r => roles[r])
  const pool = {
    deep: ['go', 'post', 'corner', 'fade', 'seam', 'wheel', 'sail', 'post_corner', 'stop_go', 'out_up', 'slant_go'],
    mid: ['out', 'in', 'curl', 'comeback', 'out_deep', 'dig', 'out7', 'curl8', 'in_low'],
    short: ['slant', 'hitch', 'flat', 'drag', 'hitch6', 'sit', 'arrow', 'whip', 'snag'],
  }
  const pick = (arr) => arr[Math.floor(random() * arr.length)]

  for (let attempt = 0; attempt < 80; attempt++) {
    const keys = {}
    for (const role of order) {
      if (role === 'C') { keys[role] = pick(['check', 'drag', 'flat', 'hitch', 'sit', 'whip']); continue }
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
  // Sorteo ponderado: los que mejor funcionan salen más seguido, pero todos tienen chance.
  // Los conceptos que se mostraron en el último "Generar" quedan para el final.
  const w = opts.conceptWeights || {}
  const recent = new Set(opts.recentConcepts || [])
  const pool = conceptKeys.map(k => ({ k, weight: 0.35 + (w[k]?.score ?? 0.5) }))
  const ordered = []
  while (pool.length) {
    const total = pool.reduce((s, x) => s + x.weight * (recent.has(x.k) ? 0.15 : 1), 0)
    let r = random() * total, idx = 0
    for (; idx < pool.length; idx++) {
      r -= pool[idx].weight * (recent.has(pool[idx].k) ? 0.15 : 1)
      if (r <= 0) break
    }
    ordered.push(pool.splice(Math.min(idx, pool.length - 1), 1)[0].k)
  }
  conceptKeys = ordered

  const usedNames = [...(opts.usedNames || [])]
  const results = []
  for (let i = 0; i < count; i++) {
    const players = buildFormation(opts.formation)
    let routes, reads, conceptKey = null, why
    let ball
    if (opts.mode === 'free' || conceptKeys.length === 0) {
      ;({ routes, reads } = freeRoutes(players, random))
      why = 'Combinación libre: una ruta profunda para estirar, una corta como salida segura y el resto en el medio.'
    } else {
      // Las jugadas con varios pases se prueban contra el reglamento: si una variante no cumple
      // se sortea otra, y si el concepto no sale con esta formación se pasa al siguiente.
      let legal = false
      for (let c = 0; c < conceptKeys.length && !legal; c++) {
        conceptKey = conceptKeys[(i + c) % conceptKeys.length]
        for (let attempt = 0; attempt < 12; attempt++) {
          ;({ routes, reads, ball } = applyConcept(conceptKey, players, random))
          if (!ball) { legal = true; break }
          const test = { ...emptyDiagram(), players, routes: routes.map(({ _key, ...r }) => r), ball }
          if (checkBallRules(test, buildAnimation(test)).length === 0) { legal = true; break }
        }
      }
      why = CONCEPTS[conceptKey].why
    }

    const diagram = { ...emptyDiagram(), players, routes: routes.map(({ _key, ...r }) => r) }
    if (ball) diagram.ball = ball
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
      ballSteps: ball ? ball.events.map(e => {
        const lab = (id) => players.find(p => p.id === id)?.label
        const k = e.kind === 'pass' ? 'Pase' : e.kind === 'pitch' ? 'Pitch' : 'Handoff'
        return `${k} ${lab(e.from)} → ${lab(e.to)}`
      }) : null,
    })
  }
  return results
}

export const DEFENSE_TIPS = VS_DEFENSE
