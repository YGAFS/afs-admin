'use client'

import WarehouseAccountMenu from './WarehouseAccountMenu'
import Link from 'next/link'
import { useRef, type ReactNode } from 'react'
import styles from './Sidebar.module.css'

type SidebarLink = { href: string; label: string; active: boolean }
type Group = 'Workspace' | 'Purchasing' | 'Settings & Support'

const overview = 'M3 4h7v7H3z M14 4h7v4h-7z M3 15h7v5H3z M14 12h7v8h-7z'
const requests = 'M9 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3 M9 3h6v4H9z M9 12h6 M9 16h4'
const record = 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z M14 3v5h5 M9 14h6 M12 11v6'
const history = 'M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l3 2'
const settings = 'M3 7h4m4 0h10 M3 17h10m4 0h4 M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0'
const guide = 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14'
const menu: Record<string, [Group, string]> = {
  '/': ['Workspace', overview],
  '/admin': ['Workspace', overview],
  '/guide': ['Settings & Support', guide],
  '/requests': ['Purchasing', requests],
  '/requests/new': ['Purchasing', record],
  '/purchases/new': ['Purchasing', record],
  '/purchases': ['Purchasing', history],
  '/admin?section=requests': ['Purchasing', requests],
  '/admin?section=record': ['Purchasing', record],
  '/admin?section=history': ['Purchasing', history],
  '/admin?section=administration': ['Settings & Support', settings],
  '/admin?section=guide': ['Settings & Support', guide],
}

function Icon({ path }: { path: string }) {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
}

export default function WarehouseSidebar({ roleLabel, links, footer, email, onLogout }: {
  roleLabel: string
  links: SidebarLink[]
  footer?: ReactNode
  email?: string
  onLogout?: () => void
}) {
  const drawer = useRef<HTMLDialogElement>(null)
  const brand = <div className={styles.brand}><span aria-hidden="true">A</span>AFS Warehousing</div>
  const groups = new Map<Group, SidebarLink[]>()
  for (const link of links) {
    const group = menu[link.href]?.[0] ?? 'Workspace'
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(link)
  }

  const contents = <>
    <div className={styles.heading}>
      {brand}
      <button className={styles.close} aria-label="Close menu" onClick={() => drawer.current?.close()}>
        <Icon path="M6 6l12 12M18 6 6 18" />
      </button>
    </div>
    <nav aria-label={`${roleLabel} menu`}>
      {Array.from(groups, ([label, items]) => (
        <div key={label}>
          {groups.size > 1 && <p>{label}</p>}
          {items.map(({ href, label, active }) => (
            <Link key={href} href={href} aria-current={active ? 'page' : undefined}
              onClick={() => drawer.current?.close()}>
              <Icon path={menu[href]?.[1] ?? overview} />
              {label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
    <div className={styles.account}>
      {footer ?? <>
        <div className={styles.identity}>
          <WarehouseAccountMenu inSidebar />
          <div><strong>{roleLabel}</strong><span title={email}>{email}</span></div>
        </div>
        <button type="button" onClick={onLogout}>
          <Icon path="M10 4H4v16h6 M9 12h12m-5-5 5 5-5 5" />Log out
        </button>
      </>}
    </div>
  </>

  return <>
    <aside className={styles.rail}>{contents}</aside>
    <header className={styles.mobile}>
      <button aria-label="Open menu" aria-haspopup="dialog" onClick={() => drawer.current?.showModal()}>
        <Icon path="M3 5h18M3 12h18M3 19h18" />
      </button>
      {brand}
    </header>
    <dialog ref={drawer} className={styles.drawer} aria-label="Navigation"
      onClick={event => { if (event.target === event.currentTarget) drawer.current?.close() }}>
      <div className={styles.rail}>{contents}</div>
    </dialog>
  </>
}
