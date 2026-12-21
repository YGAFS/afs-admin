'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { User } from '@supabase/supabase-js'
import { getMsal } from '@/lib/msal'
import { loadIntranetSections } from '@/lib/loadIntranetSections'
import { ADMIN_EMAILS, DEFAULT_UI_LANGUAGE, type UiLanguage } from '@/lib/i18n'

export type Role = 'requester' | 'purchasing' | 'operations' | 'bookkeeping' | 'admin'

let _supabase: SupabaseClient | null = null
function getSupabase() {
  if (!_supabase) {
    _supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost',
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder'
    )
  }
  return _supabase
}

type AuthCtx = {
  user: User | null
  loading: boolean
  role: Role | 'none' | null
  locale: UiLanguage
  canManageLocale: boolean
  isSuperAdmin: boolean
  intranetSections: string[]
  setLocale: (locale: UiLanguage) => Promise<boolean>
}

const AuthContext = createContext<AuthCtx>({
  user: null,
  loading: true,
  role: null,
  locale: DEFAULT_UI_LANGUAGE,
  canManageLocale: false,
  isSuperAdmin: false,
  intranetSections: [],
  setLocale: async () => false,
})

export const useAuth = () => useContext(AuthContext)

export default function Providers({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [roleLoading, setRoleLoading] = useState(true)
  const [role, setRole] = useState<Role | 'none' | null>(null)
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)
  const [intranetSections, setIntranetSections] = useState<string[]>([])
  const [locale, setLocaleState] = useState<UiLanguage>(DEFAULT_UI_LANGUAGE)
  const [settingsLoading, setSettingsLoading] = useState(true)

  useEffect(() => {
    if (process.env.NEXT_PUBLIC_AZURE_CLIENT_ID) {
      getMsal().catch(() => {})
    }
  }, [])

  useEffect(() => {
    const sb = getSupabase()
    sb.auth.getUser().then(({ data }) => {
      setUser(data.user ?? null)
      setLoading(false)
    })
    const { data: { subscription } } = sb.auth.onAuthStateChange((_, session) => {
      setUser(session?.user ?? null)
    })
    return () => subscription.unsubscribe()
  }, [])

  const userId = user?.id ?? null
  const userEmail = user?.email ?? null

  useEffect(() => {
    if (loading) return
    setIntranetSections([])
    if (!userId) {
      setRole('none')
      setIsSuperAdmin(false)
      setRoleLoading(false)
      setLocaleState(DEFAULT_UI_LANGUAGE)
      setSettingsLoading(false)
      return
    }

    let active = true
    setRoleLoading(true)
    setRole('none')
    setIsSuperAdmin(false)

    async function loadAuthorization(id: string, email: string) {
      const sb = getSupabase()
      const { data: profile, error: profileError } = await sb.from('user_profiles')
        .select('status,authz_migrated_at').eq('user_id', id).maybeSingle()
      if (!active || profileError || (profile && profile.status !== 'active')) return

      const migrated = Boolean(profile?.authz_migrated_at)
      let superAdmin = ADMIN_EMAILS.includes(email)
      if (migrated) {
        const { data: globalRole, error } = await sb.from('user_global_roles').select('role')
          .eq('user_id', id).eq('role', 'super_admin').maybeSingle()
        if (!active || error) return
        superAdmin = !!globalRole
      }

      const roleQuery = migrated
        ? sb.from('app_user_roles').select('role').eq('user_id', id).eq('app_key', 'warehousing')
        : sb.from('app_access').select('role').eq('email', email).eq('app', 'warehousing')
      const [{ data: appRole, error: appError }, sections] = await Promise.all([
        roleQuery.maybeSingle(),
        loadIntranetSections(sb, id, email, migrated, superAdmin).catch(() => []),
      ])
      if (!active) return
      setIsSuperAdmin(superAdmin)
      setIntranetSections(sections)
      if (!appError && appRole && ['requester', 'purchasing', 'operations', 'bookkeeping', 'admin'].includes(appRole.role)) {
        setRole(appRole.role as Role)
      }
    }
    void loadAuthorization(userId, userEmail?.trim().toLowerCase() ?? '')
      .finally(() => { if (active) setRoleLoading(false) })
    return () => { active = false }
  }, [userId, userEmail, loading])

  useEffect(() => {
    if (loading) return
    if (!userEmail) return
    setSettingsLoading(true)
    getSupabase()
      .from('warehousing_settings')
      .select('value')
      .eq('key', 'ui_language')
      .maybeSingle()
      .then(() => {
        setLocaleState(DEFAULT_UI_LANGUAGE)
        setSettingsLoading(false)
      })
  }, [userEmail, loading])

  async function setLocale(locale: UiLanguage) {
    if (!userId || !isSuperAdmin) return false
    const { error } = await getSupabase()
      .from('warehousing_settings')
      .upsert({ key: 'ui_language', value: locale }, { onConflict: 'key' })
    if (error) return false
    setLocaleState(DEFAULT_UI_LANGUAGE)
    return true
  }

  const canManageLocale = !!userId && isSuperAdmin

  return (
    <AuthContext.Provider value={{ user, loading: loading || roleLoading || settingsLoading, role, locale, canManageLocale, isSuperAdmin, intranetSections, setLocale }}>
      {children}
    </AuthContext.Provider>
  )
}
