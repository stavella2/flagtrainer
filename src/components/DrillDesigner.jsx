import { useState, useRef } from 'react'
import { Stage, Layer, Circle, Arrow, Text, Group } from 'react-konva'
import FieldBackground from './FieldBackground'
import { useFieldScale, FIELD_W, FIELD_H } from './useFieldScale'
import { confirmDialog } from '../lib/ui'

// Largo mínimo (en coordenadas de cancha) para que una ruta se guarde.
// Evita flechas "fantasma" de un toque sin arrastrar.
const MIN_ARROW_LEN = 10

export default function DrillDesigner({ initialData, onChange }) {
  // Si hay datos guardados, los cargamos. Si no, empezamos vacío.
  const [items, setItems] = useState(initialData?.items || [])
  const [tool, setTool] = useState('cone') // 'cone', 'player', 'arrow', 'erase'

  const { containerRef, scale } = useFieldScale()
  const isDrawing = useRef(false)
  const currentArrowId = useRef(null)

  // Guardar los cambios hacia el componente padre
  const saveChanges = (newItems) => {
    setItems(newItems)
    onChange({ items: newItems })
  }

  // Posición del puntero (mouse o dedo) en coordenadas de cancha, sin importar la escala
  const getPos = (e) => e.target.getStage().getRelativePointerPosition()

  const isBackground = (e) => e.target === e.target.getStage()

  // Click / tap en el lienzo: agrega cono o jugador
  const handleStageTap = (e) => {
    if (!isBackground(e)) return
    const { x, y } = getPos(e)
    if (tool === 'cone') {
      saveChanges([...items, { id: Date.now(), type: 'cone', x, y }])
    } else if (tool === 'player') {
      saveChanges([...items, { id: Date.now(), type: 'player', x, y, label: 'J' }])
    }
  }

  // Arrastrar elementos (conos, jugadores)
  const handleDragEnd = (e, id) => {
    saveChanges(items.map(item => item.id === id ? { ...item, x: e.target.x(), y: e.target.y() } : item))
  }

  // Borrar elemento tocándolo con la herramienta "Borrar"
  const handleErase = (id) => {
    if (tool === 'erase') saveChanges(items.filter(item => item.id !== id))
  }

  // --- Dibujar rutas (arrastrar con mouse o dedo) ---
  const handlePointerDown = (e) => {
    if (tool !== 'arrow' || !isBackground(e)) return
    isDrawing.current = true
    const { x, y } = getPos(e)
    const id = Date.now()
    currentArrowId.current = id
    setItems(prev => [...prev, { id, type: 'arrow', points: [x, y, x, y] }])
  }

  const handlePointerMove = (e) => {
    if (!isDrawing.current || tool !== 'arrow') return
    const { x, y } = getPos(e)
    setItems(prev => prev.map(item =>
      item.id === currentArrowId.current
        ? { ...item, points: [item.points[0], item.points[1], x, y] }
        : item
    ))
  }

  const handlePointerUp = () => {
    if (!isDrawing.current) return
    isDrawing.current = false
    // Descartamos la ruta si quedó demasiado corta
    const drawnId = currentArrowId.current
    currentArrowId.current = null
    saveChanges(items.filter(item => {
      if (item.id !== drawnId) return true
      const [x1, y1, x2, y2] = item.points
      return Math.hypot(x2 - x1, y2 - y1) >= MIN_ARROW_LEN
    }))
  }

  const btn = (active, color) =>
    `px-3 py-1.5 text-xs rounded ${active ? `${color} text-white` : 'bg-slate-700 text-slate-300'}`

  return (
    <div className="space-y-2">
      {/* Barra de Herramientas */}
      <div className="flex flex-wrap gap-1 bg-slate-800 p-2 rounded-t-lg border border-slate-700">
        <button type="button" onClick={() => setTool('cone')} className={btn(tool === 'cone', 'bg-orange-600')}>🔶 Cono</button>
        <button type="button" onClick={() => setTool('player')} className={btn(tool === 'player', 'bg-blue-600')}>🏃 Jugador</button>
        <button type="button" onClick={() => setTool('arrow')} className={btn(tool === 'arrow', 'bg-emerald-600')}>➡️ Ruta</button>
        <button type="button" onClick={() => setTool('erase')} className={btn(tool === 'erase', 'bg-rose-600')}>🗑️ Borrar</button>
        <button type="button" onClick={async () => { if (await confirmDialog('¿Limpiar todo el dibujo?')) saveChanges([]) }} className="px-3 py-1.5 text-xs rounded bg-slate-900 text-rose-400 ml-auto">Limpiar</button>
      </div>

      {/* Lienzo: touch-action none evita que la página se desplace mientras se dibuja con el dedo */}
      <div
        ref={containerRef}
        className="w-full bg-slate-900 border-x border-b border-slate-700 rounded-b-lg overflow-hidden flex justify-center cursor-crosshair"
        style={{ touchAction: 'none' }}
      >
        <Stage
          width={FIELD_W * scale}
          height={FIELD_H * scale}
          scaleX={scale}
          scaleY={scale}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onClick={handleStageTap}
          onTap={handleStageTap}
        >
          <Layer>
            <FieldBackground />

            {items.map((item) => {
              const common = {
                draggable: tool !== 'erase' && tool !== 'arrow',
                onDragEnd: (e) => handleDragEnd(e, item.id),
                onClick: () => handleErase(item.id),
                onTap: () => handleErase(item.id),
              }
              if (item.type === 'cone') {
                return (
                  <Circle
                    key={item.id} {...common}
                    x={item.x} y={item.y} radius={8} hitStrokeWidth={16}
                    fill="#ea580c" stroke="#c2410c" strokeWidth={2}
                  />
                )
              }
              if (item.type === 'player') {
                return (
                  <Group key={item.id} {...common} x={item.x} y={item.y}>
                    <Circle radius={12} fill="#2563eb" stroke="#1d4ed8" strokeWidth={2} />
                    <Text text="J" x={-4} y={-6} fontSize={14} fill="white" fontStyle="bold" listening={false} />
                  </Group>
                )
              }
              if (item.type === 'arrow') {
                return (
                  <Arrow
                    key={item.id}
                    points={item.points}
                    stroke="#10b981" strokeWidth={3} fill="#10b981" hitStrokeWidth={18}
                    pointerLength={10} pointerWidth={10}
                    onClick={() => handleErase(item.id)}
                    onTap={() => handleErase(item.id)}
                  />
                )
              }
              return null
            })}
          </Layer>
        </Stage>
      </div>
      <p className="text-[10px] text-slate-500 text-center">Elegí una herramienta, tocá la cancha para agregar, o arrastrá para dibujar rutas.</p>
    </div>
  )
}
