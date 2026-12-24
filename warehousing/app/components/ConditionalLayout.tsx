'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Welcome } from '@/components/RoleGuide'
import Shell from './Shell'
import WarehouseAccountMenu from './WarehouseAccountMenu'
import Providers, { useAuth } from '../providers'

export default function ConditionalLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname()
  // The local design sheet uses fixtures and does not initialize an auth session.
  if (path === '/workspace-preview') {
    return <main lang="en" className="min-w-0 flex-1 overflow-auto">{children}</main>
  }
  return <Providers><AuthenticatedLayout>{children}</AuthenticatedLayout></Providers>
}

function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, role } = useAuth()
  const pathname = usePathname()
  const router   = useRouter()
  const isLogin  = pathname === '/login' || pathname.startsWith('/auth/')
  const initialRouteUserId = useRef<string | null>(null)

  useEffect(() => {
    if (!loading && !user && !isLogin) {
      router.replace('/login')
    }
  }, [user, loading, isLogin, router])

  useEffect(() => {
    if (!user) {
      initialRouteUserId.current = null
      return
    }
    if (loading || !role || role === 'none' || initialRouteUserId.current === user.id) return

    initialRouteUserId.current = user.id
    if (pathname === '/' && role === 'admin') router.replace('/admin')
  }, [user, loading, role, pathname, router])

  // Login page — no shell, full screen
  if (isLogin) {
    return <div className="flex-1 overflow-auto">{children}</div>
  }

  // Auth check pending
  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-ink-faint text-sm">
        Loading...
      </div>
    )
  }

  // Not authenticated → blank while redirect fires
  if (!user) return null

  // Signed in, but no role for this app — no fallback section to redirect
  // into (unlike HR's allowedSections[0]), so show an explicit access-needed
  // screen instead of silently blocking. `role` is only ever null while
  // `loading` is true (see providers.tsx), so this also narrows it to
  // `Role` for the render below without an unsafe cast.
  if (role === 'none' || role === null) {
    return (
      <div className="flex flex-1 flex-col">
        <header className="flex justify-end px-6 py-3"><WarehouseAccountMenu /></header>
        <div className="m-auto max-w-sm space-y-2 p-6 text-center">
          <div className="text-ink font-semibold">You do not have access yet</div>
          <p className="text-sm text-ink-muted">
            You need access to AFS Warehousing. Contact an administrator.
          </p>
          <p className="text-xs text-ink-faint">{user.email}</p>
        </div>
      </div>
    )
  }

  return (
    <>
      <Shell role={role} />
      <Welcome key={user.id + role} userId={user.id} role={role} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 justify-end border-b border-line-soft bg-white px-6 py-3">
          <WarehouseAccountMenu />
        </header>
        <main className="flex-1 overflow-auto">{children}</main>
      </div>
    </>
  )
}
