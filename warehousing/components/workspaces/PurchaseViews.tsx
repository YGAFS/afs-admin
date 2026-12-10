import type { ReactNode } from 'react'
import styles from './workspace.module.css'

export type RequestRow = {
  id: string
  item: string
  quantity: string
  facility: string
  requesterId: string
  requestedBy: string
  neededBy: string
  status: 'Submitted' | 'Under review' | 'Purchased'
}

export type OrderRow = {
  id: string
  item: string
  vendor: string
  facility: string
  requestIds: string[]
  orderedOn: string
  total: string
  delivery: 'In transit' | 'Overdue' | 'Received'
  deliveryDate: string
  handoff: 'Awaiting email' | 'Sent'
}

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.panel}>
      <header className={styles.panelHead}><h2>{title}</h2>{action}</header>
      {children}
    </section>
  )
}

function Status({ value }: { value: OrderRow['delivery'] | OrderRow['handoff'] | RequestRow['status'] }) {
  const tone = value === 'Overdue' ? 'late'
    : ['Received', 'Sent', 'Purchased'].includes(value) ? 'done'
    : ['Under review', 'Awaiting email'].includes(value) ? 'pending' : 'open'
  return <span className={styles.status} data-tone={tone}>{value}</span>
}

function Empty({ children }: { children: ReactNode }) {
  return <p className={styles.empty}>{children}</p>
}

export function RequestTable({ rows, selectItems = false, showNeededBy = true }: { rows: RequestRow[]; selectItems?: boolean; showNeededBy?: boolean }) {
  if (!rows.length) return <Empty>No requests to show.</Empty>
  return (
    <div className={styles.tableScroll}>
      <table aria-label={selectItems ? 'Requested items available for this purchase' : 'Purchase requests'}>
        <thead><tr>{selectItems && <th scope="col">Select</th>}<th scope="col">Requested item</th><th scope="col">Quantity</th><th scope="col">Facility</th>{showNeededBy && <th scope="col">Needed by</th>}<th scope="col">Status</th></tr></thead>
        <tbody>{rows.map(row => (
          <tr key={row.id}>
            {selectItems && <td><input type="checkbox" aria-label={`Select ${row.id}, ${row.item}`} /></td>}
            <td><strong>{row.item}</strong><small>{row.id} · {row.requestedBy}</small></td>
            <td>{row.quantity}</td><td>{row.facility}</td>{showNeededBy && <td>{row.neededBy}</td>}<td><Status value={row.status} /></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

export function Shipments({ rows }: { rows: OrderRow[] }) {
  if (!rows.length) return <Empty>No deliveries to show.</Empty>
  return (
    <ul className={styles.rows}>
      {rows.map(row => (
        <li key={row.id}>
          <div><strong>{row.item}</strong><small>{row.id} · {row.facility}</small></div>
          <div className={styles.alignEnd}><Status value={row.delivery} /><small>{row.delivery === 'Received' ? 'Received' : 'Expected'} {row.deliveryDate}</small></div>
        </li>
      ))}
    </ul>
  )
}

export function Register({ rows, audience }: { rows: OrderRow[]; audience: 'admin' | 'wm' | 'bk' }) {
  if (!rows.length) return <Empty>No recorded purchases to show.</Empty>
  return (
    <div className={styles.tableScroll}>
      <table aria-label="Recorded purchases">
        <thead><tr><th scope="col">Purchase</th><th scope="col">Ordered</th><th scope="col">Facility</th><th scope="col">{audience === 'wm' ? 'My request' : 'Source'}</th>{audience !== 'wm' && <th scope="col">Total</th>}<th scope="col">{audience === 'bk' ? 'BK handoff' : 'Delivery'}</th></tr></thead>
        <tbody>{rows.map(row => (
          <tr key={row.id}>
            <td><strong>{row.item}</strong><small>{row.id} · {row.vendor}</small></td>
            <td>{row.orderedOn}</td><td>{row.facility}</td><td>{row.requestIds.join(', ') || 'Direct purchase'}</td>
            {audience !== 'wm' && <td className={styles.amount}>{row.total}</td>}
            <td><Status value={audience === 'bk' ? row.handoff : row.delivery} /></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

export function Overview({ orders, requests, assignedFacilities, requestLink }: {
  orders: OrderRow[]
  requests: RequestRow[]
  assignedFacilities?: readonly string[]
  requestLink: ReactNode
}) {
  const admin = assignedFacilities === undefined
  const open = requests.filter(r => r.status !== 'Purchased')
  const incoming = orders.filter(o => o.delivery !== 'Received')
  const late = orders.filter(o => o.delivery === 'Overdue')
  const metrics = [
    { label: admin ? 'Open requests' : 'My open requests', value: open.length },
    { label: 'Awaiting delivery', value: incoming.length },
    { label: admin ? 'Overdue deliveries' : 'Received', value: admin ? late.length : orders.length - incoming.length },
  ]
  return (
    <>
      <dl className={styles.metrics}>{metrics.map(metric => (
        <div key={metric.label}><dt>{metric.label}</dt><dd>{metric.value}</dd></div>
      ))}</dl>
      <div className={styles.columns}>
        <Panel title={admin ? 'Incoming deliveries' : 'My deliveries'}><Shipments rows={admin ? incoming : orders} /></Panel>
        {admin ? (
          <Panel title="Delivery alerts">
            {late.length ? <ul className={styles.alerts}>{late.map(o => (
              <li key={o.id}><strong>{o.item}</strong><span>{o.facility} · Expected {o.deliveryDate}</span><small>{o.id} · Receipt outstanding</small></li>
            ))}</ul> : <Empty>No overdue deliveries.</Empty>}
          </Panel>
        ) : (
          <Panel title="Assigned facilities">
            <ul className={styles.rows}>{assignedFacilities.map(facility => <li key={facility}>{facility}</li>)}</ul>
          </Panel>
        )}
      </div>
      <Panel title={admin ? 'Requests to process' : 'My open requests'} action={requestLink}><RequestTable rows={open} showNeededBy={admin} /></Panel>
    </>
  )
}
