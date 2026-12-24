'use client'

import WarehouseSidebar from './WarehouseSidebar'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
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
  { href: '/purchases', label: { en: 'Recorded Purchases', ko: 'Recorded Purchases' }, roles: ['bookkeeping'] },
  { href: '/purchases', label: { en: 'My Deliveries', ko: 'My Deliveries' }, roles: ['requester'] },
  { href: '/guide', label: { en: 'How to Use & Updates', ko: 'How to Use & Updates' }, roles: ['requester', 'bookkeeping', 'operations', 'purchasing'] },
  { href: '/admin', label: { en: 'Admin', ko: 'Admin' }, roles: ['admin'] },
]

const ROLE_LABEL: Record<Role, { en: string; ko: string }> = {
  requester: { en: 'Warehouse Manager', ko: 'Warehouse Manager' },
  purchasing: { en: 'Office', ko: 'Office' },
  operations: { en: 'Accounting Manager', ko: 'Accounting Manager' },
  bookkeeping: { en: 'Bookkeeper', ko: 'Bookkeeper' },
  admin: { en: 'Admin', ko: 'Admin' },
}

const ADMIN_WORKSPACE_NAV = [
  { href: '/admin', label: { en: 'Overview', ko: 'Overview' } },
  { href: '/admin?section=requests', label: { en: 'Purchase Requests', ko: 'Purchase Requests' } },
  { href: '/admin?section=record', label: { en: 'Record a Purchase', ko: 'Record a Purchase' } },
  { href: '/admin?section=history', label: { en: 'Purchase History', ko: 'Purchase History' } },
  { href: '/admin?section=administration', label: { en: 'Administration', ko: 'Administration' } },
  { href: '/admin?section=guide', label: { en: 'How to Use & Updates', ko: 'How to Use & Updates' } },
]

export default function Shell({ role }: { role: Role }) {
  const path = usePathname()
  const searchParams = useSearchParams()
  const router = useRouter()
  const { user, locale } = useAuth()
  const visibleNav = role === 'admin' ? ADMIN_WORKSPACE_NAV : NAV.filter(n => n.roles.includes(role))

  async function handleLogout() {
    await supabase.auth.signOut({ scope: 'local' })
    router.replace('/login')
  }

  function isActive(href: string) {
    const [basePath, queryString] = href.split('?')
    const section = queryString ? new URLSearchParams(queryString).get('section') : null

    if (basePath === '/admin') {
      return path === '/admin' && (section ? searchParams.get('section') === section : !searchParams.get('section'))
    }
    if (basePath === '/') return path === '/'
    if (basePath === '/purchases/new') return path === '/purchases/new'
    if (basePath === '/requests/new') return path === '/requests/new'
    if (basePath === '/requests') return path === '/requests' || (/^\/requests\/[^/]+$/.test(path) && path !== '/requests/new')
    if (basePath === '/purchases') return path === '/purchases' || /^\/purchases\/[^/]+$/.test(path)
    return path === basePath || path.startsWith(basePath + '/')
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
