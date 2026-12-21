'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '../providers'
import { INTRANET_ORIGIN, intranetLinks } from '@/lib/intranetSections'

export default function WarehouseAccountMenu() {
  const { user, intranetSections } = useAuth()
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const container = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onOutside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false)
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('keydown', onEscape)
    return () => {
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('keydown', onEscape)
    }
  }, [open])

  if (!user?.email) return null
  const initials = user.email.split('@')[0].replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || '?'
  const linkClass = 'block px-4 py-2.5 text-sm font-medium text-ink-muted hover:bg-pill hover:text-ink focus-visible:bg-pill'

  return (
    <div ref={container} className="relative z-30">
      <button ref={button} type="button" aria-controls={menuId} aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        className="flex items-center gap-2 rounded-full pr-2 text-sm font-medium text-ink-muted hover:bg-pill hover:text-ink focus-visible:outline-2 focus-visible:outline-ink">
        <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-ink text-xs font-bold text-white">{initials}</span>
        My Account
      </button>
      {open && (
        <nav id={menuId} aria-label="Account links" className="absolute right-0 top-full mt-2 w-64 overflow-hidden rounded-xl border border-line-soft bg-white shadow-lg">
          <p title={user.email} className="truncate border-b border-line-soft px-4 py-3 text-sm font-semibold text-ink">{user.email}</p>
          <a href={`${INTRANET_ORIGIN}/portal`} className={linkClass}>My Employee Portal</a>
          {intranetLinks(intranetSections).map(({ key, label }) => (
            <a key={key} href={`${INTRANET_ORIGIN}/${key}`} className={linkClass}>{label}</a>
          ))}
        </nav>
      )}
    </div>
  )
}
