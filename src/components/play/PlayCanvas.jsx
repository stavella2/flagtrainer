import { forwardRef } from 'react'
import { Stage, Layer, Rect, Line, Text, Circle, Ellipse, Arrow, Group } from 'react-konva'
import { W, H, YD, LOS_Y, CENTER_X, RUSH_YARDS, TEAM_COLORS } from './field'
import { PLAYER_R } from './presets'

// Fondo de cancha: líneas cada 5 yardas, línea de scrimmage y línea del rusher
function FieldLines() {
  const lines = []
  for (let yd = -5; yd <= 20; yd += 5) {
    const y = LOS_Y - yd * YD
    if (yd === 0) continue
    lines.push(<Line key={yd} points={[0, y, W, y]} stroke="#1e3a2a" strokeWidth={1} />)
    if (yd > 0) lines.push(<Text key={`t${yd}`} text={`${yd}`} x={4} y={y - 10} fontSize={8} fill="#2f5d43" />)
  }
  const rushY = LOS_Y - RUSH_YARDS * YD
  return (
    <>
      <Rect x={0} y={0} width={W} height={H} fill="#0b2418" />
      {lines}
      <Line points={[0, rushY, W, rushY]} stroke="#7f1d1d" strokeWidth={1} dash={[3, 4]} />
      <Text text="7 yd" x={14} y={rushY - 9} fontSize={7} fill="#b45353" />
      <Line points={[0, LOS_Y, W, LOS_Y]} stroke="#60a5fa" strokeWidth={1.5} />
      <Text text="LOS" x={4} y={LOS_Y - 9} fontSize={7} fill="#60a5fa" />
      {/* balón */}
      <Ellipse x={CENTER_X} y={LOS_Y - 2} radiusX={3} radiusY={2} fill="#a16207" />
    </>
  )
}

// Dibuja una ruta según su tipo. points son relativos al jugador.
export function RouteShape({ route, color, opacity = 1, dashed }) {
  const pts = route.points
  if (!pts || pts.length < 4) return null
  const tension = route.curved ? 0.5 : 0

  if (route.type === 'block') {
    const n = pts.length
    const [x1, y1, x2, y2] = [pts[n - 4], pts[n - 3], pts[n - 2], pts[n - 1]]
    const len = Math.hypot(x2 - x1, y2 - y1) || 1
    const px = -(y2 - y1) / len * 6, py = (x2 - x1) / len * 6
    return (
      <Group opacity={opacity} listening={false}>
        <Line points={pts} stroke={color} strokeWidth={2} tension={tension} lineCap="round" lineJoin="round" />
        <Line points={[x2 - px, y2 - py, x2 + px, y2 + py]} stroke={color} strokeWidth={2.5} lineCap="round" />
      </Group>
    )
  }

  return (
    <Arrow
      points={pts} tension={tension} opacity={opacity} listening={false}
      stroke={color} fill={color}
      strokeWidth={route.type === 'motion' ? 1.5 : 2}
      dash={dashed || route.type === 'motion' ? [4, 3] : undefined}
      pointerLength={5} pointerWidth={5} lineCap="round" lineJoin="round"
    />
  )
}

