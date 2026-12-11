import { useMemo, useRef, useState } from 'react'
import PlayCanvas from './PlayCanvas'
import { useAnimation } from './useAnimation'
import AnimControls from './AnimControls'
import { useStageScale, clampX, clampY, uid, emptyDiagram, CENTER_X, LOS_Y, YD, W, laneY, ZONE_SHAPES, snapRoutePoint } from './field'
import {
  OFFENSE_FORMATIONS, DEFENSE_SETS, ROUTES, PLAYER_R,
  buildFormation, buildDefense, buildRoutePoints, mirrorDiagram,
} from './presets'
import { toast, confirmDialog } from '../../lib/ui'
import { BALL_KINDS, ballChain, checkBallRules, hasAltRoutes, withAltRoutes, buildAnimation } from './animation'

const MAX_PER_TEAM = 5
const ROUTE_TYPES = [
  { value: 'route',  label: 'Ruta' },
  { value: 'alt',    label: '🟣 Alternativa' },
  { value: 'motion', label: 'Motion' },
  { value: 'block',  label: 'Bloqueo' },
]

const btn = 'px-2.5 py-1.5 text-xs rounded bg-slate-700 hover:bg-slate-600 text-slate-200 disabled:opacity-40'
const btnActive = 'px-2.5 py-1.5 text-xs rounded bg-emerald-600 text-white'

