'use client'

import Link from 'next/link'
import { Panel, RequestTable } from './PurchaseViews'
import LiveOverview from './LiveOverview'
import { FacilityAccess } from './WorkspaceForms'
import PurchaseHistory from '@/components/PurchaseHistory'
import { RoleGuide } from '@/components/RoleGuide'
import { facilities, exampleManager, requests } from '@/app/workspace-preview/samples'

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
        {section !== 'history' && section !== 'overview' && <p className="text-xs font-semibold text-ink-muted">AFS / TNT / ZFS</p>}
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
    return <LiveOverview
      requestLink={<Link href="/admin?section=requests">View requests →</Link>} />
  }

  if (section === 'requests') {
    return <Panel title="All requests"><RequestTable rows={requests} /></Panel>
  }

  if (section === 'record') return <div className="rounded-xl border border-line-soft bg-white p-6 text-sm"><p>Record a completed purchase by pasting its order confirmation or screenshot into the purchase form.</p><Link className="mt-4 inline-block rounded-lg bg-ink px-4 py-2 text-white" href="/purchases/new">Open purchase form</Link></div>

  if (section === 'history') {
    return <PurchaseHistory />
  }

  if (section === 'administration') {
    return <>
      <FacilityAccess facilities={facilities} manager={exampleManager} />
      <div className="space-y-6">{settings}</div>
    </>
  }

  return <RoleGuide role="admin" />
}
