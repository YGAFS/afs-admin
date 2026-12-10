import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Overview, Panel, Register, RequestTable } from '@/components/workspaces/PurchaseViews'
import { FacilityAccess, RecordPurchase } from '@/components/workspaces/WorkspaceForms'
import ManagerRequestForm from '@/components/workspaces/ManagerRequestForm'
import WarehouseSidebar from '@/app/components/WarehouseSidebar'
import styles from '@/components/workspaces/workspace.module.css'
import { menu, previewUrl, views, type View } from './navigation'
import { exampleManager, facilities, orders, requests } from './samples'

const roleName = { admin: 'Administrator', wm: 'Warehouse Manager', bk: 'Bookkeeper' }
const roleGuides = {
  admin: [
    'Review open requests and expected deliveries on the overview.',
    'Open Record a purchase to select requested items together or enter a direct purchase. Review the bookkeeping handoff before recording.',
    'Use Administration to review company and facility assignments.',
  ],
  wm: [
    'Choose an assigned facility and whether to bill the customer. If you select Yes, enter the customer company name.',
    'Use Add item for each additional item. Select Submit request to review all items together, then edit or confirm.',
    'Check My overview for expected delivery dates. My purchase history lists purchases associated with your requests.',
  ],
  bk: [
    'Open the purchase register to review recorded orders across facilities, including direct purchases.',
    'Use the purchase number, vendor and currency to reconcile a bookkeeping email to its order.',
  ],
}

function Guide({ view }: { view: View }) {
  return <>
    <Panel title="General use"><p className={styles.copy}>Request numbers identify the items a warehouse needs. Purchase numbers identify the orders placed with a vendor. A direct purchase has a purchase number of its own.</p></Panel>
    <Panel title={roleName[view]}><ol className={styles.guide}>{roleGuides[view].map(line => <li key={line}>{line}</li>)}</ol></Panel>
    <Panel title={`${views[view]} updates`}><p className={styles.copy}>No published updates for this role.</p></Panel>
  </>
}

function WorkspaceContent({ view, section, direct }: { view: View; section: string; direct: boolean }) {
  if (section === 'guide') return <Guide view={view} />
  if (view === 'bk') return <Panel title="All recorded orders"><Register rows={orders} audience="bk" /></Panel>

  if (view === 'wm') {
    const mine = requests.filter(r => r.requesterId === exampleManager.id)
    const myRequestIds = new Set(mine.map(r => r.id))
    const myOrders = orders.filter(o => o.requestIds.some(id => myRequestIds.has(id)))
    if (section === 'new') return <ManagerRequestForm facilities={exampleManager.facilities} />
    if (section === 'history') return <Panel title="Orders for my requests"><Register rows={myOrders} audience="wm" /></Panel>
    return <Overview orders={myOrders} requests={mine} assignedFacilities={exampleManager.facilities}
      requestLink={<Link href={previewUrl(view, 'new')}>New request →</Link>} />
  }

  if (section === 'overview') return <Overview orders={orders} requests={requests}
    requestLink={<Link href={previewUrl(view, 'requests')}>View requests →</Link>} />
  if (section === 'requests') return <Panel title="All requests"><RequestTable rows={requests} /></Panel>
  if (section === 'history') return <Panel title="All recorded orders"><Register rows={orders} audience="admin" /></Panel>
  if (section === 'access') return <FacilityAccess facilities={facilities} manager={exampleManager} />
  return <RecordPurchase direct={direct} requests={requests.filter(r => r.status !== 'Purchased')}
    facilities={Object.entries(facilities).flatMap(([company, names]) => names.map(name => `${company} · ${name}`))}
    sourceNavigation={<div className={styles.switcher}>
      <Link href={previewUrl('admin', 'record')} aria-current={!direct ? 'page' : undefined}>Requested items</Link>
      <Link href={previewUrl('admin', 'record', true)} aria-current={direct ? 'page' : undefined}>Direct purchase</Link>
    </div>} />
}

export default async function WorkspacePreview({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { view = 'admin', section, source } = await searchParams
  if (view !== 'admin' && view !== 'wm' && view !== 'bk') notFound()
  const sections = menu[view]
  const active = section === undefined ? sections[0] : sections.find(s => s.key === section)
  if (!active) notFound()

  return (
    <div className={styles.frame}>
      <WarehouseSidebar roleLabel={views[view]}
        links={sections.map(item => ({ href: previewUrl(view, item.key), label: item.title, active: item.key === active.key }))}
        footer={<>
          <p className="text-xs text-ink-muted">Preview role · Sample data</p>
          <nav className={styles.switcher} aria-label="Preview role">{(Object.keys(views) as View[]).map(role => (
            <Link key={role} href={previewUrl(role)} aria-current={view === role ? 'page' : undefined}>{views[role]}</Link>
          ))}</nav>
        </>}
      />
      <div className="flex-1 min-w-0 overflow-auto">
        <div className={`p-6 space-y-6 ${section === 'new' ? 'max-w-3xl' : ''}`}>
          <h1 className="text-xl font-bold text-ink">{active.title}</h1>
          <WorkspaceContent key={`${view}-${active.key}`} view={view} section={active.key} direct={source === 'direct'} />
        </div>
      </div>
    </div>
  )
}
