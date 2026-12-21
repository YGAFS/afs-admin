import { createClient } from '@supabase/supabase-js'
import { isPortalRecoveryPath, supabase, supabaseAnonKey, supabaseUrl } from './supabase'

export const portalSupabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storageKey: 'afs-employee-portal-auth',
    detectSessionInUrl: url => isPortalRecoveryPath(url.pathname),
  },
})

const isolatedSessionKey = 'afs-employee-portal-isolated'
let isolatedSession = false

function useIndependentPortalSession() {
  isolatedSession = true
  try {
    window.localStorage.setItem(isolatedSessionKey, '1')
  } catch {
    // The in-memory flag still protects the current page if storage is blocked.
  }
}

function allowsLegacyPortalSession() {
  if (isolatedSession) return false
  try {
    return window.localStorage.getItem(isolatedSessionKey) !== '1'
  } catch {
    return false
  }
}

export async function getPortalAuth() {
  const portal = await portalSupabase.auth.getSession()
  if (portal.data.session) {
    useIndependentPortalSession()
    return { ...portal, client: portalSupabase, legacy: false }
  }
  if (!allowsLegacyPortalSession()) return { ...portal, client: portalSupabase, legacy: false }

  // Older Portal sign-ins used the Intranet client's session. Keep reading
  // that session without duplicating its refresh token under a second key.
  const legacy = await supabase.auth.getSession()
  return { ...legacy, client: supabase, legacy: true }
}

export async function getPortalSession() {
  const { data, error } = await getPortalAuth()
  return { data, error }
}

export async function establishPortalSession(accessToken: string, refreshToken: string) {
  const result = await portalSupabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
  if (!result.error && result.data.session) useIndependentPortalSession()
  return result
}

export async function signOutPortal() {
  useIndependentPortalSession()
  return portalSupabase.auth.signOut({ scope: 'local' })
}

export function employeeSlug(name: string) {
  return name.trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'employee'
}

export async function portalFetch(path: string, init?: RequestInit) {
  const { data } = await getPortalSession()
  const headers = new Headers(init?.headers)
  if (data.session?.access_token) headers.set('Authorization', `Bearer ${data.session.access_token}`)
  return fetch(path, { ...init, headers, cache: 'no-store' })
}

export type PtoResponse = {
  employee: { id: string; name: string; company: { id: string; code: string; name: string }; team: string | null; position: string | null; startDate: string | null; endDate: string | null }
  year: number
  vacation: Record<string, number | boolean | null>
  sick: Record<string, number | boolean | null>
  leaveHistory: Array<{ id: string; date: string; code: string; days: number; hours: number | null }>
}
