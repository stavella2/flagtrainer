import { Stage, Layer, Circle, Arrow, Text, Group } from 'react-konva'
import FieldBackground from './FieldBackground'
import { useFieldScale, FIELD_W, FIELD_H } from './useFieldScale'

export default function DrillViewer({ data }) {
  const { containerRef, scale } = useFieldScale()

  if (!data || !data.items || data.items.length === 0) return null

  return (
    <div ref={containerRef} className="w-full bg-slate-950 border border-slate-800 rounded-lg overflow-hidden flex justify-center my-2">
      <Stage width={FIELD_W * scale} height={FIELD_H * scale} scaleX={scale} scaleY={scale} listening={false}>
        <Layer>
          <FieldBackground />

          {/* Renderizado de los elementos (sin interactividad) */}
          {data.items.map((item) => {
            if (item.type === 'cone') {
              return (
                <Circle
                  key={item.id}
                  x={item.x} y={item.y} radius={8}
                  fill="#ea580c" stroke="#c2410c" strokeWidth={2}
                />
              )
            }
            if (item.type === 'player') {
              return (
                <Group key={item.id} x={item.x} y={item.y}>
                  <Circle radius={12} fill="#2563eb" stroke="#1d4ed8" strokeWidth={2} />
                  <Text text="J" x={-4} y={-6} fontSize={14} fill="white" fontStyle="bold" />
                </Group>
              )
            }
            if (item.type === 'arrow') {
              return (
                <Arrow
                  key={item.id}
                  points={item.points}
                  stroke="#10b981" strokeWidth={3} fill="#10b981"
                  pointerLength={10} pointerWidth={10}
                />
              )
            }
            return null
          })}
        </Layer>
      </Stage>
    </div>
  )
}
