'use client'

import Link from 'next/link'
import { Overview, Panel, Register, RequestTable } from './PurchaseViews'
import { FacilityAccess, RecordPurchase } from './WorkspaceForms'
import styles from './workspace.module.css'
import { facilities, exampleManager, orders, requests } from '@/app/workspace-preview/samples'

export type AdminWorkspaceSection = 'overview' | 'requests' | 'record' | 'history' | 'administration' | 'guide'

const sectionTitles: Record<AdminWorkspaceSection, string> = {
  overview: 'Overview',
  requests: 'Purchase requests',
  record: 'Record a purchase',
  history: 'Purchase history',
  administration: 'Administration',
  guide: 'How to use & updates',
}

export default function AdminWorkspace({ section, direct, settings }: {
  section: AdminWorkspaceSection
  direct: boolean
  settings: React.ReactNode
}) {
  return (
    <div className="p-6 space-y-6 max-w-6xl">
      <header className="border-b border-line-soft pb-5">
        <p className="text-xs font-semibold text-ink-muted">AFS / TNT / ZFS</p>
        <h1 className="text-2xl font-bold tracking-tight text-ink mt-1">{sectionTitles[section]}</h1>
      </header>
      <AdminWorkspaceContent section={section} direct={direct} settings={settings} />
    </div>
  )
}

function AdminWorkspaceContent({ section, direct, settings }: {
  section: AdminWorkspaceSection
  direct: boolean
  settings: React.ReactNode
}) {
  if (section === 'overview') {
    return <Overview orders={orders} requests={requests}
      requestLink={<Link href="/admin?section=requests">View requests →</Link>} />
  }

  if (section === 'requests') {
    return <Panel title="All requests"><RequestTable rows={requests} /></Panel>
  }

  if (section === 'record') {
    return <RecordPurchase
      direct={direct}
      requests={requests.filter(request => request.status !== 'Purchased')}
      facilities={Object.entries(facilities).flatMap(([company, locations]) => locations.map(location => `${company} · ${location}`))}
      sourceNavigation={<div className={styles.switcher}>
        <Link href="/admin?section=record" aria-current={!direct ? 'page' : undefined}>Requested items</Link>
        <Link href="/admin?section=record&source=direct" aria-current={direct ? 'page' : undefined}>Direct purchase</Link>
      </div>}
    />
  }

  if (section === 'history') {
    return <Panel title="All recorded orders"><Register rows={orders} audience="admin" /></Panel>
  }

  if (section === 'administration') {
    return <>
      <FacilityAccess facilities={facilities} manager={exampleManager} />
      <div className="space-y-6">{settings}</div>
    </>
  }

  return <>
    <Panel title="General use">
      <p className={styles.copy}>Request numbers identify the items a warehouse needs. Purchase numbers identify the orders placed with a vendor. A direct purchase has a purchase number of its own.</p>
    </Panel>
    <Panel title="Administrator">
      <ol className={styles.guide}>
        <li>Review open requests and expected deliveries on Overview.</li>
        <li>Use Record a purchase to select requested items together or enter a direct purchase.</li>
        <li>Use Administration to manage company, facility, role and bookkeeping settings.</li>
      </ol>
    </Panel>
    <Panel title="Updates"><p className={styles.copy}>No published updates for this role.</p></Panel>
  </>
}
