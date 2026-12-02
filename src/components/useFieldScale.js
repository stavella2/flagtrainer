import { useEffect, useRef, useState } from 'react'

// Medidas "lógicas" de la cancha. Los dibujos se guardan siempre en estas
// coordenadas, y en pantalla se escalan al ancho disponible.
export const FIELD_W = 400
export const FIELD_H = 300

// Devuelve un ref para el contenedor y la escala a aplicar al Stage de Konva
export function useFieldScale() {
  const containerRef = useRef(null)
  const [scale, setScale] = useState(1)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => {
      const w = el.clientWidth
      if (w > 0) setScale(Math.min(w / FIELD_W, 2))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return { containerRef, scale }
}
