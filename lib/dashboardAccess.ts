import type { SupabaseClient } from '@supabase/supabase-js'
import { INTRANET_SECTIONS } from '@/warehousing/lib/intranetSections'

const ROOT_SECTION_KEYS = INTRANET_SECTIONS.map(section => section.key)
const ADMIN_EMAILS = ['admin@afstransco.com']
const WAREHOUSING_ROLES = new Set(['requester', 'purchasing', 'operations', 'bookkeeping', 'admin'])

// Keep the portal switcher and intranet navigation on the same permission rules.
export async function loadDashboardAccess(db: SupabaseClient, userId: string, userEmail: string | null) {
  const profile = await db.from('user_profiles').select('status,authz_migrated_at').eq('user_id', userId).maybeSingle()
  if (profile.error || (profile.data && profile.data.status !== 'active')) return null

  const email = userEmail?.trim().toLowerCase() ?? ''
  const migrated = Boolean(profile.data?.authz_migrated_at)
  const fullAccess = { sections: [...ROOT_SECTION_KEYS], admin: true, warehousing: true }
  let sections: string[]
  if (migrated) {
    const role = await db.from('user_global_roles').select('role')
      .eq('user_id', userId).eq('role', 'super_admin').maybeSingle()
    if (role.error) return null
    if (role.data) return fullAccess
    const grants = await db.from('user_section_access').select('section_key').eq('user_id', userId)
    if (grants.error) return null
    sections = (grants.data ?? []).map(row => row.section_key)
  } else {
    // Email fallback applies only before the UUID cutover, never on a failed profile lookup.
    const legacy = await db.from('user_access').select('allowed_sections').eq('email', email).maybeSingle()
    if (legacy.error) return null
    if (legacy.data) {
      sections = legacy.data.allowed_sections === null ? [...ROOT_SECTION_KEYS] : legacy.data.allowed_sections
    } else {
      const utility = await db.from('utility_user_roles').select('role').eq('user_id', userId).maybeSingle()
      if (utility.error) return null
      if (utility.data?.role === 'admin' || utility.data?.role === 'ap') sections = ['utilities']
      else if (ADMIN_EMAILS.includes(email)) return fullAccess
      else return null
    }
  }
  const roleQuery = migrated
    ? db.from('app_user_roles').select('role').eq('user_id', userId).eq('app_key', 'warehousing')
    : db.from('app_access').select('role').eq('email', email).eq('app', 'warehousing')
  const role = await roleQuery.maybeSingle()
  return { sections, admin: false, warehousing: !role.error && !!role.data && WAREHOUSING_ROLES.has(role.data.role) }
}
