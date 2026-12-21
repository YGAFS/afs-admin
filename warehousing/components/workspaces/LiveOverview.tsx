'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { useAuth } from '@/app/providers'
import { Panel, RequestTable, type RequestRow } from './PurchaseViews'
import styles from './workspace.module.css'

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder')

type Purchase = {
  id: string
  title: string | null
  vendor_name: string | null
  location_id: string | null
  company_id: string
  created_at: string
  order_date: string | null
  expected_delivery_date: string | null
  shipping_location_text: string | null
  purchase_request_id: string | null
  cancelled_at: string | null
  delivery_completed_at: string | null
}

type Request = {
  id: string
  request_number: string
  company_id: string
  requested_by_email: string
  status: string
  item_name: string
  quantity: number | null
  unit_type: string | null
  needed_by_date: string | null
  delivery_location_id: string | null
}

type DeliveryLine = { purchase_id: string; raw_vendor_product_name: string }
type Screenshot = { purchase_id: string; storage_path: string; mime_type: string | null; file_name: string }
type Location = { id: string; name: string }

function DeliveryThumbnail({ paths, vendor }: { paths: string[]; vendor: string }) {
  const frame = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const [url, setUrl] = useState<string | null>()

  useEffect(() => {
    if (!frame.current || visible) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true)
    }, { rootMargin: '120px' })
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    let objectUrl: string | null = null
    async function load() {
      const { cropDeliveryThumbnail } = await import('@/lib/localOcr')
      for (const path of paths) {
        if (controller.signal.aborted) return
        const { data } = await supabase.storage.from('purchase-attachments')
          .download(path, {}, { signal: controller.signal })
        if (!data || controller.signal.aborted) continue
        const thumbnail = await cropDeliveryThumbnail(data, vendor, controller.signal).catch(() => null)
        if (!thumbnail || controller.signal.aborted) continue
        objectUrl = URL.createObjectURL(thumbnail)
        setUrl(objectUrl)
        return
      }
      if (!controller.signal.aborted) setUrl(null)
    }
    void load().catch(() => { if (!controller.signal.aborted) setUrl(null) })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [paths, vendor, visible])

  if (url === null) return null
  return <span ref={frame} className={styles.deliveryThumbnail} aria-hidden="true">
    {url && <img src={url} alt="" />}
  </span>
}

