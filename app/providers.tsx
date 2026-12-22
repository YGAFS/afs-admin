'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { getMsal } from '@/lib/msal'
import type { User } from '@supabase/supabase-js'
import type { Locale } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import { loadDashboardAccess } from '@/lib/dashboardAccess'

function getSupabase() {
  return supabase
}

// ── Auth ──────────────────────────────────────────────────────────────────────

// allowedSections: null = full access to every section. Otherwise, only these
// top-level sidebar sections (e.g. 'utilities', 'hr') are visible/reachable.
type AuthCtx = {
  user: User | null
  loading: boolean
  allowedSections: string[] | null
  isSuperAdmin: boolean
  canAccessWarehousing: boolean
}
const AuthContext = createContext<AuthCtx>({
  user: null,
  loading: true,
  allowedSections: [],
  isSuperAdmin: false,
  canAccessWarehousing: false,
})
export const useAuth = () => useContext(AuthContext)

// ── Locale ────────────────────────────────────────────────────────────────────

type LocaleCtx = { locale: Locale; setLocale: (l: Locale) => Promise<void> }
const LocaleContext = createContext<LocaleCtx>({ locale: 'en', setLocale: async () => {} })
export const useLocale = () => useContext(LocaleContext)

// ── Combined Provider ─────────────────────────────────────────────────────────

export default function Providers({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const isPortal = pathname === '/portal' || pathname.startsWith('/portal/')
  const [user,    setUser]   = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [accessLoading, setAccessLoading] = useState(true)
  const [allowedSections, setAllowedSections] = useState<string[] | null>([])
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)
  const [canAccessWarehousing, setCanAccessWarehousing] = useState(false)
  const [locale,  setLocaleState] = useState<Locale>('en')

  useEffect(() => {
    if (isPortal) {
      setUser(null)
      setLoading(false)
      return
    }
    // Initialize MSAL on every page load so popup windows can process OAuth callbacks
    if (process.env.NEXT_PUBLIC_AZURE_CLIENT_ID) {
      getMsal().catch(() => {})
    }
  }, [isPortal])

  useEffect(() => {
    if (isPortal) return
    const sb = getSupabase()
    sb.auth.getUser().then(({ data }) => {
      const u = data.user ?? null
      setUser(u)
      setLocaleState((u?.user_metadata?.locale as Locale) ?? 'en')
      setLoading(false)
    })
    const { data: { subscription } } = sb.auth.onAuthStateChange((_, session) => {
      const u = session?.user ?? null
      setUser(u)
      setLocaleState((u?.user_metadata?.locale as Locale) ?? 'en')
    })
    return () => subscription.unsubscribe()
  }, [isPortal])

  // Supabase re-emits onAuthStateChange (TOKEN_REFRESHED, USER_UPDATED, tab refocus, etc.)
  // Authorization is keyed by the stable auth user id, not by email.
  const userId = user?.id ?? null
  const userEmail = user?.email ?? null
  useEffect(() => {
    if (isPortal) {
      setAllowedSections([])
      setIsSuperAdmin(false)
      setCanAccessWarehousing(false)
      setAccessLoading(false)
      return
    }
    if (loading) return
    if (!userId) {
      setAllowedSections([])
      setIsSuperAdmin(false)
      setCanAccessWarehousing(false)
      setAccessLoading(false)
      return
    }
    setAccessLoading(true)
    setAllowedSections([])
    setIsSuperAdmin(false)
    setCanAccessWarehousing(false)

    let active = true
    loadDashboardAccess(getSupabase(), userId, userEmail)
      .then(access => {
        if (!active || !access) return
        setAllowedSections(access.sections)
        setIsSuperAdmin(access.admin)
        setCanAccessWarehousing(access.warehousing)
      })
      .finally(() => { if (active) setAccessLoading(false) })
    return () => { active = false }
  }, [userId, userEmail, loading, isPortal])

  async function setLocale(l: Locale) {
    setLocaleState(l)
    if (user) {
      await getSupabase().auth.updateUser({ data: { locale: l } })
    }
  }

  return (
    <AuthContext.Provider value={{ user, loading: loading || accessLoading, allowedSections, isSuperAdmin, canAccessWarehousing }}>
      <LocaleContext.Provider value={{ locale, setLocale }}>
        {children}
      </LocaleContext.Provider>
    </AuthContext.Provider>
  )
}
