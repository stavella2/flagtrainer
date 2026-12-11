import { forwardRef, useMemo } from 'react'
import { Stage, Layer, Rect, Line, Text, Circle, Ellipse, Arrow, Group } from 'react-konva'
import { W, H, YD, LOS_Y, CENTER_X, RUSH_YARDS, TEAM_COLORS } from './field'
import { PLAYER_R } from './presets'
import { buildAnimation } from './animation'

// Líneas de la pelota en el dibujo quieto: snap, pases, handoffs y pitches
// Zona de defensa: círculo, rectángulo o carril (franja vertical que solo se mueve de costado)
function ZoneShape({ z, selected, canDrag, onZoneTap, onZoneDragEnd }) {
  const color = z.color || '#ef4444'
  const shape = z.shape || 'ellipse'
  const common = {
    x: z.x, y: z.y, draggable: canDrag,
    onClick: () => onZoneTap?.(z), onTap: () => onZoneTap?.(z),
    onDragEnd: (e) => onZoneDragEnd?.(z.id, e.target.x(), shape === 'lane' ? z.y : e.target.y()),
  }
  const fillOp = selected ? 0.35 : 0.18
  if (shape === 'ellipse') {
    return <Ellipse {...common} radiusX={z.rx} radiusY={z.ry} fill={color} opacity={fillOp} stroke={color} strokeWidth={selected ? 2 : 1} dash={[4, 3]} />
  }
  if (shape === 'rect') {
    return (
      <Rect {...common} offsetX={z.rx} offsetY={z.ry} width={z.rx * 2} height={z.ry * 2} cornerRadius={4}
        fill={color} opacity={fillOp} stroke={color} strokeWidth={selected ? 2 : 1} dash={[4, 3]} />
    )
  }
  // Carril: relleno suave y solo los bordes de los costados
  return (
    <Group
      {...common}
      dragBoundFunc={function (pos) { return { x: pos.x, y: this.absolutePosition().y } }}
    >
      <Rect x={-z.rx} y={-z.ry} width={z.rx * 2} height={z.ry * 2} fill={color} opacity={selected ? 0.3 : 0.13} />
      <Line points={[-z.rx, -z.ry, -z.rx, z.ry]} stroke={color} strokeWidth={selected ? 2.2 : 1.4} dash={[6, 4]} opacity={0.9} />
      <Line points={[z.rx, -z.ry, z.rx, z.ry]} stroke={color} strokeWidth={selected ? 2.2 : 1.4} dash={[6, 4]} opacity={0.9} />
    </Group>
  )
}

// over=true: solo los carteles "H" de los handoffs, que van encima de los jugadores
function BallMarks({ diagram, anim, over = false }) {
  const flights = anim?.ball?.flights || []
  const explicitSnap = !!diagram?.ball?.snapTo
  if (over) {
    return (
      <Group listening={false}>
        {flights.filter(fl => fl.kind === 'handoff').map((fl, i) => {
          const mx = (fl.from[0] + fl.to[0]) / 2 + 11, my = (fl.from[1] + fl.to[1]) / 2 - 11
          return (
            <Group key={i}>
              <Circle x={mx} y={my} radius={5.5} fill="#fb923c" stroke="#111827" strokeWidth={0.8} />
              <Text text="H" x={mx - 5} y={my - 3.5} width={10} align="center" fontSize={7} fontStyle="bold" fill="#111827" />
            </Group>
          )
        })}
      </Group>
    )
  }
  return (
    <Group listening={false}>
      {flights.map((fl, i) => {
        if (fl.kind === 'snap') {
          if (!explicitSnap) return null
          return <Line key={i} points={[CENTER_X, LOS_Y, fl.to[0], fl.to[1]]} stroke="#fde68a" strokeWidth={1.2} dash={[1.5, 3]} lineCap="round" opacity={0.9} />
        }
        const pts = [fl.from[0], fl.from[1], fl.to[0], fl.to[1]]
        if (fl.kind === 'handoff') {
          return <Line key={i} points={pts} stroke="#fb923c" strokeWidth={3} lineCap="round" opacity={0.85} />
        }
        return (
          <Group key={i}>
            <Arrow
              points={pts} stroke={fl.kind === 'pitch' ? '#fb923c' : '#f8fafc'} fill={fl.kind === 'pitch' ? '#fb923c' : '#f8fafc'}
              strokeWidth={1.4} dash={fl.kind === 'pitch' ? [2, 3] : [6, 4]} pointerLength={5} pointerWidth={5} lineCap="round" opacity={0.95}
            />
            <Ellipse x={fl.to[0]} y={fl.to[1]} radiusX={3} radiusY={2} fill="#a16207" stroke="#fde68a" strokeWidth={0.6} />
          </Group>
        )
      })}
    </Group>
  )
}

