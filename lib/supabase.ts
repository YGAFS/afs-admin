import { createClient } from '@supabase/supabase-js'

export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost'
export const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder'

export function isPortalRecoveryPath(pathname: string) {
  return pathname.replace(/\/$/, '') === '/portal/update-password'
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    detectSessionInUrl: url => !isPortalRecoveryPath(url.pathname),
  },
})
