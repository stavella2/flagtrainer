import { createClient } from '@supabase/supabase-js'

// Si se abrió el link de "recuperar contraseña", lo anotamos antes de que Supabase
// limpie la dirección, para mandar a la persona a elegir su contraseña nueva.
export const openedFromRecoveryLink = typeof window !== 'undefined' && /type=recovery/.test(window.location.hash)
// Si el link venció o ya se usó, Supabase vuelve con el error en la dirección
export const recoveryLinkError = typeof window !== 'undefined'
  && /error_code=otp_expired|error=access_denied/.test(window.location.hash)

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_KEY
)
