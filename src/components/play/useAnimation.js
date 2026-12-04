import { useEffect, useMemo, useRef, useState } from 'react'
import { buildAnimation } from './animation'

// Reproduce la animación de una jugada.
// Devuelve: positions (o null si está quieta en el inicio), controles y progreso.
export function useAnimation(diagram) {
  const anim = useMemo(() => buildAnimation(diagram), [diagram])
  const [t, setT] = useState(0)             // segundos de la jugada
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)     // 0.5 = cámara lenta
  const [active, setActive] = useState(false) // ya se empezó a animar (muestra posiciones)
  const raf = useRef(null)
  const last = useRef(null)

  useEffect(() => {
    if (!playing) return
    const tick = (now) => {
      if (last.current == null) last.current = now
      const dt = (now - last.current) / 1000
      last.current = now
      setT(prev => {
        const next = prev + dt * speed
        if (next >= anim.duration) { setPlaying(false); return anim.duration }
        return next
      })
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf.current); last.current = null }
  }, [playing, speed, anim])

  // Si cambia la jugada (por ejemplo, otra opción del generador), volvemos al inicio
  useEffect(() => { setT(0); setPlaying(false); setActive(false) }, [anim])

  const play = () => {
    setActive(true)
    if (t >= anim.duration) setT(0)
    setPlaying(true)
  }
  const pause = () => setPlaying(false)
  const reset = () => { setPlaying(false); setT(0); setActive(false) }
  const seek = (value) => { setActive(true); setPlaying(false); setT(value) }

  return {
    positions: active ? anim.at(t) : null,
    t, duration: anim.duration, snap: anim.snap,
    playing, play, pause, reset, seek,
    speed, setSpeed, active,
  }
}
