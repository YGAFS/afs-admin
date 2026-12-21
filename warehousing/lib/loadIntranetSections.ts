import type { SupabaseClient } from '@supabase/supabase-js'
import { INTRANET_SECTIONS } from './intranetSections'
import { ADMIN_EMAILS } from './i18n'

export async function loadIntranetSections(
  client: SupabaseClient,
  userId: string,
  email: string,
  migrated: boolean,
  isSuperAdmin: boolean,
): Promise<string[]> {
  const allSections = () => INTRANET_SECTIONS.map(section => section.key)
  if (migrated) {
    if (isSuperAdmin) return allSections()
    const { data, error } = await client.from('user_section_access').select('section_key').eq('user_id', userId)
    return error ? [] : (data ?? []).map(row => row.section_key)
  }

  // Apply the same legacy precedence as the Intranet provider.
  const { data: legacy, error: legacyError } = await client.from('user_access')
    .select('allowed_sections').eq('email', email).maybeSingle()
  if (legacyError) return []
  if (legacy) return legacy.allowed_sections === null ? allSections() : legacy.allowed_sections
  const { data: utility, error: utilityError } = await client.from('utility_user_roles')
    .select('role').eq('user_id', userId).maybeSingle()
  if (utilityError) return []
  if (utility?.role === 'admin' || utility?.role === 'ap') return ['utilities']
  return ADMIN_EMAILS.includes(email) ? allSections() : []
}
