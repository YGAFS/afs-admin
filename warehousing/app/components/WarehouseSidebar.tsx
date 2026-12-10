import Link from 'next/link'
import type { ReactNode } from 'react'

type SidebarLink = { href: string; label: string; active: boolean }

export default function WarehouseSidebar({ roleLabel, links, footer }: {
  roleLabel: string
  links: SidebarLink[]
  footer: ReactNode
}) {
  return (
    <aside className="w-56 shrink-0 h-screen flex flex-col bg-white border-r border-line-soft overflow-hidden">
      <div className="px-4 py-4 border-b border-line-soft">
        <div className="w-7 h-7 bg-ink rounded-md flex items-center justify-center mb-1">
          <span className="text-white text-xs font-bold">A</span>
        </div>
        <div className="font-bold text-sm text-ink">AFS Warehousing</div>
        <div className="text-xs text-ink-faint">{roleLabel}</div>
      </div>
      <nav aria-label={`${roleLabel} menu`} className="px-2 py-3 flex-1 space-y-0.5 overflow-y-auto">
        {links.map(({ href, label, active }) => (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined}
            className={`block px-3 py-2 rounded-lg text-sm font-medium transition-colors ${active ? 'bg-ink text-white' : 'text-ink-muted hover:bg-pill hover:text-ink'}`}>
            {label}
          </Link>
        ))}
      </nav>
      <div className="border-t border-line-soft px-3 py-3 space-y-2">{footer}</div>
    </aside>
  )
}
