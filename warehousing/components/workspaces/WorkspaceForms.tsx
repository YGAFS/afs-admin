import { Panel, RequestTable, type RequestRow } from './PurchaseViews'
import styles from './workspace.module.css'

export function RecordPurchase({ requests, direct, facilities, sourceNavigation }: {
  requests: RequestRow[]
  direct: boolean
  facilities: string[]
  sourceNavigation: React.ReactNode
}) {
  return (
    <>
      <Panel title="Purchase source" action={sourceNavigation}>
        {direct ? (
          <div className={styles.fields}>
            <label>Item description<input placeholder="e.g. Safety vests" /></label>
            <label>Quantity<input type="number" min="1" placeholder="1" /></label>
          </div>
        ) : <RequestTable rows={requests} selectItems />}
      </Panel>
      <Panel title="Purchase details">
        <div className={styles.fields}>
          <label>Vendor<input placeholder="Vendor name" /></label>
          <label>Order number<input placeholder="Vendor reference" /></label>
          <label>Delivery facility<select defaultValue=""><option value="" disabled>Choose facility</option>{facilities.map(f => <option key={f}>{f}</option>)}</select></label>
          <label>Order date<input type="date" /></label>
          <label>Expected delivery<input type="date" /></label>
          <label>Currency<select defaultValue="CAD"><option>CAD</option><option>USD</option></select></label>
          <label>Total<input type="number" min="0" step="0.01" placeholder="0.00" /></label>
        </div>
      </Panel>
      <Panel title="Bookkeeping handoff">
        <div className={styles.footer}><span>Recipient from bookkeeping settings</span><div className={styles.switcher}><button disabled>Record purchase</button><button disabled>Email BK</button></div></div>
      </Panel>
    </>
  )
}

export function FacilityAccess({ facilities, manager }: {
  facilities: Record<string, string[]>
  manager: { name: string; facilities: string[] }
}) {
  return (
    <Panel title="Company and facility access">
      <div className={styles.profile}><strong>{manager.name}</strong><span>Warehouse Manager · W.M</span></div>
      <div className={styles.facilities}>{Object.entries(facilities).map(([company, locations]) => (
        <fieldset key={company}><legend>{company}</legend>{locations.map(location => (
          <label key={location}><input type="checkbox" defaultChecked={manager.facilities.includes(`${company} · ${location}`)} />{location}</label>
        ))}</fieldset>
      ))}</div>
      <div className={styles.footer}><span>Purchase request permissions</span><button disabled>Save assignment</button></div>
    </Panel>
  )
}