// Lienzo de una jugada. Sirve para mostrar (interactive=false) y para editar.
const PlayCanvas = forwardRef(function PlayCanvas({
  diagram, scale = 1, interactive = false,
  selectedId = null, mode = 'move', draft = null,
  onFieldTap, onPlayerTap, onPlayerDragEnd, onZoneTap, onZoneDragEnd,
  positions = null,   // animación: { id: {x, y} } con la posición actual de cada jugador
  highlightId = null, // resalta un jugador con un aro amarillo (quiz)
}, ref) {
  const players = diagram?.players || []
  const routes = diagram?.routes || []
  const zones = diagram?.zones || []
  const byId = Object.fromEntries(players.map(p => [p.id, p]))
  const animating = !!positions
  const canDrag = interactive && mode === 'move' && !animating
  const posOf = (p) => positions?.[p.id] || p

  const handleStageTap = (e) => {
    if (!interactive) return
    // Solo si se tocó el fondo (no un jugador ni una zona)
    if (e.target.getParent()?.name() !== 'field' && e.target !== e.target.getStage()) return
    const pos = e.target.getStage().getRelativePointerPosition()
    onFieldTap?.(pos)
  }

  return (
    <Stage
      ref={ref}
      width={W * scale} height={H * scale} scaleX={scale} scaleY={scale}
      listening={interactive}
      onClick={handleStageTap} onTap={handleStageTap}
    >
      <Layer name="field">
        <FieldLines />
      </Layer>

      <Layer>
        {/* Zonas */}
        {zones.map(z => (
          <Ellipse
            key={z.id} x={z.x} y={z.y} radiusX={z.rx} radiusY={z.ry}
            fill={z.color || '#ef4444'} opacity={selectedId === z.id ? 0.35 : 0.18}
            stroke={z.color || '#ef4444'} strokeWidth={selectedId === z.id ? 2 : 1} dash={[4, 3]}
            draggable={canDrag}
            onClick={() => onZoneTap?.(z)} onTap={() => onZoneTap?.(z)}
            onDragEnd={(e) => onZoneDragEnd?.(z.id, e.target.x(), e.target.y())}
          />
        ))}

        {/* Marcas al hombre: línea punteada del defensor a su receptor */}
        {routes.filter(r => r.type === 'man').map(r => {
          const a = byId[r.playerId], b = byId[r.target]
          if (!a || !b) return null
          const pa = posOf(a), pb = posOf(b)
          return <Line key={r.id} points={[pa.x, pa.y, pb.x, pb.y]} stroke="#fca5a5" strokeWidth={1} dash={[2, 3]} opacity={0.7} listening={false} />
        })}

        {/* Animando: las rutas quedan quietas y tenues, como "huella" del recorrido */}
        {animating && players.map(p => (
          <Group key={`trail-${p.id}`} x={p.x} y={p.y} listening={false}>
            {routes.filter(r => r.playerId === p.id && r.type !== 'man').map(r => (
              <RouteShape key={r.id} route={r} color={(TEAM_COLORS[p.team] || TEAM_COLORS.O).route} opacity={0.3} />
            ))}
          </Group>
        ))}

        {/* Jugadores con sus rutas (las rutas se mueven junto con el jugador) */}
        {players.map(p => {
          const colors = TEAM_COLORS[p.team] || TEAM_COLORS.O
          const isSel = selectedId === p.id
          const myRoutes = animating ? [] : routes.filter(r => r.playerId === p.id && r.type !== 'man')
          const pos = posOf(p)
          const isDraftOwner = draft && draft.playerId === p.id
          return (
            <Group
              key={p.id} x={pos.x} y={pos.y}
              draggable={canDrag}
              onClick={(e) => { e.cancelBubble = true; onPlayerTap?.(p) }}
              onTap={(e) => { e.cancelBubble = true; onPlayerTap?.(p) }}
              onDragEnd={(e) => onPlayerDragEnd?.(p.id, e.target.x(), e.target.y())}
            >
              {myRoutes.map(r => <RouteShape key={r.id} route={r} color={colors.route} />)}
              {isDraftOwner && draft.points.length >= 4 && (
                <RouteShape route={{ ...draft, points: draft.points }} color="#ffffff" opacity={0.9} />
              )}
              {highlightId === p.id && (
                <Circle radius={PLAYER_R + 5} stroke="#facc15" strokeWidth={2.5} dash={[4, 2]} listening={false} />
              )}
              <Circle
                radius={PLAYER_R} fill={colors.fill}
                stroke={isSel ? '#ffffff' : colors.stroke} strokeWidth={isSel ? 2.5 : 1.2}
                shadowColor="#000" shadowBlur={isSel ? 6 : 0} shadowOpacity={0.6}
              />
              <Text
                text={p.label} width={PLAYER_R * 2 + 6} offsetX={PLAYER_R + 3} offsetY={4}
                align="center" fontSize={p.label.length > 2 ? 6 : 8} fontStyle="bold" fill="#ffffff" listening={false}
              />
            </Group>
          )
        })}
      </Layer>
    </Stage>
  )
})

export default PlayCanvas