// Fondo de cancha: líneas cada 5 yardas, línea de scrimmage y línea del rusher
function FieldLines({ hideBall = false }) {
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
      {!hideBall && <Ellipse x={CENTER_X} y={LOS_Y - 2} radiusX={3} radiusY={2} fill="#a16207" />}
    </>
  )
}

// Dibuja una ruta según su tipo. points son relativos al jugador.
export function RouteShape({ route, color, opacity = 1, dashed }) {
  if (route.type === 'alt') {
    // Alternativa: otro color, trazo cortado largo
    const pts0 = route.points
    if (!pts0 || pts0.length < 4) return null
    return (
      <Arrow
        points={pts0} tension={route.curved ? 0.5 : 0} opacity={opacity * 0.95} listening={false}
        stroke={TEAM_COLORS.O.alt} fill={TEAM_COLORS.O.alt} strokeWidth={1.8} dash={[7, 3]}
        pointerLength={5} pointerWidth={5} lineCap="round" lineJoin="round"
      />
    )
  }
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
  const anim = useMemo(() => buildAnimation(diagram), [diagram])
  const ballPos = positions?.__ball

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
        <FieldLines hideBall={!!ballPos} />
      </Layer>

      <Layer>
        {/* Zonas */}
        {zones.map(z => <ZoneShape key={z.id} z={z} selected={selectedId === z.id} canDrag={canDrag} onZoneTap={onZoneTap} onZoneDragEnd={onZoneDragEnd} />)}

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

        {/* Pelota: líneas de snap / pases (solo en el dibujo quieto) */}
        {!animating && <BallMarks diagram={diagram} anim={anim} />}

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
                <RouteShape route={{ ...draft, points: draft.points }} color={draft.type === 'block' ? '#ffffff' : colors.route} opacity={0.95} />
              )}
              {isDraftOwner && draft.points.length >= 4 && (() => {
                // Profundidad del último quiebre, para dibujar "un out a 7"
                const lx = draft.points[draft.points.length - 2], ly = draft.points[draft.points.length - 1]
                const depth = Math.round((LOS_Y - (pos.y + ly)) / YD)
                return (
                  <Group x={lx} y={ly} listening={false}>
                    <Rect x={6} y={-16} width={30} height={13} cornerRadius={3} fill="#0f172a" opacity={0.85} />
                    <Text x={6} y={-14} width={30} align="center" text={`${depth} yd`} fontSize={9} fontStyle="bold" fill="#fde68a" />
                    <Circle radius={3} fill="#fde68a" />
                  </Group>
                )
              })()}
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

        {!animating && <BallMarks diagram={diagram} anim={anim} over />}

        {/* Pelota en movimiento */}
        {ballPos && (
          <Ellipse
            x={ballPos.x} y={ballPos.y} radiusX={ballPos.flying ? 4 : 3.2} radiusY={ballPos.flying ? 2.6 : 2.2}
            fill="#a16207" stroke="#fde68a" strokeWidth={0.8} listening={false}
            shadowColor="#000" shadowBlur={ballPos.flying ? 4 : 0} shadowOpacity={0.6}
          />
        )}
      </Layer>
    </Stage>
  )
})

export default PlayCanvas
