'use client'

import Link from 'next/link'
import { Overview, Panel, RequestTable } from './PurchaseViews'
import { FacilityAccess } from './WorkspaceForms'
import styles from './workspace.module.css'
import { facilities, exampleManager, orders, requests } from '@/app/workspace-preview/samples'
import { useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder')

type PurchaseRow = { id: string; purchase_number: string; company_id: string; vendor_name: string | null; order_date: string | null; expected_delivery_date: string | null; total: number | null; currency: string; purchase_request_id: string | null }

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

function PurchaseHistory() {
  const [rows, setRows] = useState<PurchaseRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.from('purchases').select('id,purchase_number,company_id,vendor_name,order_date,expected_delivery_date,total,currency,purchase_request_id').order('created_at', { ascending: false })
      .then(({ data }) => { setRows((data as PurchaseRow[]) ?? []); setLoading(false) })
  }, [])

  return <Panel title="All recorded purchases">
    {loading ? <p className="p-6 text-sm text-ink-faint">Loading purchases...</p> : !rows.length ? <p className="p-6 text-sm text-ink-faint">No recorded purchases yet.</p> : (
      <div className={styles.tableScroll}><table aria-label="Recorded purchases">
        <thead><tr><th>Purchase</th><th>Company</th><th>Vendor</th><th>Order date</th><th>Expected delivery</th><th>Request</th><th>Total</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td><strong>{row.purchase_number}</strong></td><td>{row.company_id.toUpperCase()}</td><td>{row.vendor_name || '—'}</td>
          <td>{row.order_date || '—'}</td><td>{row.expected_delivery_date || '—'}</td><td>{row.purchase_request_id || 'Direct purchase'}</td>
          <td>{row.total == null ? '—' : `${row.currency} ${Number(row.total).toFixed(2)}`}</td>
        </tr>)}</tbody>
      </table></div>
    )}
  </Panel>
}
