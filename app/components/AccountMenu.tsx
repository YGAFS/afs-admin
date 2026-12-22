'use client'

import { useEffect, useRef, useState } from 'react'
import { useAuth, useLocale } from '../providers'
import { intranetLinks } from '@/warehousing/lib/intranetSections'

const WAREHOUSING_URL = 'https://warehousing.afstransco.com'

function initialsFor(email: string) {
  const localPart = email.split('@')[0]?.replace(/[^a-zA-Z0-9]+/g, ' ').trim() ?? ''
  const parts = localPart.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  return localPart.slice(0, 2).toUpperCase() || '?'
}

export default function AccountMenu() {
  const { user, allowedSections, isSuperAdmin, canAccessWarehousing } = useAuth()
  if (!user?.email) return null
  return <DashboardMenu email={user.email} sections={isSuperAdmin ? null : allowedSections} warehousing={canAccessWarehousing} />
}

export function DashboardMenu({ email, sections, warehousing, portal = false }: {
  email: string
  sections: string[] | null
  warehousing: boolean
  portal?: boolean
}) {
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  const accountLabel = locale === 'ko' ? '현재 로그인 계정' : 'Signed-in account'
  const shortcuts = [
    ...(portal ? [] : [{ href: '/portal', label: locale === 'ko' ? '내 직원 포털' : 'My Employee Portal' }]),
    ...intranetLinks(sections).map(({ key, label }) => ({ href: `/${key}`, label })),
    ...(warehousing ? [{ href: WAREHOUSING_URL, label: 'AFS Warehousing' }] : []),
  ]

  if (!shortcuts.length) return null
  return (
    <div ref={menuRef} className={portal ? 'fixed top-4 right-4 z-[60] md:right-8 md:top-6' : 'fixed top-6 right-8 z-[60]'}>
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        className="flex h-9 min-w-9 items-center justify-center rounded-full bg-[#111318] px-2 text-xs font-bold text-white shadow-sm ring-1 ring-white/80 transition-colors hover:bg-[#2a2d33] focus:outline-none focus:ring-2 focus:ring-ink focus:ring-offset-2"
        title={email}
        aria-label={`${accountLabel}: ${email}`}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {initialsFor(email)}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-2 w-72 overflow-hidden rounded-xl border border-line bg-white shadow-xl"
        >
          <div className="border-b border-line-soft px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">{accountLabel}</p>
            <p className="mt-1 truncate text-sm font-medium text-ink" title={email}>{email}</p>
          </div>
          {shortcuts.map(({ href, label }) => (
            <a key={href} href={href} role="menuitem" onClick={() => setOpen(false)}
              className="block px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-pill hover:text-ink">
              {label}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
