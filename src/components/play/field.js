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
