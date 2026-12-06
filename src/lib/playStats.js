// % de éxito de las jugadas (lo que el coach marca en el llamador: "salió" / "no salió")
import { supabase } from './supabase'
import { CONCEPTS } from './playGenerator'

// { play_id: { tries, ok, pct, matchTries, matchOk } }
export async function loadPlayStats(teamId) {
  const { data } = await supabase.rpc('play_stats', { p_team: teamId })
  return Object.fromEntries((data || []).map(r => [r.play_id, {
    tries: Number(r.tries), ok: Number(r.ok), pct: Math.round((Number(r.ok) / Number(r.tries)) * 100),
    matchTries: Number(r.match_tries), matchOk: Number(r.match_ok),
  }]))
}

// Color según qué tan bien sale
export const pctCls = (pct) => pct >= 65 ? 'bg-emerald-900 text-emerald-200' : pct >= 45 ? 'bg-amber-900 text-amber-200' : 'bg-rose-900 text-rose-200'

// Qué tan bien le funciona al equipo cada concepto de Houdini, mirando las jugadas
// guardadas que tienen ese concepto como etiqueta (Houdini se las pone al guardar).
// score: % "suavizado" para que 1 de 1 no valga más que 15 de 20.
export function conceptStats(plays, stats) {
  const out = {}
  for (const [key, c] of Object.entries(CONCEPTS)) {
    const tag = c.name.toLowerCase()
    let tries = 0, ok = 0
    for (const p of plays) {
      if (!(p.tags || []).some(t => t.toLowerCase() === tag)) continue
      const s = stats[p.id]
      if (s) { tries += s.tries; ok += s.ok }
    }
    if (tries) out[key] = { tries, ok, pct: Math.round((ok / tries) * 100), score: (ok + 2) / (tries + 4) }
  }
  return out
}
