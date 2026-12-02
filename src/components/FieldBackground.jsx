import { Line, Text } from 'react-konva'
import { FIELD_W, FIELD_H } from './useFieldScale'

// Fondo de cancha compartido entre el editor y el visor, así se ven igual
export default function FieldBackground() {
  return (
    <>
      <Line points={[0, FIELD_H / 2, FIELD_W, FIELD_H / 2]} stroke="#334155" strokeWidth={2} dash={[10, 5]} listening={false} />
      <Text text="MEDIA CANCHA" x={10} y={10} fontSize={12} fill="#475569" listening={false} />
      <Text text="END ZONE" x={FIELD_W / 2 - 30} y={FIELD_H - 30} fontSize={12} fill="#475569" listening={false} />
    </>
  )
}
