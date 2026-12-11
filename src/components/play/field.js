import { useEffect, useRef, useState } from 'react'

// Cancha de jugadas 5v5, en coordenadas "lógicas": 10 unidades = 1 yarda.
// La ofensiva ataca hacia ARRIBA. Se ve una franja de 30 yardas:
// 8 detrás de la línea de scrimmage y 22 hacia adelante.
// Si tu liga juega en una cancha de otro ancho, cambiá FIELD_YARDS_WIDE.
export const YD = 10
export const FIELD_YARDS_WIDE = 25
export const W = FIELD_YARDS_WIDE * YD   // 250
export const H = 30 * YD                 // 300
export const LOS_Y = 220                 // línea de scrimmage
export const CENTER_X = W / 2
export const RUSH_YARDS = 7              // el rusher arranca a 7 yardas

export const TEAM_COLORS = {
  O: { fill: '#2563eb', stroke: '#93c5fd', route: '#fbbf24', alt: '#c084fc' },
  D: { fill: '#dc2626', stroke: '#fca5a5', route: '#f87171' },
}

export const clampX = (x) => Math.max(8, Math.min(W - 8, x))
export const clampY = (y) => Math.max(8, Math.min(H - 8, y))

// (dx, dy) en yardas respecto del balón → coordenadas lógicas.
// dy positivo = hacia adelante (arriba en la pantalla).
export const fromYards = (dx, dy) => ({ x: CENTER_X + dx * YD, y: LOS_Y - dy * YD })

let counter = 0
export const uid = (prefix = 'id') => `${prefix}_${Date.now().toString(36)}_${(counter++).toString(36)}`

// Carril: franja vertical que va desde cerca de la línea hasta el fondo
export const LANE_TOP = 6
export const LANE_BOTTOM = LOS_Y - 2
export const laneY = () => ({ y: (LANE_TOP + LANE_BOTTOM) / 2, ry: (LANE_BOTTOM - LANE_TOP) / 2 })
export const ZONE_SHAPES = [
  { value: 'ellipse', label: 'Círculo',    icon: '⭕' },
  { value: 'rect',    label: 'Rectángulo', icon: '▭' },
  { value: 'lane',    label: 'Carril',     icon: '▮' },
]

export const emptyDiagram = () => ({ v: 2, players: [], routes: [], zones: [] })

// Escala el Stage al ancho del contenedor (con un máximo para compu)
export function useStageScale(maxScale = 2.2) {
  const containerRef = useRef(null)
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => { if (el.clientWidth > 0) setScale(Math.min(el.clientWidth / W, maxScale)) }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [maxScale])
  return { containerRef, scale }
}

// Ajusta un quiebre de ruta para que salga recto: el tramo se alinea a 0°/45°/90°
// (si está cerca) y la profundidad cae en yardas enteras desde la LOS.
export function snapRoutePoint(prev, pt) {
  let dx = pt[0] - prev[0], dy = pt[1] - prev[1]
  const len = Math.hypot(dx, dy)
  if (len < 2) return pt
  const ang = Math.atan2(dy, dx)
  const step = Math.PI / 4
  const snapped = Math.round(ang / step) * step
  let x = pt[0], y = pt[1]
  if (Math.abs(ang - snapped) <= 0.3) {          // ~17°
    const ux = Math.round(Math.cos(snapped)), uy = Math.round(Math.sin(snapped))
    if (uy === 0) {                                // horizontal: misma profundidad, ancho en yardas
      y = prev[1]
      x = prev[0] + Math.round((dx) / YD) * YD
    } else {                                       // vertical o diagonal: profundidad en yardas enteras
      y = LOS_Y - Math.round((LOS_Y - pt[1]) / YD) * YD
      if (y === prev[1]) y = prev[1] + uy * YD
      x = ux === 0 ? prev[0] : prev[0] + ux * Math.abs(y - prev[1])
    }
  } else {
    y = LOS_Y - Math.round((LOS_Y - pt[1]) / YD) * YD
  }
  return [clampX(x), clampY(y)]
}
