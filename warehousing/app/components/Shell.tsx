'use client'

import WarehouseSidebar from './WarehouseSidebar'
import { usePathname, useRouter } from 'next/navigation'
import { createClient } from '@supabase/supabase-js'
import { useAuth, type Role } from '../providers'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder'
)

const NAV: { href: string; label: { en: string; ko: string }; roles: Role[] }[] = [
  { href: '/', label: { en: 'Dashboard', ko: 'Dashboard' }, roles: ['requester', 'purchasing', 'operations', 'bookkeeping', 'admin'] },
  { href: '/purchases/new', label: { en: 'New Purchase', ko: 'New Purchase' }, roles: ['purchasing', 'admin'] },
  { href: '/requests/new', label: { en: 'New Request', ko: 'New Request' }, roles: ['requester', 'purchasing', 'admin'] },
  { href: '/requests', label: { en: 'Purchase Requests', ko: 'Purchase Requests' }, roles: ['requester', 'purchasing', 'operations', 'admin'] },
  { href: '/bookkeeping', label: { en: 'Bookkeeping Queue', ko: 'Bookkeeping Queue' }, roles: ['bookkeeping', 'admin'] },
  { href: '/admin', label: { en: 'Admin', ko: 'Admin' }, roles: ['admin'] },
]

const ROLE_LABEL: Record<Role, { en: string; ko: string }> = {
  requester: { en: 'Requester', ko: 'Requester' },
  purchasing: { en: 'Purchasing', ko: 'Purchasing' },
  operations: { en: 'Operations', ko: 'Operations' },
  bookkeeping: { en: 'Bookkeeping', ko: 'Bookkeeping' },
  admin: { en: 'Admin', ko: 'Admin' },
}

export default function Shell({ role }: { role: Role }) {
  const path = usePathname()
  const router = useRouter()
  const { user, locale } = useAuth()
  const visibleNav = role === 'admin'
    ? [
        { href: '/admin', label: { en: 'Overview', ko: 'Overview' }, roles: [role] },
        ...NAV.filter(n => n.href !== '/' && n.href !== '/admin' && n.roles.includes(role)),
      ]
    : NAV.filter(n => n.roles.includes(role))

  async function handleLogout() {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  function isActive(href: string) {
    if (href === '/') return path === '/'
    if (href === '/purchases/new') return path === '/purchases/new'
    if (href === '/requests/new') return path === '/requests/new'
    if (href === '/requests') return path === '/requests' || (/^\/requests\/[^/]+$/.test(path) && path !== '/requests/new')
    return path === href || path.startsWith(href + '/')
  }

  return (
    <WarehouseSidebar
      roleLabel={ROLE_LABEL[role][locale]}
      links={visibleNav.map(({ href, label }) => ({ href, label: label[locale], active: isActive(href) }))}
      footer={<>
        {user && (
          <div className="text-xs text-ink-faint truncate" title={user.email}>
            {user.email}
          </div>
        )}
        <button
          onClick={handleLogout}
          className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-ink-muted hover:bg-pill hover:text-signal-neg transition-colors"
        >
          Log out
        </button>
      </>}
    />
  )
}