// Pizarra de jugadas 5v5
// side: 'offense' | 'defense' (solo cambia qué herramientas aparecen primero)
export default function PlayDesigner({ initialDiagram, onChange, side = 'offense', fileName = 'jugada' }) {
  const [diagram, setDiagram] = useState(() => {
    const d = initialDiagram?.v === 2 ? initialDiagram : emptyDiagram()
    return { ...emptyDiagram(), ...d }
  })
  const [selectedId, setSelectedId] = useState(null)
  const [mode, setMode] = useState('move')            // 'move' | 'route' | 'man' | 'snap' | 'ball'
  const [ballKind, setBallKind] = useState('pass')
  const [draft, setDraft] = useState(null)            // { playerId, points, type, curved }
  const [straight, setStraight] = useState(true)      // 📐 ajustar a líneas rectas y yardas enteras
  const [routeType, setRouteType] = useState('route')
  const [curved, setCurved] = useState(false)
  const stageRef = useRef(null)
  const { containerRef, scale } = useStageScale()
  const [animMode, setAnimMode] = useState(false)   // viendo la jugada en movimiento
  const [animAlt, setAnimAlt] = useState(false)    // animando las rutas alternativas
  const [presetAlt, setPresetAlt] = useState(false) // las rutas rápidas van como alternativa
  const showAlt = animAlt && hasAltRoutes(diagram)
  const animDiagram = useMemo(() => showAlt ? withAltRoutes(diagram) : diagram, [diagram, showAlt])
  const anim = useAnimation(animDiagram)
  const ruleAnim = useMemo(() => buildAnimation(diagram), [diagram])

  const commit = (next) => { setDiagram(next); onChange?.(next) }

  const selectedPlayer = diagram.players.find(p => p.id === selectedId)
  const selectedZone = diagram.zones.find(z => z.id === selectedId)
  const countO = diagram.players.filter(p => p.team === 'O').length
  const countD = diagram.players.filter(p => p.team === 'D').length
  const { first: snapTaker, chain: ballEvents, holder: ballHolder } = ballChain(diagram)
  const ballWarnings = useMemo(() => {
    try { return checkBallRules(diagram, ruleAnim) } catch { return [] }
  }, [diagram, ruleAnim])
  const labelOf = (id) => diagram.players.find(p => p.id === id)?.label || '?'

  // ------------------- Presets -------------------
  function applyFormation(key) {
    if (!key) return
    const offense = buildFormation(key)
    const keepIds = new Set(diagram.players.filter(p => p.team === 'D').map(p => p.id))
    commit({
      ...diagram,
      players: [...diagram.players.filter(p => p.team === 'D'), ...offense],
      // Las rutas de la ofensiva vieja y las marcas al hombre sobre ella se descartan
      routes: diagram.routes.filter(r => keepIds.has(r.playerId) && r.type !== 'man'),
      ball: undefined,
    })
    setSelectedId(null)
  }

  function applyDefense(key) {
    if (!key) return
    const offense = diagram.players.filter(p => p.team === 'O')
    const def = buildDefense(key, offense)
    const offenseIds = new Set(offense.map(p => p.id))
    commit({
      ...diagram,
      players: [...offense, ...def.players],
      routes: [...diagram.routes.filter(r => offenseIds.has(r.playerId)), ...def.routes],
      zones: def.zones,
    })
    setSelectedId(null)
  }

  function addPlayer(team) {
    const n = team === 'O' ? countO : countD
    if (n >= MAX_PER_TEAM) return toast(`En 5v5 hay ${MAX_PER_TEAM} jugadores por equipo.`)
    const p = team === 'O'
      ? { id: uid('o'), team, label: `${n + 1}`, x: CENTER_X + (n - 2) * 3 * YD, y: LOS_Y + 3 * YD }
      : { id: uid('d'), team, label: `${n + 1}`, x: CENTER_X + (n - 2) * 3 * YD, y: LOS_Y - 6 * YD }
    commit({ ...diagram, players: [...diagram.players, p] })
    setSelectedId(p.id)
  }

  // ------------------- Interacción con la cancha -------------------
  function handleFieldTap(pos) {
    if (mode === 'route' && draft) {
      const owner = diagram.players.find(p => p.id === draft.playerId)
      let pt = [clampX(pos.x), clampY(pos.y)]
      if (straight && !curved) {
        const n = draft.points.length
        const prev = [owner.x + draft.points[n - 2], owner.y + draft.points[n - 1]]
        pt = snapRoutePoint(prev, pt)
      }
      setDraft({ ...draft, points: [...draft.points, pt[0] - owner.x, pt[1] - owner.y] })
      return
    }
    if (mode === 'man' || mode === 'snap' || mode === 'ball') { setMode('move'); return }
    setSelectedId(null)
  }

  function handlePlayerTap(p) {
    if (mode === 'snap') {
      if (p.team === 'O') commit({ ...diagram, ball: { snapTo: p.id, events: [] } })
      else toast('El snap lo recibe un jugador ofensivo (🔵).')
      setMode('move')
      return
    }
    if (mode === 'ball') {
      if (p.team !== 'O') toast('La pelota tiene que ir a un compañero (🔵).')
      else if (p.id === ballHolder) toast('Elegí a otro jugador.')
      else {
        const events = [...ballEvents, { id: uid('b'), kind: ballKind, from: ballHolder, to: p.id }]
        commit({ ...diagram, ball: { snapTo: diagram.ball?.snapTo || null, events } })
      }
      setMode('move')
      return
    }
    if (mode === 'man' && selectedPlayer) {
      if (p.team === 'O') {
        const routes = diagram.routes.filter(r => !(r.playerId === selectedPlayer.id && r.type === 'man'))
        commit({ ...diagram, routes: [...routes, { id: uid('m'), playerId: selectedPlayer.id, type: 'man', target: p.id }] })
      }
      setMode('move')
      return
    }
    if (mode === 'route') return
    setSelectedId(p.id)
  }

  function handlePlayerDragEnd(id, x, y) {
    commit({ ...diagram, players: diagram.players.map(p => p.id === id ? { ...p, x: clampX(x), y: clampY(y) } : p) })
  }

  function handleZoneDragEnd(id, x, y) {
    commit({ ...diagram, zones: diagram.zones.map(z => z.id === id ? { ...z, x: clampX(x), y: z.shape === 'lane' ? z.y : clampY(y) } : z) })
  }

  // ------------------- Rutas -------------------
  function startRoute() {
    setDraft({ playerId: selectedPlayer.id, points: [0, 0], type: routeType, curved })
    setMode('route')
  }

  function finishRoute() {
    if (draft && draft.points.length >= 4) {
      const route = { id: uid('r'), playerId: draft.playerId, type: routeType, curved, points: draft.points }
      // Una sola ruta de cada tipo por jugador: la nueva reemplaza a la anterior
      const routes = diagram.routes.filter(r => !(r.playerId === draft.playerId && r.type === routeType))
      commit({ ...diagram, routes: [...routes, route] })
    }
    setDraft(null)
    setMode('move')
  }

  function cancelRoute() { setDraft(null); setMode('move') }

  function undoPoint() {
    if (draft && draft.points.length > 2) setDraft({ ...draft, points: draft.points.slice(0, -2) })
  }

  function applyRoutePreset(key) {
    const built = buildRoutePoints(key, selectedPlayer)
    if (!built) return
    const type = presetAlt ? 'alt' : 'route'
    const routes = diagram.routes.filter(r => !(r.playerId === selectedPlayer.id && r.type === type))
    commit({ ...diagram, routes: [...routes, { id: uid('r'), playerId: selectedPlayer.id, type, ...built }] })
  }

  function rushToQB() {
    const qb = diagram.players.find(p => p.team === 'O' && p.label === 'QB')
    const target = qb ? { x: qb.x, y: qb.y } : { x: CENTER_X, y: LOS_Y + 5 * YD }
    const pts = [0, 0, target.x - selectedPlayer.x, target.y - selectedPlayer.y - PLAYER_R]
    const routes = diagram.routes.filter(r => !(r.playerId === selectedPlayer.id && r.type === 'rush'))
    commit({ ...diagram, routes: [...routes, { id: uid('r'), playerId: selectedPlayer.id, type: 'rush', points: pts }] })
  }

  function zoneGeometry(shape, base) {
    if (shape === 'lane') return { rx: Math.min(base.rx, 5 * YD), ...laneY() }
    if (base.shape === 'lane') return { rx: base.rx, ry: 3 * YD, y: clampY(LOS_Y - 8 * YD) }
    return { rx: base.rx, ry: base.ry, y: base.y }
  }

  function addZone(shape = 'ellipse') {
    const base = { x: selectedPlayer.x, y: clampY(selectedPlayer.y - 3 * YD), rx: 4.5 * YD, ry: 3 * YD }
    const geo = shape === 'lane' ? { rx: 4 * YD, ...laneY() } : shape === 'rect' ? { rx: 4.5 * YD, ry: 2.5 * YD } : {}
    const z = { id: uid('z'), playerId: selectedPlayer.id, shape, color: '#ef4444', ...base, ...geo }
    commit({ ...diagram, zones: [...diagram.zones, z] })
    setSelectedId(z.id)
  }

  // Cambia el tamaño: 'w' = ancho, 'h' = alto, 'both'
  function resizeZone(factor, axis = 'both') {
    commit({ ...diagram, zones: diagram.zones.map(z => {
      if (z.id !== selectedId) return z
      const rx = axis === 'h' ? z.rx : Math.max(15, Math.min(W / 2, z.rx * factor))
      const ry = axis === 'w' || z.shape === 'lane' ? z.ry : Math.max(10, Math.min(130, z.ry * factor))
      return { ...z, rx, ry }
    }) })
  }

  function setZoneShape(shape) {
    commit({ ...diagram, zones: diagram.zones.map(z => z.id === selectedId ? { ...z, shape, ...zoneGeometry(shape, z) } : z) })
  }

  function clearPlayerRoutes() {
    commit({ ...diagram, routes: diagram.routes.filter(r => r.playerId !== selectedId && r.target !== selectedId) })
  }

  function deleteSelected() {
    if (selectedPlayer) {
      commit({
        ...diagram,
        players: diagram.players.filter(p => p.id !== selectedId),
        routes: diagram.routes.filter(r => r.playerId !== selectedId && r.target !== selectedId),
        zones: diagram.zones.filter(z => z.playerId !== selectedId),
        ball: diagram.ball && {
          snapTo: diagram.ball.snapTo === selectedId ? null : diagram.ball.snapTo,
          events: (diagram.ball.events || []).filter(e => e.from !== selectedId && e.to !== selectedId),
        },
      })
    } else if (selectedZone) {
      commit({ ...diagram, zones: diagram.zones.filter(z => z.id !== selectedId) })
    }
    setSelectedId(null)
  }

  function renameSelected(label) {
    commit({ ...diagram, players: diagram.players.map(p => p.id === selectedId ? { ...p, label: label.slice(0, 3).toUpperCase() } : p) })
  }

  // ------------------- Pelota -------------------
  function undoBall() {
    if (ballEvents.length) commit({ ...diagram, ball: { snapTo: diagram.ball?.snapTo || null, events: ballEvents.slice(0, -1) } })
    else if (diagram.ball?.snapTo) commit({ ...diagram, ball: undefined })
  }

  const ballSummary = snapTaker ? (
    <div className="flex flex-wrap items-center gap-1 text-[11px]">
      <span className="text-slate-400">🏈</span>
      <span className="px-1.5 py-0.5 rounded bg-amber-900/40 text-amber-200">Snap → {snapTaker.label}</span>
      {ballEvents.map(e => {
        const k = BALL_KINDS.find(x => x.value === e.kind)
        return <span key={e.id} className="px-1.5 py-0.5 rounded bg-slate-900 text-slate-200">{k?.icon} {k?.label} → {labelOf(e.to)}</span>
      })}
      <span className="ml-auto flex gap-1">
        <button type="button" onClick={() => { setSelectedId(null); setMode('snap') }} className={btn}>Cambiar snap</button>
        {(ballEvents.length > 0 || diagram.ball?.snapTo) && <button type="button" onClick={undoBall} className={btn}>↶ Pelota</button>}
      </span>
    </div>
  ) : null

  // ------------------- Generales -------------------
  function mirror() { commit(mirrorDiagram(diagram)) }

  async function clearAll() {
    if (!await confirmDialog('¿Borrar toda la pizarra?')) return
    commit(emptyDiagram()); setSelectedId(null)
  }

  function exportImage() {
    const stage = stageRef.current
    if (!stage) return
    setSelectedId(null)
    // Esperamos un frame para que se dibuje sin la selección
    requestAnimationFrame(() => {
      const url = stage.toDataURL({ pixelRatio: 3 / scale })
      const a = document.createElement('a')
      a.href = url
      a.download = `${fileName.replace(/[^\w\- ]+/g, '').trim() || 'jugada'}.png`
      a.click()
    })
  }

  const offenseSelect = (
    <select key="o" value="" onChange={e => applyFormation(e.target.value)} className="px-2 py-1.5 text-xs rounded bg-slate-700 text-slate-200 border border-slate-600">
      <option value="">⚔️ Formación ofensiva…</option>
      {OFFENSE_FORMATIONS.map(f => <option key={f.key} value={f.key}>{f.name}</option>)}
    </select>
  )
  const defenseSelect = (
    <select key="d" value="" onChange={e => applyDefense(e.target.value)} className="px-2 py-1.5 text-xs rounded bg-slate-700 text-slate-200 border border-slate-600">
      <option value="">🛡️ Defensa…</option>
      {DEFENSE_SETS.map(d => <option key={d.key} value={d.key}>{d.name}</option>)}
    </select>
  )

  return (
    <div className="space-y-2">
      {/* Barra general */}
      <div className="flex flex-wrap gap-1 bg-slate-800 p-2 rounded-lg border border-slate-700">
        {side === 'defense' ? [defenseSelect, offenseSelect] : [offenseSelect, defenseSelect]}
        <button type="button" onClick={() => addPlayer('O')} className={btn} disabled={countO >= MAX_PER_TEAM}>+ 🔵</button>
        <button type="button" onClick={() => addPlayer('D')} className={btn} disabled={countD >= MAX_PER_TEAM}>+ 🔴</button>
        <button type="button" onClick={mirror} className={btn} title="Espejar izquierda/derecha">↔️ Espejar</button>
        <button type="button" onClick={exportImage} className={btn} title="Descargar como imagen">📷</button>
        <button
          type="button"
          onClick={() => { if (animMode) { anim.reset(); setAnimMode(false) } else { setSelectedId(null); setDraft(null); setMode('move'); setAnimMode(true); anim.play() } }}
          disabled={!diagram.players.length}
          className={animMode ? btnActive : btn} title="Ver la jugada en movimiento"
        >{animMode ? '✕ Animación' : '▶ Animar'}</button>
        <button type="button" onClick={clearAll} className="px-2.5 py-1.5 text-xs rounded bg-slate-900 text-rose-400 ml-auto">Limpiar</button>
      </div>

      {/* Cancha */}
      <div ref={containerRef} className="w-full flex justify-center rounded-lg overflow-hidden border border-slate-700" style={{ touchAction: 'none' }}>
        <PlayCanvas
          ref={stageRef}
          diagram={diagram} scale={scale} interactive={!animMode}
          positions={animMode ? anim.positions : null}
          selectedId={animMode ? null : selectedId} mode={mode} draft={draft ? { ...draft, type: routeType, curved } : null}
          onFieldTap={handleFieldTap}
          onPlayerTap={handlePlayerTap}
          onPlayerDragEnd={handlePlayerDragEnd}
          onZoneTap={(z) => mode === 'move' && setSelectedId(z.id)}
          onZoneDragEnd={handleZoneDragEnd}
        />
      </div>

      {animMode && (
        <div className="rounded-lg overflow-hidden border border-slate-700">
          <AnimControls anim={anim} />
          {hasAltRoutes(diagram) && (
            <div className="flex gap-1 px-2 py-1.5 bg-slate-900 border-t border-slate-800">
              <button type="button" onClick={() => setAnimAlt(false)} className={!animAlt ? btnActive : btn}>Ruta principal</button>
              <button type="button" onClick={() => setAnimAlt(true)} className={animAlt ? 'px-2.5 py-1.5 text-xs rounded bg-purple-700 text-white' : btn}>🟣 Alternativa</button>
            </div>
          )}
          <p className="text-[11px] text-slate-500 px-2 py-1.5 bg-slate-900">Mirando la jugada: para seguir editando tocá "✕ Animación".</p>
        </div>
      )}

      {/* Panel contextual */}
      {!animMode && (
      <div className="bg-slate-800 border border-slate-700 rounded-lg p-2 space-y-2 min-h-[44px]">
        {mode === 'route' && (
          <>
            <p className="text-xs text-slate-300">
              Tocá la cancha para marcar cada quiebre de la ruta.
              {straight && !curved && <span className="text-slate-500"> Con 📐 los tramos salen rectos (o a 45°) y en yardas enteras.</span>}
            </p>
            <div className="flex flex-wrap gap-1">
              {ROUTE_TYPES.map(t => (
                <button key={t.value} type="button" onClick={() => setRouteType(t.value)} className={routeType === t.value ? btnActive : btn}>{t.label}</button>
              ))}
              <button type="button" onClick={() => setStraight(v => !v)} className={straight && !curved ? btnActive : btn} disabled={curved}>📐 Recta</button>
              <button type="button" onClick={() => setCurved(c => !c)} className={curved ? btnActive : btn}>〰️ Curva</button>
              <button type="button" onClick={undoPoint} className={btn} disabled={!draft || draft.points.length <= 2}>↶ Punto</button>
              <button type="button" onClick={cancelRoute} className={btn}>Cancelar</button>
              <button type="button" onClick={finishRoute} className="px-3 py-1.5 text-xs rounded bg-emerald-600 text-white font-semibold ml-auto">✓ Listo</button>
            </div>
          </>
        )}

        {mode === 'man' && (
          <p className="text-xs text-slate-300">Tocá al jugador ofensivo que va a marcar (o la cancha para cancelar).</p>
        )}

        {mode === 'snap' && (
          <p className="text-xs text-amber-200">🏈 Tocá al jugador que recibe el snap (o la cancha para cancelar).</p>
        )}

        {mode === 'ball' && (
          <>
            <p className="text-xs text-amber-200">🏈 {labelOf(ballHolder)} le da la pelota a… tocá al compañero (o la cancha para cancelar).</p>
            <div className="flex flex-wrap gap-1">
              {BALL_KINDS.map(k => (
                <button key={k.value} type="button" onClick={() => setBallKind(k.value)} className={ballKind === k.value ? btnActive : btn}>{k.icon} {k.label}</button>
              ))}
            </div>
          </>
        )}

        {mode === 'move' && selectedPlayer && (
          <>
            <div className="flex items-center gap-2">
              <input
                value={selectedPlayer.label} onChange={e => renameSelected(e.target.value)}
                className="w-14 px-2 py-1 text-xs rounded bg-slate-900 border border-slate-600 text-center font-bold uppercase"
                title="Etiqueta del jugador"
              />
              <span className="text-xs text-slate-400">{selectedPlayer.team === 'O' ? 'Ofensivo' : 'Defensor'} · arrastralo para moverlo</span>
              <button type="button" onClick={deleteSelected} className="ml-auto text-xs text-rose-400 px-2 py-1">🗑️</button>
            </div>
            <div className="flex flex-wrap gap-1">
              <button type="button" onClick={startRoute} className="px-2.5 py-1.5 text-xs rounded bg-emerald-700 hover:bg-emerald-600 text-white">✏️ Dibujar ruta</button>
              {selectedPlayer.team === 'D' && (
                <>
                  <button type="button" onClick={rushToQB} className={btn}>🎯 Rush al QB</button>
                  <button type="button" onClick={() => setMode('man')} className={btn}>👤 Al hombre</button>
                  <button type="button" onClick={() => addZone('ellipse')} className={btn}>⭕ Zona</button>
                  <button type="button" onClick={() => addZone('rect')} className={btn}>▭ Rectángulo</button>
                  <button type="button" onClick={() => addZone('lane')} className={btn}>▮ Carril</button>
                </>
              )}
              <button type="button" onClick={clearPlayerRoutes} className={btn}>Borrar sus rutas</button>
            </div>
            {selectedPlayer.team === 'O' && (
              <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-700">
                {snapTaker?.id !== selectedPlayer.id && (
                  <button type="button" onClick={() => commit({ ...diagram, ball: { snapTo: selectedPlayer.id, events: [] } })} className="px-2.5 py-1.5 text-xs rounded bg-amber-800 hover:bg-amber-700 text-amber-50">🏈 Recibe el snap</button>
                )}
                {ballHolder === selectedPlayer.id && (
                  <button type="button" onClick={() => setMode('ball')} className="px-2.5 py-1.5 text-xs rounded bg-amber-800 hover:bg-amber-700 text-amber-50">🏈 Pasar a…</button>
                )}
                {ballHolder === selectedPlayer.id && <span className="text-[10px] text-slate-500 self-center">Tiene la pelota al final de la jugada</span>}
              </div>
            )}
            {selectedPlayer.team === 'O' && (
              <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-700">
                <div className="flex items-center gap-2 w-full">
                  <span className="text-[10px] text-slate-500">Rutas rápidas (se espejan solas según el lado):</span>
                  <button type="button" onClick={() => setPresetAlt(a => !a)} className={`ml-auto px-2 py-0.5 text-[10px] rounded border ${presetAlt ? 'bg-purple-700 border-purple-400 text-white' : 'bg-slate-900 border-slate-700 text-purple-300'}`}>
                    🟣 {presetAlt ? 'Cargando alternativa' : 'Como alternativa'}
                  </button>
                </div>
                {ROUTES.map(r => (
                  <button key={r.key} type="button" onClick={() => applyRoutePreset(r.key)} className="px-2 py-1 text-[11px] rounded bg-slate-900 hover:bg-slate-700 text-amber-300 border border-slate-700">{r.name}</button>
                ))}
              </div>
            )}
          </>
        )}

        {mode === 'move' && selectedZone && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1">
              <span className="text-xs text-slate-400">
                {selectedZone.shape === 'lane' ? 'Carril · arrastralo de costado' : 'Zona · arrastrala para moverla'}
              </span>
              <button type="button" onClick={deleteSelected} className="ml-auto text-xs text-rose-400 px-2 py-1">🗑️</button>
            </div>
            <div className="flex flex-wrap gap-1">
              {ZONE_SHAPES.map(s => (
                <button key={s.value} type="button" onClick={() => setZoneShape(s.value)} className={(selectedZone.shape || 'ellipse') === s.value ? btnActive : btn}>{s.icon} {s.label}</button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] text-slate-500">Ancho</span>
              <button type="button" onClick={() => resizeZone(0.85, 'w')} className={btn}>－</button>
              <button type="button" onClick={() => resizeZone(1.15, 'w')} className={btn}>＋</button>
              {selectedZone.shape !== 'lane' && (
                <>
                  <span className="text-[11px] text-slate-500 ml-2">Alto</span>
                  <button type="button" onClick={() => resizeZone(0.85, 'h')} className={btn}>－</button>
                  <button type="button" onClick={() => resizeZone(1.15, 'h')} className={btn}>＋</button>
                </>
              )}
            </div>
          </div>
        )}

        {mode === 'move' && !selectedPlayer && !selectedZone && (
          <>
            <p className="text-xs text-slate-500">
              {diagram.players.length === 0
                ? 'Empezá eligiendo una formación o una defensa arriba.'
                : 'Tocá un jugador para darle una ruta o la pelota, o arrastralo para moverlo.'}
            </p>
            {ballSummary}
          </>
        )}

        {ballWarnings.length > 0 && mode === 'move' && (
          <div className="rounded bg-amber-950/60 border border-amber-800 p-2 space-y-1">
            <p className="text-[11px] font-semibold text-amber-300">📜 Ojo con el reglamento IFAF</p>
            {ballWarnings.map((w, i) => <p key={i} className="text-[11px] text-amber-100">• {w}</p>)}
          </div>
        )}
      </div>
      )}
    </div>
  )
}