function dateOnly(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function displayRequestStatus(status: string) {
  const labels: Record<string, string> = {
    submitted: 'Submitted',
    under_review: 'Under review',
    more_info_requested: 'More info requested',
    approved: 'Approved',
  }
  return labels[status] ?? status.replaceAll('_', ' ').replace(/^\w/, character => character.toUpperCase())
}

function deliveryProgress(order: Purchase, today: string) {
  const start = order.order_date || order.created_at.slice(0, 10)
  const end = order.expected_delivery_date!
  const startDay = Date.parse(`${start}T00:00:00Z`)
  const endDay = Date.parse(`${end}T00:00:00Z`)
  const todayDay = Date.parse(`${today}T00:00:00Z`)
  const percent = endDay <= startDay ? (todayDay >= endDay ? 100 : 0)
    : Math.max(0, Math.min(100, Math.round(((todayDay - startDay) / (endDay - startDay)) * 100)))
  return { start, percent, overdue: end < today }
}

export default function LiveOverview({ requestLink }: { requestLink: React.ReactNode }) {
  const { user, role } = useAuth()
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [requests, setRequests] = useState<Request[]>([])
  const [lines, setLines] = useState<DeliveryLine[]>([])
  const [screenshots, setScreenshots] = useState<Screenshot[]>([])
  const [locations, setLocations] = useState<Location[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!role || role === 'none') return
    let active = true
    async function load() {
      setLoading(true)
      setError(null)
      setScreenshots([])
      const [purchaseResult, requestResult, locationResult] = await Promise.all([
        supabase.from('purchases').select('id,title,vendor_name,location_id,company_id,created_at,order_date,expected_delivery_date,shipping_location_text,purchase_request_id,cancelled_at,delivery_completed_at').order('expected_delivery_date'),
        supabase.from('purchase_requests').select('id,request_number,company_id,requested_by_email,status,item_name,quantity,unit_type,needed_by_date,delivery_location_id').order('created_at', { ascending: false }),
        supabase.from('utility_locations').select('id,name'),
      ])
      if (!active) return
      const queryError = purchaseResult.error || requestResult.error || locationResult.error
      if (queryError) {
        setError(queryError.message)
        setLoading(false)
        return
      }
      const purchaseRows = (purchaseResult.data ?? []) as Purchase[]
      const requestRows = (requestResult.data ?? []) as Request[]
      const visibleRequestIds = new Set(requestRows
        .filter(request => request.requested_by_email.toLowerCase() === user?.email?.toLowerCase())
        .map(request => request.id))
      const activeDeliveries = purchaseRows.filter(purchase => purchase.expected_delivery_date
        && !purchase.cancelled_at && !purchase.delivery_completed_at
        && (role !== 'requester' || visibleRequestIds.has(purchase.purchase_request_id ?? '')))
      const purchaseIds = activeDeliveries.map(purchase => purchase.id)
      const screenshotIds = activeDeliveries.filter(purchase => /\b(?:amazon|costco|uline)\b/i.test(purchase.vendor_name ?? ''))
        .map(purchase => purchase.id)
      if (screenshotIds.length) {
        void supabase.from('purchase_attachments').select('purchase_id,storage_path,mime_type,file_name')
          .in('purchase_id', screenshotIds).order('created_at')
          .then(({ data }) => { if (active) setScreenshots(data ?? []) })
      }
      const lineResult = purchaseIds.length
        ? await supabase.from('purchase_lines').select('purchase_id,raw_vendor_product_name').in('purchase_id', purchaseIds)
        : { data: [], error: null }
      if (!active) return
      if (lineResult.error) {
        setError(lineResult.error.message)
        setLoading(false)
        return
      }
      setPurchases(purchaseRows)
      setRequests(requestRows)
      setLocations((locationResult.data ?? []) as Location[])
      setLines((lineResult.data ?? []) as DeliveryLine[])
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [role, user?.email])

  const today = dateOnly(new Date())
  const isAdmin = role === 'admin'
  const isRequester = role === 'requester'
  const myRequests = useMemo(() => role === 'requester'
    ? requests.filter(request => request.requested_by_email.toLowerCase() === user?.email?.toLowerCase())
    : requests, [requests, role, user?.email])
  const openRequests = myRequests.filter(request => ['submitted', 'under_review', 'more_info_requested', 'approved'].includes(request.status))
  const myRequestIds = new Set(myRequests.map(request => request.id))
  const deliveries = purchases.filter(purchase =>
    purchase.expected_delivery_date &&
    !purchase.cancelled_at &&
    !purchase.delivery_completed_at &&
    (role !== 'requester' || (!!purchase.purchase_request_id && myRequestIds.has(purchase.purchase_request_id)))
  ).sort((a, b) => (a.expected_delivery_date ?? '').localeCompare(b.expected_delivery_date ?? ''))
  const overdue = deliveries.filter(purchase => (purchase.expected_delivery_date ?? '') < today)
  const inTransit = deliveries.length - overdue.length
  const locationNameById = new Map(locations.map(location => [location.id, location.name]))
  const firstProductByPurchase = new Map<string, string>()
  for (const line of lines) {
    if (line.raw_vendor_product_name.trim() && !firstProductByPurchase.has(line.purchase_id)) {
      firstProductByPurchase.set(line.purchase_id, line.raw_vendor_product_name.trim())
    }
  }
  const pathsByPurchase = useMemo(() => {
    const paths = new Map<string, string[]>()
    for (const file of screenshots) {
      if (!file.mime_type?.startsWith('image/') && !/\.(?:png|jpe?g|webp|bmp)$/i.test(file.file_name)) continue
      const existing = paths.get(file.purchase_id) ?? []
      existing.push(file.storage_path)
      paths.set(file.purchase_id, existing)
    }
    return paths
  }, [screenshots])
  const requestById = new Map(myRequests.map(request => [request.id, request]))
  function deliveryTitle(purchase: Purchase) {
    return purchase.title?.trim() || firstProductByPurchase.get(purchase.id)
      || requestById.get(purchase.purchase_request_id ?? '')?.item_name.trim() || 'Purchase'
  }
  function deliveryDetails(purchase: Purchase) {
    const request = requestById.get(purchase.purchase_request_id ?? '')
    const location = locationNameById.get(purchase.location_id ?? '') || purchase.shipping_location_text?.trim()
      || locationNameById.get(request?.delivery_location_id ?? '')
    return [purchase.company_id.toUpperCase(), location || 'Location not set', purchase.vendor_name?.trim() || 'Vendor not set']
      .join(' / ')
  }
  const requestRows: RequestRow[] = openRequests.map(request => ({
    id: request.request_number,
    item: request.item_name,
    quantity: [request.quantity, request.unit_type].filter(Boolean).join(' ') || '—',
    facility: `${request.company_id.toUpperCase()} · ${locationNameById.get(request.delivery_location_id ?? '') || 'Facility not set'}`,
    requesterId: request.id,
    requestedBy: request.requested_by_email,
    neededBy: request.needed_by_date || '—',
    status: displayRequestStatus(request.status) as RequestRow['status'],
  }))

  if (!role || role === 'none') return null
  if (loading) return <p className={styles.empty}>Loading overview...</p>
  if (error) return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">Could not load overview: {error}</p>

  const metricRows = isAdmin ? [
    { label: 'Unprocessed purchase requests', value: openRequests.length },
    { label: 'In transit', value: inTransit },
    { label: 'Overdue deliveries', value: overdue.length },
  ] : [
    { label: isRequester ? 'My open requests' : 'Unprocessed purchase requests', value: openRequests.length },
    { label: 'In transit', value: inTransit },
    { label: 'Overdue deliveries', value: overdue.length },
  ]

  return <>
    <dl className={styles.metrics}>{metricRows.map(metric => (
      <div key={metric.label}><dt>{metric.label}</dt><dd>{metric.value}</dd></div>
    ))}</dl>
    <div className={styles.columns}>
      <Panel title={isRequester ? 'My incoming deliveries' : 'Incoming deliveries'}>
        {deliveries.length ? <ul className={styles.deliveryList}>{deliveries.map(purchase => {
          const progress = deliveryProgress(purchase, today)
          const title = deliveryTitle(purchase)
          const paths = pathsByPurchase.get(purchase.id)
          return <li key={purchase.id}>
            <div className={styles.deliveryHead}>
              {paths && purchase.vendor_name && <DeliveryThumbnail paths={paths} vendor={purchase.vendor_name} />}
              <div className={styles.deliveryIdentity}>
                <strong title={title}>{title}</strong>
                <small>{deliveryDetails(purchase)}</small>
              </div>
              <span className={progress.overdue ? styles.deliveryOverdue : styles.deliveryTransit}>{progress.overdue ? 'Overdue' : 'In transit'}</span>
            </div>
            <div className={styles.timeline} role="img" aria-label={`Delivery timeline from ${progress.start} to ${purchase.expected_delivery_date}, ${progress.percent}% elapsed`}>
              <div className={`${styles.timelineFill} ${progress.overdue ? styles.timelineLate : ''}`} style={{ width: `${progress.percent}%` }} />
              <span className={styles.timelineToday} style={{ left: `${progress.percent}%` }} />
            </div>
            <dl className={styles.timelineLabels}>
              {[
                { label: 'Ordered', date: progress.start },
                { label: 'Today', date: today },
                { label: 'Expected', date: purchase.expected_delivery_date },
              ].map(({ label, date }) => <div key={label}>
                <dt>{label}</dt><dd><time dateTime={date ?? undefined}>{date}</time></dd>
              </div>)}
            </dl>
          </li>
        })}</ul> : <p className={styles.empty}>No deliveries are currently in transit.</p>}
      </Panel>
      <Panel title="Delivery alerts">
        {overdue.length ? <ul className={styles.alerts}>{overdue.map(purchase => (
          <li key={purchase.id}>
            <strong>{deliveryTitle(purchase)}</strong>
            <small>{deliveryDetails(purchase)}</small>
            <span>Expected {purchase.expected_delivery_date}</span>
          </li>
        ))}</ul> : <p className={styles.empty}>No overdue deliveries.</p>}
      </Panel>
    </div>
    <Panel title={isRequester ? 'My open requests' : 'Requests to process'} action={requestLink}>
      <RequestTable rows={requestRows} showNeededBy />
    </Panel>
  </>
}
