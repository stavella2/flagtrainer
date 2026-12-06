// Estudios médicos y comprobantes: subir archivos privados y mostrarlos.
import { supabase } from './supabase'

export const MEDICAL_KINDS = {
  apto: 'Apto físico',
  electro: 'Electrocardiograma',
  ergometria: 'Ergometría',
  laboratorio: 'Laboratorio',
  otro: 'Otro estudio',
}

export const REVIEW_STATUS = {
  pending:  { icon: '⏳', label: 'En revisión', cls: 'bg-amber-900/70 text-amber-200' },
  approved: { icon: '✅', label: 'Aprobado',    cls: 'bg-emerald-900/70 text-emerald-200' },
  rejected: { icon: '❌', label: 'Rechazado',   cls: 'bg-rose-900/70 text-rose-200' },
}

export const REG_STATUS = {
  pending:  { icon: '⏳', label: 'Inscripto, falta habilitar', short: 'Falta habilitar', cls: 'bg-amber-900/70 text-amber-200' },
  enabled:  { icon: '✅', label: 'Habilitado',                 short: 'Habilitado', cls: 'bg-emerald-900/70 text-emerald-200' },
  rejected: { icon: '❌', label: 'No habilitado',              short: 'Rechazado', cls: 'bg-rose-900/70 text-rose-200' },
}

const today = () => new Date().toISOString().slice(0, 10)
export const fmtDate = (d) => d ? new Date(d + 'T12:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric', year: '2-digit' }) : ''

// Estado resumido del apto de un jugador (a partir del último estudio)
export function medicalState(m) {
  if (!m) return { key: 'none', icon: '—', label: 'Sin estudio', cls: 'bg-slate-800 text-slate-400' }
  if (m.status === 'approved' && m.expires_on && m.expires_on < today())
    return { key: 'expired', icon: '⚠️', label: `Vencido el ${fmtDate(m.expires_on)}`, cls: 'bg-rose-900/70 text-rose-200' }
  if (m.status === 'approved') {
    const soon = m.expires_on && (new Date(m.expires_on) - new Date()) / 86400000 < 30
    return { key: 'ok', icon: soon ? '⏰' : '✅', label: m.expires_on ? `Vigente hasta ${fmtDate(m.expires_on)}` : 'Aprobado', cls: soon ? 'bg-amber-900/70 text-amber-200' : 'bg-emerald-900/70 text-emerald-200' }
  }
  return { key: m.status, ...REVIEW_STATUS[m.status] }
}

export const fmtMoney = (n) => n == null ? '' : `$${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`

// Achica las fotos antes de subirlas (las del celu pesan varios MB). Los PDF van tal cual.
async function shrink(file, maxSide = 1800, quality = 0.82) {
  if (!file.type.startsWith('image/') || file.type === 'image/heic') return file
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', quality))
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file
  } catch { return file }
}

// Sube los archivos a <bucket>/<playerId>/... y devuelve las rutas
export async function uploadDocs(bucket, playerId, files) {
  const paths = []
  for (const f of files) {
    const file = await shrink(f)
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
    const path = `${playerId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
    const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type || undefined })
    if (error) {
      if (paths.length) await supabase.storage.from(bucket).remove(paths)
      throw new Error(error.message)
    }
    paths.push(path)
  }
  return paths
}

export async function removeDocs(bucket, paths) {
  if (paths?.length) await supabase.storage.from(bucket).remove(paths)
}

// Links temporales (10 minutos) para ver archivos privados
export async function signedUrls(bucket, paths) {
  if (!paths?.length) return []
  const { data } = await supabase.storage.from(bucket).createSignedUrls(paths, 600)
  return (data || []).map((d, i) => ({ path: paths[i], url: d.signedUrl, pdf: /\.pdf$/i.test(paths[i]) }))
}
