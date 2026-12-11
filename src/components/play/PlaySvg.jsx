import { W, H, YD, LOS_Y, CENTER_X } from './field'
import { PLAYER_R } from './presets'
import { buildAnimation } from './animation'

// Versión SVG de una jugada, pensada para IMPRIMIR (muñequera / PDF):
// fondo blanco, alto contraste y legible en blanco y negro.
// Se recorta sola al área donde hay jugadores y rutas, para aprovechar el espacio.

const INK = '#111827'
const DEF = '#b91c1c'

// Curva suave que pasa por todos los puntos (Catmull-Rom → Bézier)
function smoothPath(abs) {
  if (abs.length < 2) return ''
  let d = `M${abs[0][0]},${abs[0][1]}`
  for (let i = 0; i < abs.length - 1; i++) {
    const p0 = abs[i - 1] || abs[i], p1 = abs[i], p2 = abs[i + 1], p3 = abs[i + 2] || p2
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`
  }
  return d
}
const straightPath = (abs) => abs.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ')

function toAbs(player, points) {
  const out = []
  for (let i = 0; i < points.length; i += 2) out.push([player.x + points[i], player.y + points[i + 1]])
  return out
}

// Caja que contiene todo lo dibujado, con margen
function contentBox(d) {
  const xs = [], ys = []
  const byId = Object.fromEntries((d.players || []).map(p => [p.id, p]))
  for (const p of d.players || []) { xs.push(p.x - PLAYER_R, p.x + PLAYER_R); ys.push(p.y - PLAYER_R, p.y + PLAYER_R) }
  for (const r of d.routes || []) {
    const p = byId[r.playerId]
    if (p && r.points) toAbs(p, r.points).forEach(([x, y]) => { xs.push(x); ys.push(y) })
  }
  for (const z of d.zones || []) { xs.push(z.x - z.rx, z.x + z.rx); ys.push(z.y - z.ry, z.y + z.ry) }
  ys.push(LOS_Y)
  if (!xs.length) return { x: 0, y: 0, w: W, h: H }
  const pad = 12
  const x0 = Math.max(0, Math.min(...xs) - pad), x1 = Math.min(W, Math.max(...xs) + pad)
  const y0 = Math.max(0, Math.min(...ys) - pad), y1 = Math.min(H, Math.max(...ys) + pad)
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

export default function PlaySvg({ diagram, crop = true, className = '', style }) {
  const d = diagram || {}
  const players = d.players || [], routes = d.routes || [], zones = d.zones || []
  const byId = Object.fromEntries(players.map(p => [p.id, p]))
  const box = crop ? contentBox(d) : { x: 0, y: 0, w: W, h: H }
  let flights = []
  try { flights = buildAnimation(d).ball?.flights || [] } catch { flights = [] }

  const yardLines = []
  for (let yd = -5; yd <= 20; yd += 5) {
    if (yd === 0) continue
    const y = LOS_Y - yd * YD
    yardLines.push(<line key={yd} x1={0} x2={W} y1={y} y2={y} stroke="#d1d5db" strokeWidth={0.8} />)
  }

  return (
    <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} preserveAspectRatio="xMidYMid meet" className={className} style={style} xmlns="http://www.w3.org/2000/svg">
      <defs>
        <marker id="ft-arrow-o" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill={INK} />
        </marker>
        <marker id="ft-arrow-alt" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#7c3aed" />
        </marker>
        <marker id="ft-arrow-d" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill={DEF} />
        </marker>
      </defs>

      <rect x={0} y={0} width={W} height={H} fill="#ffffff" />
      {yardLines}
      <line x1={0} x2={W} y1={LOS_Y} y2={LOS_Y} stroke="#6b7280" strokeWidth={1.4} />

      {zones.map(z => {
        if (z.shape === 'rect') return <rect key={z.id} x={z.x - z.rx} y={z.y - z.ry} width={z.rx * 2} height={z.ry * 2} rx={4} fill={DEF} fillOpacity={0.1} stroke={DEF} strokeWidth={1} strokeDasharray="4 3" />
        if (z.shape === 'lane') return (
          <g key={z.id}>
            <rect x={z.x - z.rx} y={z.y - z.ry} width={z.rx * 2} height={z.ry * 2} fill={DEF} fillOpacity={0.07} />
            <line x1={z.x - z.rx} x2={z.x - z.rx} y1={z.y - z.ry} y2={z.y + z.ry} stroke={DEF} strokeWidth={1.2} strokeDasharray="6 4" />
            <line x1={z.x + z.rx} x2={z.x + z.rx} y1={z.y - z.ry} y2={z.y + z.ry} stroke={DEF} strokeWidth={1.2} strokeDasharray="6 4" />
          </g>
        )
        return <ellipse key={z.id} cx={z.x} cy={z.y} rx={z.rx} ry={z.ry} fill={DEF} fillOpacity={0.1} stroke={DEF} strokeWidth={1} strokeDasharray="4 3" />
      })}

      {routes.filter(r => r.type === 'man').map(r => {
        const a = byId[r.playerId], b = byId[r.target]
        if (!a || !b) return null
        return <line key={r.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={DEF} strokeWidth={1} strokeDasharray="2 3" />
      })}

      {routes.filter(r => r.type !== 'man').map(r => {
        const p = byId[r.playerId]
        if (!p || !r.points || r.points.length < 4) return null
        const abs = toAbs(p, r.points)
        const color = p.team === 'D' ? DEF : INK
        const path = r.curved ? smoothPath(abs) : straightPath(abs)
        if (r.type === 'block') {
          const [a, b] = abs.slice(-2)
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
          const px = -(b[1] - a[1]) / len * 6, py = (b[0] - a[0]) / len * 6
          return (
            <g key={r.id}>
              <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
              <line x1={b[0] - px} y1={b[1] - py} x2={b[0] + px} y2={b[1] + py} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
            </g>
          )
        }
        if (r.type === 'alt') {
          return (
            <path
              key={r.id} d={path} fill="none" stroke="#7c3aed" strokeWidth={1.6}
              strokeDasharray="6 3" strokeLinejoin="round" strokeLinecap="round" markerEnd="url(#ft-arrow-alt)"
            />
          )
        }
        return (
          <path
            key={r.id} d={path} fill="none" stroke={color}
            strokeWidth={r.type === 'motion' ? 1.4 : 2} strokeLinejoin="round" strokeLinecap="round"
            strokeDasharray={r.type === 'motion' ? '4 3' : undefined}
            markerEnd={`url(#ft-arrow-${p.team === 'D' ? 'd' : 'o'})`}
          />
        )
      })}

      {flights.map((fl, i) => {
        if (fl.kind === 'snap') {
          if (!d.ball?.snapTo) return null
          return <line key={`b${i}`} x1={CENTER_X} y1={LOS_Y} x2={fl.to[0]} y2={fl.to[1]} stroke={INK} strokeWidth={1.2} strokeDasharray="1.5 3" strokeLinecap="round" />
        }
        if (fl.kind === 'handoff') {
          const mx = (fl.from[0] + fl.to[0]) / 2 + 11, my = (fl.from[1] + fl.to[1]) / 2 - 11
          return (
            <g key={`b${i}`}>
              <line x1={fl.from[0]} y1={fl.from[1]} x2={fl.to[0]} y2={fl.to[1]} stroke={INK} strokeWidth={3} strokeLinecap="round" />
              <circle cx={mx} cy={my} r={5} fill="#ffffff" stroke={INK} strokeWidth={1} />
              <text x={mx} y={my + 0.5} textAnchor="middle" dominantBaseline="central" fontSize={6} fontWeight="bold" fontFamily="Arial, sans-serif" fill={INK}>H</text>
            </g>
          )
        }
        return (
          <line
            key={`b${i}`} x1={fl.from[0]} y1={fl.from[1]} x2={fl.to[0]} y2={fl.to[1]}
            stroke={INK} strokeWidth={1.2} strokeDasharray={fl.kind === 'pitch' ? '2 3' : '6 4'} markerEnd="url(#ft-arrow-o)"
          />
        )
      })}

      {players.map(p => {
        const isD = p.team === 'D'
        return (
          <g key={p.id} transform={`translate(${p.x},${p.y})`}>
            <circle r={PLAYER_R} fill={isD ? '#ffffff' : INK} stroke={isD ? DEF : INK} strokeWidth={1.6} />
            <text
              textAnchor="middle" dominantBaseline="central" y={0.5}
              fontSize={p.label.length > 2 ? 6 : 8} fontWeight="bold" fontFamily="Arial, sans-serif"
              fill={isD ? DEF : '#ffffff'}
            >{p.label}</text>
          </g>
        )
      })}
    </svg>
  )
}
