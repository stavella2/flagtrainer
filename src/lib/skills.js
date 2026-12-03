// Habilidades que se califican (1 a 5) y cómo se arma el puntaje por posición.
// Para agregar o sacar una habilidad, alcanza con tocar esta lista.

export const SKILL_GROUPS = [
  {
    key: 'fisicas', label: '🏃 Físicas', skills: [
      { key: 'velocidad',   label: 'Velocidad',   hint: 'Velocidad final en carrera larga' },
      { key: 'explosion',   label: 'Explosión',   hint: 'Arranque, primeros 5 metros' },
      { key: 'agilidad',    label: 'Agilidad',    hint: 'Cambios de dirección' },
      { key: 'resistencia', label: 'Resistencia', hint: 'Mantiene el nivel todo el partido' },
    ],
  },
  {
    key: 'ofensivas', label: '⚔️ Ofensivas', skills: [
      { key: 'recepcion',  label: 'Recepción',            hint: 'Manos seguras, también en pelotas difíciles' },
      { key: 'cortes',     label: 'Cortes',               hint: 'Precisión de rutas y timing' },
      { key: 'separacion', label: 'Separación',           hint: 'Se saca la marca de encima' },
      { key: 'yac',        label: 'Juego tras recepción', hint: 'Gana yardas después de agarrarla' },
      { key: 'tiro_corto', label: 'Tiro corto',           hint: 'Precisión hasta ~10 yardas' },
      { key: 'tiro_largo', label: 'Tiro largo',           hint: 'Brazo y precisión en profundidad' },
      { key: 'lectura_of', label: 'Lectura ofensiva',     hint: 'Lee la defensa, progresa y decide rápido' },
      { key: 'snap',       label: 'Snap',                 hint: 'Snap limpio del centro' },
    ],
  },
  {
    key: 'defensivas', label: '🛡️ Defensivas', skills: [
      { key: 'deflagueo',   label: 'Deflagueo',          hint: 'Efectividad para sacar la flag' },
      { key: 'marca',       label: 'Marca al hombre',    hint: 'Se pega al receptor' },
      { key: 'zona',        label: 'Cobertura en zona',  hint: 'Entiende y cubre su espacio' },
      { key: 'rush',        label: 'Rush',               hint: 'Presión al QB desde las 7 yardas' },
      { key: 'lectura_def', label: 'Lectura defensiva',  hint: 'Anticipa la jugada' },
      { key: 'manos_def',   label: 'Manos en defensa',   hint: 'Desvía e intercepta pases' },
    ],
  },
  {
    key: 'generales', label: '🧠 Generales', skills: [
      { key: 'playbook',     label: 'Conocimiento del playbook', hint: 'Sabe las jugadas y su rol' },
      { key: 'comunicacion', label: 'Comunicación',              hint: 'Habla y ordena en cancha' },
    ],
  },
]

export const ALL_SKILLS = SKILL_GROUPS.flatMap(g => g.skills)
export const skillLabel = (key) => ALL_SKILLS.find(s => s.key === key)?.label || key

// Posiciones 5v5 y peso de cada habilidad en su puntaje (los pesos suman 1)
export const POSITIONS = [
  { key: 'qb',     side: 'offense', label: 'QB',              weights: { tiro_corto: 0.3, lectura_of: 0.3, tiro_largo: 0.2, agilidad: 0.1, playbook: 0.1 } },
  { key: 'centro', side: 'offense', label: 'Centro',          weights: { snap: 0.3, recepcion: 0.25, cortes: 0.15, yac: 0.1, playbook: 0.1, comunicacion: 0.1 } },
  { key: 'wr',     side: 'offense', label: 'Receptor abierto', weights: { velocidad: 0.25, recepcion: 0.25, separacion: 0.2, cortes: 0.2, explosion: 0.1 } },
  { key: 'slot',   side: 'offense', label: 'Receptor slot',   weights: { recepcion: 0.25, agilidad: 0.2, cortes: 0.2, yac: 0.2, explosion: 0.15 } },
  { key: 'rusher', side: 'defense', label: 'Rusher',          weights: { rush: 0.35, explosion: 0.3, deflagueo: 0.2, agilidad: 0.15 } },
  { key: 'cb',     side: 'defense', label: 'Cornerback',      weights: { marca: 0.3, velocidad: 0.2, manos_def: 0.2, agilidad: 0.15, deflagueo: 0.15 } },
  { key: 'safety', side: 'defense', label: 'Safety',          weights: { lectura_def: 0.3, zona: 0.25, velocidad: 0.2, manos_def: 0.15, comunicacion: 0.1 } },
  { key: 'lb',     side: 'defense', label: 'Linebacker',      weights: { deflagueo: 0.25, lectura_def: 0.25, zona: 0.2, explosion: 0.15, comunicacion: 0.15 } },
]

// Puntaje sugerido de una posición: promedio ponderado de las habilidades calificadas.
// Si faltan habilidades, se reparte el peso entre las que sí tienen nota.
// Devuelve null si no hay ninguna calificada.
export function positionScore(pos, skillAvgs) {
  let sum = 0, wsum = 0
  for (const [skill, w] of Object.entries(pos.weights)) {
    const v = skillAvgs[skill]
    if (v != null) { sum += v * w; wsum += w }
  }
  return wsum > 0 ? Math.round((sum / wsum) * 10) / 10 : null
}

// Cuánto del puntaje está respaldado por notas (0 a 1), para avisar si es poco confiable
export function positionCoverage(pos, skillAvgs) {
  let wsum = 0
  for (const [skill, w] of Object.entries(pos.weights)) if (skillAvgs[skill] != null) wsum += w
  return wsum
}

// Puntaje final: el ajuste manual manda sobre el sugerido
export function finalPositionScore(pos, skillAvgs, overrides = {}) {
  const o = overrides[pos.key]
  return o != null ? Number(o) : positionScore(pos, skillAvgs)
}

// A partir de las filas crudas (una por coach) arma { player_id: { skill: { avg, n } } }
export function aggregateRatings(rows) {
  const acc = {}
  for (const r of rows) {
    const p = (acc[r.player_id] ||= {})
    const s = (p[r.skill] ||= { sum: 0, n: 0 })
    s.sum += r.value; s.n += 1
  }
  const out = {}
  for (const [pid, skills] of Object.entries(acc)) {
    out[pid] = {}
    for (const [k, { sum, n }] of Object.entries(skills)) out[pid][k] = { avg: Math.round((sum / n) * 100) / 100, n }
  }
  return out
}

// { skill: avg } (sin la cantidad de coaches)
export const avgsOnly = (agg = {}) => Object.fromEntries(Object.entries(agg).map(([k, v]) => [k, v.avg]))

export const VISIBILITY = [
  { value: 'none',   label: 'No ven nada' },
  { value: 'skills', label: 'Ven sus habilidades' },
  { value: 'full',   label: 'Ven habilidades y puntaje por posición' },
]

// Color según el valor (1 a 5)
export function scoreColor(v) {
  if (v == null) return 'bg-slate-700'
  if (v >= 4.2) return 'bg-emerald-500'
  if (v >= 3.4) return 'bg-lime-500'
  if (v >= 2.6) return 'bg-amber-500'
  return 'bg-rose-500'
}
