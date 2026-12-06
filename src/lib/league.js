// Ligas: tabla de posiciones, textos de partidos y exportar al calendario.

export const MATCH_STATUS = {
  scheduled: { label: 'Programado', cls: 'bg-slate-700 text-slate-200' },
  played:    { label: 'Jugado',     cls: 'bg-emerald-900 text-emerald-300' },
  postponed: { label: 'Postergado', cls: 'bg-amber-900 text-amber-300' },
  cancelled: { label: 'Suspendido', cls: 'bg-rose-900 text-rose-300' },
}

// Tabla de posiciones a partir de los partidos jugados.
// Orden: puntos, diferencia, puntos a favor, nombre.
export function computeStandings(teams, matches, league) {
  const pts = { w: league?.points_win ?? 3, d: league?.points_draw ?? 1, l: league?.points_loss ?? 0 }
  const rows = Object.fromEntries(teams.filter(t => t.status === 'accepted').map(t => [t.id, {
    team: t, pj: 0, g: 0, e: 0, p: 0, pf: 0, pc: 0, pts: 0, last: [],
  }]))
  const played = matches
    .filter(m => m.status === 'played' && m.home_score != null && m.away_score != null)
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
  for (const m of played) {
    const h = rows[m.home_team_id], a = rows[m.away_team_id]
    if (!h || !a) continue
    h.pj++; a.pj++
    h.pf += m.home_score; h.pc += m.away_score
    a.pf += m.away_score; a.pc += m.home_score
    if (m.home_score > m.away_score) { h.g++; a.p++; h.pts += pts.w; a.pts += pts.l; h.last.push('G'); a.last.push('P') }
    else if (m.home_score < m.away_score) { a.g++; h.p++; a.pts += pts.w; h.pts += pts.l; a.last.push('G'); h.last.push('P') }
    else { h.e++; a.e++; h.pts += pts.d; a.pts += pts.d; h.last.push('E'); a.last.push('E') }
  }
  return Object.values(rows)
    .map(r => ({ ...r, dif: r.pf - r.pc, last: r.last.slice(-5) }))
    .sort((x, y) => y.pts - x.pts || y.dif - x.dif || y.pf - x.pf || x.team.name.localeCompare(y.team.name))
}

export function fmtMatchDate(m, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  if (!m.date) return 'Fecha a confirmar'
  const d = new Date(m.date + 'T12:00').toLocaleDateString('es-AR', opts)
  return d.charAt(0).toUpperCase() + d.slice(1) + (m.start_time ? ` · ${m.start_time.slice(0, 5)}` : '')
}

// ---------------------------------------------------------------------
// Calendario: link de Google Calendar y archivo .ics (sirve para iPhone, Android y Outlook)
// ev: { id, title, date: 'YYYY-MM-DD', start_time?: 'HH:MM', minutes?, location?, details? }
// ---------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0')
function stamp(date, time, addMin = 0) {
  const [y, mo, d] = date.split('-').map(Number)
  const [h, mi] = (time || '00:00').split(':').map(Number)
  const t = new Date(y, mo - 1, d, h, mi + addMin)
  return `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}T${pad(t.getHours())}${pad(t.getMinutes())}00`
}

export function googleCalendarUrl(ev) {
  if (!ev.date) return null
  const dates = ev.start_time
    ? `${stamp(ev.date, ev.start_time)}/${stamp(ev.date, ev.start_time, ev.minutes || 90)}`
    : `${ev.date.replace(/-/g, '')}/${stamp(ev.date, '00:00', 24 * 60).slice(0, 8)}`
  const q = new URLSearchParams({ action: 'TEMPLATE', text: ev.title, dates, details: ev.details || '', location: ev.location || '', ctz: 'America/Argentina/Buenos_Aires' })
  return `https://calendar.google.com/calendar/render?${q}`
}

const icsText = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

export function buildIcs(events, calName = 'FlagTrainer') {
  const now = new Date()
  const dtstamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FlagTrainer//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(calName)}`, 'X-WR-TIMEZONE:America/Argentina/Buenos_Aires',
    // Argentina: UTC-3 todo el año
    'BEGIN:VTIMEZONE', 'TZID:America/Argentina/Buenos_Aires', 'BEGIN:STANDARD', 'DTSTART:19700101T000000',
    'TZOFFSETFROM:-0300', 'TZOFFSETTO:-0300', 'TZNAME:-03', 'END:STANDARD', 'END:VTIMEZONE',
  ]
  for (const ev of events.filter(e => e.date)) {
    lines.push('BEGIN:VEVENT', `UID:${ev.id}@flagtrainer`, `DTSTAMP:${dtstamp}`)
    if (ev.start_time) {
      lines.push(`DTSTART;TZID=America/Argentina/Buenos_Aires:${stamp(ev.date, ev.start_time)}`)
      lines.push(`DTEND;TZID=America/Argentina/Buenos_Aires:${stamp(ev.date, ev.start_time, ev.minutes || 90)}`)
    } else {
      lines.push(`DTSTART;VALUE=DATE:${ev.date.replace(/-/g, '')}`)
    }
    lines.push(`SUMMARY:${icsText(ev.title)}`)
    if (ev.location) lines.push(`LOCATION:${icsText(ev.location)}`)
    if (ev.details) lines.push(`DESCRIPTION:${icsText(ev.details)}`)
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}

export function downloadIcs(events, filename = 'flagtrainer.ics', calName) {
  const blob = new Blob([buildIcs(events, calName)], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
