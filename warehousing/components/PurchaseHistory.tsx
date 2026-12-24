'use client'

import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import Link from 'next/link'
import { createClient } from '@supabase/supabase-js'
import PurchaseItemPreview from './PurchaseItemPreview'
import { isScreenshot, supportsDeliveryThumbnail } from '@/lib/loadDeliveryThumbnail'
import { isOrderStatusLink, readOrderStatusUrl } from '@/lib/orderStatusUrl'
import { useAuth } from '@/app/providers'
import { sendGraphMail, sendPendingMailAfterRedirect } from '@/lib/graphMail'

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder')

type PurchaseRow = {
  id: string
  purchase_number: string
  title: string | null
  notes: string | null
  company_id: string
  vendor_name: string | null
  order_date: string | null
  expected_delivery_date: string | null
  order_number: string | null
  created_at: string
  created_by_user_id: string
  created_by_email: string
  card_last4_snapshot: string | null
  cancelled_at: string | null
  cancelled_by_user_id: string | null
  total: number | null
  currency: string
  purchase_request_id: string | null
  requester_email: string | null
  delivery_completed_at: string | null
  delivery_completed_by_user_id: string | null
  shipping_location_text?: string | null
  description?: string | null
  subtotal?: number | null
  tax?: number | null
  shipping?: number | null
  status?: string
  category_id?: string | null
  location_id?: string | null
  payment_method_id?: string | null
  item_names: string[]
  screenshot_paths: string[]
  order_status_url: string | null
  search_text: string
}

type SortKey = 'item-asc' | 'created-desc' | 'created-asc' | 'order-desc' | 'order-asc'
type CompanyFilter = 'all' | 'afs' | 'tnt' | 'zfs'
type NotificationMark = { sentAt: string; manually: boolean }
type PurchaseContextMenu = { purchaseId: string; x: number; y: number }
type PendingBookkeeperAttempt = { purchaseId: string; recipient: string; subject: string; body: string; idempotencyKey: string; attemptedAt: string }

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: 'item-asc', label: 'Item name (A–Z)' },
  { value: 'created-desc', label: 'Recently registered' },
  { value: 'created-asc', label: 'Oldest registered' },
  { value: 'order-desc', label: 'Purchase date (newest)' },
  { value: 'order-asc', label: 'Purchase date (oldest)' },
]

const DEFAULT_SORT: SortKey = 'item-asc'

function isSortKey(value: string | null): value is SortKey {
  return SORT_OPTIONS.some(option => option.value === value)
}

function addSearchValue(values: string[], value: unknown) {
  if (typeof value === 'number') {
    values.push(String(value), value.toFixed(2))
  } else if (typeof value === 'string' && value.trim()) {
    values.push(value.trim())
  }
}

function localDateString(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export default function PurchaseHistory() {
  const { user, role } = useAuth()
  const [rows, setRows] = useState<PurchaseRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortKey>(DEFAULT_SORT)
  const [companyFilter, setCompanyFilter] = useState<CompanyFilter>('all')
  const [advancedSearchOpen, setAdvancedSearchOpen] = useState(false)
  const [orderDateFrom, setOrderDateFrom] = useState('')
  const [orderDateTo, setOrderDateTo] = useState('')
  const [vendorFilter, setVendorFilter] = useState('')
  const [preferenceLoaded, setPreferenceLoaded] = useState(false)
  const [bookkeepingEmail, setBookkeepingEmail] = useState('')
  const [notificationMarks, setNotificationMarks] = useState<Record<string, NotificationMark>>({})
  const [reportedPurchaseIds, setReportedPurchaseIds] = useState<Set<string>>(new Set())
  const [sendingPurchaseId, setSendingPurchaseId] = useState<string | null>(null)
  const [cancellingPurchaseId, setCancellingPurchaseId] = useState<string | null>(null)
  const [completingDeliveryId, setCompletingDeliveryId] = useState<string | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<PurchaseContextMenu | null>(null)
  const canRecord = role === 'admin' || role === 'bookkeeping'
  const [ledger, setLedger] = useState<Set<string> | null>(null)
  const [ledgerBusy, setLedgerBusy] = useState(false)
  const [ledgerError, setLedgerError] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!canRecord || !user?.id) return
    let active = true
    setLedger(null)
    setLedgerError(false)
    async function loadLedger() {
      const response = await ledgerRequest()
      const ids: string[] = await response.json()
      if (active) setLedger(new Set(ids))
    }
    loadLedger().catch(() => { if (active) setLedgerError(true) })
    return () => { active = false }
  }, [canRecord, user?.id, retry])

  async function toggleLedger(id: string) {
    if (!ledger || ledgerBusy || !canRecord) return
    setContextMenu(null)
    setLedgerBusy(true)
    setActionMessage('')
    const recorded = !ledger.has(id)
    try {
      await ledgerRequest({ id, recorded })
      const next = new Set(ledger)
      if (recorded) next.add(id)
      else next.delete(id)
      setLedger(next)
      setActionMessage(recorded ? 'Marked as recorded in ledger.' : 'Ledger check removed.')
    } catch {
      setActionMessage('Could not confirm the change. Reloading ledger status.')
      setRetry(value => value + 1)
    } finally {
      setLedgerBusy(false)
    }
  }

  const canCancelPurchases = role === 'admin' || role === 'purchasing' || role === 'bookkeeping'
  const notificationStorageKey = user?.id ? `warehousing:bookkeeper-notified:${user.id}` : null

  function saveNotificationMark(purchaseId: string, manually: boolean) {
    if (!notificationStorageKey) return
    let current: Record<string, NotificationMark> = {}
    try { current = JSON.parse(localStorage.getItem(notificationStorageKey) ?? '{}') as Record<string, NotificationMark> } catch {}
    const next = { ...current, [purchaseId]: { sentAt: new Date().toISOString(), manually } }
    setNotificationMarks(state => ({ ...state, ...next }))
    localStorage.setItem(notificationStorageKey, JSON.stringify(next))
  }

  function clearNotificationMark(purchaseId: string) {
    if (!notificationStorageKey) return
    let next: Record<string, NotificationMark> = {}
    try { next = JSON.parse(localStorage.getItem(notificationStorageKey) ?? '{}') as Record<string, NotificationMark> } catch {}
    delete next[purchaseId]
    setNotificationMarks(next)
    localStorage.setItem(notificationStorageKey, JSON.stringify(next))
  }

  async function recordBookkeeperAttempt(attempt: PendingBookkeeperAttempt, createdBy: string) {
    const { error } = await supabase.from('purchase_email_attempts').insert({
      purchase_id: attempt.purchaseId,
      idempotency_key: attempt.idempotencyKey,
      recipient: attempt.recipient,
      subject: attempt.subject,
      body: attempt.body,
      attempted_at: attempt.attemptedAt,
      accepted_at: attempt.attemptedAt,
      status: 'accepted_by_graph',
      created_by: createdBy,
    })
    if (error) {
      setActionMessage(`Report email was sent, but its status could not be saved: ${error.message}`)
      return false
    }
    await supabase.from('purchases').update({ status: 'accepted_by_graph', accepted_by_graph_at: attempt.attemptedAt }).eq('id', attempt.purchaseId)
    setReportedPurchaseIds(current => new Set(current).add(attempt.purchaseId))
    return true
  }

  useEffect(() => {
    supabase.from('warehousing_settings').select('value').eq('key', 'bookkeeping_email').maybeSingle()
      .then(({ data }) => setBookkeepingEmail(data?.value?.trim() ?? ''))
  }, [])

  useEffect(() => {
    if (!notificationStorageKey) return
    try {
      const saved = JSON.parse(localStorage.getItem(notificationStorageKey) ?? '{}') as Record<string, NotificationMark>
      setNotificationMarks(saved && typeof saved === 'object' ? saved : {})
    } catch {
      setNotificationMarks({})
    }
  }, [notificationStorageKey])

  useEffect(() => {
    if (!user?.id) return
    const pendingKey = 'warehousing:pending-bookkeeper-attempt'
    const pendingJson = sessionStorage.getItem(pendingKey)
    if (!pendingJson) return
    let pendingAttempt: PendingBookkeeperAttempt
    try { pendingAttempt = JSON.parse(pendingJson) as PendingBookkeeperAttempt } catch {
      sessionStorage.removeItem(pendingKey)
      return
    }
    let active = true
    void sendPendingMailAfterRedirect().then(async result => {
      if (!active) return
      sessionStorage.removeItem(pendingKey)
      if (result.sent) {
        await recordBookkeeperAttempt(pendingAttempt, user.id)
        saveNotificationMark(pendingAttempt.purchaseId, false)
        setActionMessage('Purchase report sent to Bookkeeping.')
      } else if (result.error) {
        setActionMessage(`Email was not sent: ${result.error}`)
      }
    })
    return () => { active = false }
  }, [user?.id, notificationStorageKey])

  async function emailBookkeeper(row: PurchaseRow) {
    if (!user?.id || row.created_by_user_id !== user.id) return
    if (!bookkeepingEmail) {
      setActionMessage('Bookkeeping email is not configured. Set it on the Admin page.')
      return
    }
    setActionMessage(null)
    setSendingPurchaseId(row.id)
    try {
      const subject = `[Purchase Notification] ${row.title || row.vendor_name || row.purchase_number}`
      const body = [
        'A purchase was recorded.',
        '',
        `Purchase: ${row.purchase_number}`,
        `Title: ${row.title || '-'}`,
        `Company: ${row.company_id.toUpperCase()}`,
        `Vendor: ${row.vendor_name || '-'}`,
        `Purchase date: ${row.order_date || '-'}`,
        `Delivery date: ${row.expected_delivery_date || '-'}`,
        `Total: ${row.total == null ? '-' : `${row.currency} ${Number(row.total).toFixed(2)}`}`,
        '',
        `Open purchase: ${window.location.origin}/purchases/${row.id}`,
      ].join('\n')
      const attempt: PendingBookkeeperAttempt = {
        purchaseId: row.id,
        recipient: bookkeepingEmail,
        subject,
        body,
        idempotencyKey: `purchase-history:${crypto.randomUUID()}`,
        attemptedAt: new Date().toISOString(),
      }
      sessionStorage.setItem('warehousing:pending-bookkeeper-attempt', JSON.stringify(attempt))
      await sendGraphMail({ to: bookkeepingEmail, subject, body })
      sessionStorage.removeItem('warehousing:pending-bookkeeper-attempt')
      await recordBookkeeperAttempt(attempt, user.id)
      saveNotificationMark(row.id, false)
      setActionMessage('Purchase report sent to Bookkeeping.')
    } catch (caught) {
      sessionStorage.removeItem('warehousing:pending-bookkeeper-attempt')
      setActionMessage(caught instanceof Error ? caught.message : 'Could not send the purchase notification.')
    } finally {
      setSendingPurchaseId(null)
    }
  }

  async function cancelPurchase(row: PurchaseRow) {
    if (!user?.id || !canCancelPurchases || row.created_by_user_id !== user.id || row.cancelled_at || row.delivery_completed_at) return
    const title = row.title || row.vendor_name || 'this purchase'
    if (!window.confirm(`Has “${title}” and its payment already been cancelled outside this app? Confirming records the cancellation here; it will not contact the vendor or reverse the card charge.`)) return

    setCancellingPurchaseId(row.id)
    setActionMessage(null)
    const cancelledAt = new Date().toISOString()
    try {
      const { data, error } = await supabase.from('purchases').update({
        cancelled_at: cancelledAt,
        cancelled_by_user_id: user.id,
      }).eq('id', row.id)
        .eq('created_by_user_id', user.id)
        .is('cancelled_at', null)
        .is('delivery_completed_at', null)
        .select('id').maybeSingle()
      if (error) {
        setActionMessage(`Could not mark the purchase as cancelled: ${error.message}`)
      } else if (!data) {
        setActionMessage('Purchase could not be cancelled. Refresh the history to check its current status.')
      } else {
        setRows(current => current.map(item => item.id === row.id ? { ...item, cancelled_at: cancelledAt, cancelled_by_user_id: user.id } : item))
        setActionMessage('Purchase and payment cancellation recorded.')
      }
    } catch (caught) {
      setActionMessage(caught instanceof Error ? caught.message : 'Could not mark the purchase as cancelled.')
    } finally {
      setCancellingPurchaseId(null)
    }
  }

  function canMarkDelivered(row: PurchaseRow) {
    if (!user?.id || !role) return false
    if (role === 'admin' || row.created_by_user_id === user.id) return true
    return role === 'requester' && !!user.email && row.requester_email?.toLowerCase() === user.email.toLowerCase()
  }

  async function markDelivered(row: PurchaseRow) {
    if (!user?.id || !canMarkDelivered(row) || row.cancelled_at || row.delivery_completed_at) return
    if (!window.confirm(`Mark “${row.title || row.purchase_number}” as delivered?`)) return
    setCompletingDeliveryId(row.id)
    setActionMessage(null)
    const completedAt = new Date().toISOString()
    try {
      const { error } = await supabase.from('purchases').update({
        delivery_completed_at: completedAt,
        delivery_completed_by_user_id: user.id,
      }).eq('id', row.id)
      if (error) {
        setActionMessage(`Could not mark delivery as complete: ${error.message}`)
      } else {
        setRows(current => current.map(item => item.id === row.id ? { ...item, delivery_completed_at: completedAt, delivery_completed_by_user_id: user.id } : item))
        if (row.purchase_request_id) {
          const { error: requestError } = await supabase.from('purchase_requests').update({ actual_delivery_date: localDateString(new Date()) }).eq('id', row.purchase_request_id)
          setActionMessage(requestError ? 'Delivered status saved; the linked request delivery date could not be updated.' : 'Delivery marked complete.')
        } else {
          setActionMessage('Delivery marked complete.')
        }
      }
    } catch (caught) {
      setActionMessage(caught instanceof Error ? caught.message : 'Could not mark delivery as complete.')
    } finally {
      setCompletingDeliveryId(null)
    }
  }

  async function setDeliveryCompletionDate(row: PurchaseRow, date: string) {
    if (!user?.id || !canMarkDelivered(row) || row.cancelled_at) return
    if (!date) {
      setActionMessage('Choose a delivery completion date.')
      return
    }
    const [year, month, day] = date.split('-').map(Number)
    const completedAt = new Date(year, month - 1, day, 12).toISOString()
    setCompletingDeliveryId(row.id)
    setActionMessage(null)
    try {
      const { error } = await supabase.from('purchases').update({
        delivery_completed_at: completedAt,
        delivery_completed_by_user_id: user.id,
      }).eq('id', row.id)
      if (error) {
        setActionMessage(`Could not save delivery completion date: ${error.message}`)
        return
      }
      setRows(current => current.map(item => item.id === row.id ? { ...item, delivery_completed_at: completedAt, delivery_completed_by_user_id: user.id } : item))
      if (row.purchase_request_id) {
        const { error: requestError } = await supabase.from('purchase_requests').update({ actual_delivery_date: date }).eq('id', row.purchase_request_id)
        setActionMessage(requestError ? 'Delivery date saved; the linked request date could not be updated.' : `Delivery completion date saved: ${date}.`)
      } else {
        setActionMessage(`Delivery completion date saved: ${date}.`)
      }
      setContextMenu(null)
    } catch (caught) {
      setActionMessage(caught instanceof Error ? caught.message : 'Could not save delivery completion date.')
    } finally {
      setCompletingDeliveryId(null)
    }
  }

  function handlePurchaseContextMenu(event: MouseEvent<HTMLTableRowElement>, row: PurchaseRow) {
    if (!canRecord && !row.order_status_url && (!user?.id || (row.created_by_user_id !== user.id && !canMarkDelivered(row)))) return
    event.preventDefault()
    setContextMenu({ purchaseId: row.id, x: Math.max(8, Math.min(event.clientX, window.innerWidth - 280)), y: Math.max(8, Math.min(event.clientY, window.innerHeight - 310)) })
  }

  useEffect(() => {
    if (!user?.id) return
    const key = `warehousing:purchase-history-sort:${user.id}`
    const saved = localStorage.getItem(key)
    if (saved && isSortKey(saved)) setSort(saved)
    const savedCompany = localStorage.getItem(`warehousing:purchase-history-company:${user.id}`)
    if (savedCompany === 'all' || savedCompany === 'afs' || savedCompany === 'tnt' || savedCompany === 'zfs') setCompanyFilter(savedCompany)
    setPreferenceLoaded(true)
  }, [user?.id])

  useEffect(() => {
    if (!user?.id || !preferenceLoaded) return
    localStorage.setItem(`warehousing:purchase-history-sort:${user.id}`, sort)
  }, [preferenceLoaded, sort, user?.id])

  useEffect(() => {
    if (!user?.id || !preferenceLoaded) return
    localStorage.setItem(`warehousing:purchase-history-company:${user.id}`, companyFilter)
  }, [companyFilter, preferenceLoaded, user?.id])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setLoadError(null)
      if (!role || role === 'none') {
        setRows([])
        setLoading(false)
        return
      }

      let ownRequestIds: string[] = []
      if (role === 'requester') {
        if (!user?.email) {
          setRows([])
          setLoading(false)
          return
        }
        const { data: ownRequests, error: ownRequestsError } = await supabase.from('purchase_requests').select('id').eq('requested_by_email', user.email)
        if (!active) return
        if (ownRequestsError) {
          setLoadError(ownRequestsError.message)
          setRows([])
          setLoading(false)
          return
        }
        ownRequestIds = (ownRequests ?? []).map(request => request.id)
        if (!ownRequestIds.length) {
          setRows([])
          setLoading(false)
          return
        }
      }

      let purchases: PurchaseRow[] | null = null
      let purchaseError: { message: string } | null = null
      if (role === 'requester') {
        const result = await supabase.from('purchases')
          .select('id,purchase_number,title,company_id,vendor_name,order_date,expected_delivery_date,created_at,created_by_user_id,purchase_request_id,shipping_location_text,cancelled_at,delivery_completed_at,delivery_completed_by_user_id')
          .in('purchase_request_id', ownRequestIds)
          .order('created_at', { ascending: false })
        purchases = result.data as unknown as PurchaseRow[] | null
        purchaseError = result.error
      } else {
        const result = await supabase.from('purchases')
          .select('id,purchase_number,title,notes,company_id,vendor_name,order_date,expected_delivery_date,order_number,created_at,created_by_user_id,created_by_email,card_last4_snapshot,cancelled_at,cancelled_by_user_id,delivery_completed_at,delivery_completed_by_user_id,total,currency,purchase_request_id,shipping_location_text,description,subtotal,tax,shipping,status,category_id,location_id,payment_method_id')
          .order('created_at', { ascending: false })
        purchases = result.data as unknown as PurchaseRow[] | null
        purchaseError = result.error
      }

      if (!active) return
      if (purchaseError) {
        setLoadError(purchaseError.message)
        setRows([])
        setLoading(false)
        return
      }

      const purchaseRows = purchases ?? []
      const ids = purchaseRows.map(row => row.id)
      const requestIds = [...new Set(purchaseRows.map(row => row.purchase_request_id).filter((id): id is string => !!id))]
      let linesData: Array<{ purchase_id: string; raw_vendor_product_name: string; vendor_sku?: string | null; product_url?: string | null; quantity?: number | null; unit_price?: number | null; line_subtotal?: number | null; item_id?: string | null }> = []
      let linesError: { message: string } | null = null
      if (ids.length && role === 'requester') {
        const result = await supabase.from('purchase_lines').select('purchase_id,raw_vendor_product_name').in('purchase_id', ids)
        linesData = result.data as unknown as typeof linesData ?? []
        linesError = result.error
      } else if (ids.length) {
        const result = await supabase.from('purchase_lines').select('purchase_id,raw_vendor_product_name,vendor_sku,product_url,quantity,unit_price,line_subtotal,item_id').in('purchase_id', ids)
        linesData = result.data as unknown as typeof linesData ?? []
        linesError = result.error
      }
      const files = supabase.from('purchase_attachments').select('purchase_id,file_name,attachment_type,mime_type,storage_path')
        .in('purchase_id', ids).order('created_at')
      const [attachmentsResult, emailAttemptsResult, requestOwnersResult, methodsResult, categoriesResult, locationsResult, itemsResult] = await Promise.all([
        ids.length ? (role === 'requester' ? files.or('mime_type.eq.text/uri-list,mime_type.like.image/*') : files)
          : Promise.resolve({ data: [], error: null }),
        ids.length && role !== 'requester' ? supabase.from('purchase_email_attempts').select('purchase_id,status,accepted_at').in('purchase_id', ids) : Promise.resolve({ data: [], error: null }),
        requestIds.length ? supabase.from('purchase_requests').select('id,requested_by_email').in('id', requestIds) : Promise.resolve({ data: [], error: null }),
        role !== 'requester' ? supabase.from('payment_methods').select('id,label,notes') : Promise.resolve({ data: [], error: null }),
        role !== 'requester' ? supabase.from('purchase_categories').select('id,name') : Promise.resolve({ data: [], error: null }),
        role !== 'requester' ? supabase.from('utility_locations').select('id,name,region,city,address') : Promise.resolve({ data: [], error: null }),
        role !== 'requester' ? supabase.from('items').select('id,name,description') : Promise.resolve({ data: [], error: null }),
      ])

      if (!active) return
      setReportedPurchaseIds(new Set((emailAttemptsResult.data ?? []).filter(attempt => attempt.status === 'accepted_by_graph' && attempt.accepted_at).map(attempt => attempt.purchase_id)))
      const relatedDataError = linesError || attachmentsResult.error || requestOwnersResult.error
      if (relatedDataError) {
        setLoadError(relatedDataError.message)
        setRows([])
        setLoading(false)
        return
      }

      const namesByPurchase = new Map<string, string[]>()
      const searchByPurchase = new Map<string, string[]>()
      const requesterEmailByRequest = new Map((requestOwnersResult.data ?? []).map(request => [request.id, request.requested_by_email]))
      const itemNamesById = new Map((itemsResult.data ?? []).map(item => [item.id, [item.name, item.description].filter(Boolean).join(' ')]))
      for (const line of linesData) {
        const name = line.raw_vendor_product_name?.trim()
        if (name) {
          const names = namesByPurchase.get(line.purchase_id) ?? []
          names.push(name)
          namesByPurchase.set(line.purchase_id, names)
        }
        const values = searchByPurchase.get(line.purchase_id) ?? []
        for (const value of [line.raw_vendor_product_name, line.vendor_sku, line.product_url, line.quantity, line.unit_price, line.line_subtotal, line.item_id, line.item_id ? itemNamesById.get(line.item_id) : null]) addSearchValue(values, value)
        searchByPurchase.set(line.purchase_id, values)
      }

      const attachmentsByPurchase = new Map<string, string[]>()
      const screenshotsByPurchase = new Map<string, string[]>()
      const orderLinksByPurchase = new Map<string, string>()
      for (const file of attachmentsResult.data ?? []) {
        if (isOrderStatusLink(file, file.purchase_id)) {
          const url = readOrderStatusUrl(file, file.purchase_id)
          if (url) orderLinksByPurchase.set(file.purchase_id, url)
          continue
        }
        if (isScreenshot(file)) {
          const paths = screenshotsByPurchase.get(file.purchase_id) ?? []
          paths.push(file.storage_path)
          screenshotsByPurchase.set(file.purchase_id, paths)
        }
        if (role === 'requester') continue
        const values = attachmentsByPurchase.get(file.purchase_id) ?? []
        addSearchValue(values, file.file_name)
        addSearchValue(values, file.attachment_type)
        attachmentsByPurchase.set(file.purchase_id, values)
      }
      const labelsById = new Map<string, string>()
      for (const method of methodsResult.data ?? []) labelsById.set(method.id, [method.label, method.notes].filter(Boolean).join(' '))
      for (const category of categoriesResult.data ?? []) labelsById.set(category.id, category.name || '')
      for (const location of locationsResult.data ?? []) labelsById.set(location.id, [location.name, location.region, location.city, location.address].filter(Boolean).join(' '))

      setRows(purchaseRows.map(row => {
        const values: string[] = []
        for (const value of [row.id, row.purchase_number, row.title, row.notes, row.company_id, row.vendor_name, row.order_date, row.expected_delivery_date, row.order_number, row.created_at, row.created_by_email, row.card_last4_snapshot, row.total, row.currency, row.purchase_request_id, row.shipping_location_text, row.description, row.subtotal, row.tax, row.shipping, row.status, row.category_id, row.location_id, row.payment_method_id]) addSearchValue(values, value)
        for (const id of [row.category_id, row.location_id, row.payment_method_id]) if (id) addSearchValue(values, labelsById.get(id))
        values.push(...(searchByPurchase.get(row.id) ?? []), ...(attachmentsByPurchase.get(row.id) ?? []))
        return {
          ...row,
          requester_email: row.purchase_request_id ? requesterEmailByRequest.get(row.purchase_request_id) ?? null : null,
          item_names: namesByPurchase.get(row.id) ?? [],
          screenshot_paths: screenshotsByPurchase.get(row.id) ?? [],
          order_status_url: orderLinksByPurchase.get(row.id) ?? null,
          search_text: values.join(' ').toLocaleLowerCase(),
        }
      }) as PurchaseRow[])
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [role, user?.email])

  const visibleRows = useMemo(() => {
    const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
    const filtered = rows.filter(row =>
      (companyFilter === 'all' || row.company_id === companyFilter) &&
      (!orderDateFrom || (!!row.order_date && row.order_date >= orderDateFrom)) &&
      (!orderDateTo || (!!row.order_date && row.order_date <= orderDateTo)) &&
      (!vendorFilter || row.vendor_name?.toLocaleLowerCase().includes(vendorFilter.trim().toLocaleLowerCase())) &&
      terms.every(term => row.search_text.includes(term))
    )

    return filtered.sort((a, b) => {
      if (sort === 'item-asc') {
        const itemCompare = (a.title || a.item_names[0] || '').localeCompare(b.title || b.item_names[0] || '', undefined, { sensitivity: 'base' })
        return itemCompare || b.created_at.localeCompare(a.created_at)
      }
      if (sort === 'created-desc') return b.created_at.localeCompare(a.created_at)
      if (sort === 'created-asc') return a.created_at.localeCompare(b.created_at)
      const purchaseDateCompare = (a.order_date ?? '').localeCompare(b.order_date ?? '')
      if (sort === 'order-desc') return purchaseDateCompare ? -purchaseDateCompare : b.created_at.localeCompare(a.created_at)
      return purchaseDateCompare || b.created_at.localeCompare(a.created_at)
    })
  }, [companyFilter, orderDateFrom, orderDateTo, rows, search, sort, vendorFilter])
  const today = localDateString(new Date())
  const vendorOptions = useMemo(() => [...new Set(rows.map(row => row.vendor_name?.trim()).filter((vendor): vendor is string => !!vendor))].sort((a, b) => a.localeCompare(b)), [rows])
  const advancedFilterCount = [companyFilter !== 'all', !!orderDateFrom, !!orderDateTo, !!vendorFilter].filter(Boolean).length

  return <div className="space-y-3">
    <div className="flex gap-2 border-b border-line-soft" role="tablist" aria-label="Filter purchases by company">
      {([['all', 'All'], ['afs', 'AFS'], ['tnt', 'TNT'], ['zfs', 'ZFS']] as Array<[CompanyFilter, string]>).map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={companyFilter === value} onClick={() => setCompanyFilter(value)} className={`rounded-t-lg border-b-2 px-4 py-2 text-sm font-semibold ${companyFilter === value ? 'border-ink text-ink' : 'border-transparent text-ink-muted hover:text-ink'}`}>{label}</button>)}
    </div>
    <div className="flex flex-col gap-3 rounded-xl border border-line-soft bg-white p-4 md:flex-row">
      <label className="min-w-0 flex-1">
        <span className="sr-only">Search purchases</span>
        <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search purchases, items, prices, requester..." className="w-full rounded-lg border border-line px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ink/20" />
      </label>
      <label className="flex items-center gap-2 text-sm text-ink-muted md:shrink-0">
        <span className="shrink-0">Sort by</span>
        <select value={sort} onChange={event => setSort(event.target.value as SortKey)} className="rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ink/20">
          {SORT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <button type="button" onClick={() => setAdvancedSearchOpen(open => !open)} aria-expanded={advancedSearchOpen} aria-controls="purchase-advanced-search" className="rounded-lg border border-line px-3 py-2 text-sm font-medium text-ink hover:bg-pill md:shrink-0">
        {advancedSearchOpen ? 'Hide filters' : 'Advanced search'}{advancedFilterCount ? ` · ${advancedFilterCount}` : ''}
      </button>
    </div>
    {advancedSearchOpen && <div id="purchase-advanced-search" className="grid gap-3 rounded-xl border border-line-soft bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="grid gap-1 text-xs font-semibold text-ink-muted"><span>Company</span>
        <select value={companyFilter} onChange={event => setCompanyFilter(event.target.value as CompanyFilter)} className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal text-ink">
          <option value="all">All companies</option><option value="afs">AFS</option><option value="tnt">TNT</option><option value="zfs">ZFS</option>
        </select>
      </label>
      <label className="grid gap-1 text-xs font-semibold text-ink-muted"><span>Order date from</span><input type="date" value={orderDateFrom} onChange={event => setOrderDateFrom(event.target.value)} className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal text-ink" /></label>
      <label className="grid gap-1 text-xs font-semibold text-ink-muted"><span>Order date to</span><input type="date" value={orderDateTo} onChange={event => setOrderDateTo(event.target.value)} className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal text-ink" /></label>
      <label className="grid gap-1 text-xs font-semibold text-ink-muted"><span>Vendor / purchase source</span>
        <input value={vendorFilter} onChange={event => setVendorFilter(event.target.value)} list="purchase-vendor-options" placeholder="All vendors" autoComplete="off" className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal text-ink" />
        <datalist id="purchase-vendor-options">{vendorOptions.map(vendor => <option key={vendor} value={vendor} />)}</datalist>
      </label>
      {advancedFilterCount > 0 && <div className="sm:col-span-2 lg:col-span-4"><button type="button" onClick={() => { setCompanyFilter('all'); setOrderDateFrom(''); setOrderDateTo(''); setVendorFilter('') }} className="text-xs font-medium text-ink-muted underline hover:text-ink">Clear advanced filters</button></div>}
    </div>}

    {canRecord && <div role="status" className="text-xs text-ink-muted">
      {ledgerError ? <>Ledger status unavailable. <button className="underline" onClick={() => setRetry(value => value + 1)}>Retry</button></>
        : !ledger ? 'Loading ledger status…' : ledgerBusy ? 'Saving ledger status…' : 'Right-click a purchase to mark it as recorded in the ledger or remove the check.'}
    </div>}
    {loadError ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">Could not load purchases: {loadError}</p>
      : loading ? <p className="rounded-xl border border-line-soft bg-white p-6 text-sm text-ink-faint">Loading purchases...</p>
        : !rows.length ? <p className="rounded-xl border border-line-soft bg-white p-6 text-sm text-ink-faint">No recorded purchases yet.</p>
          : !visibleRows.length ? <p className="rounded-xl border border-line-soft bg-white p-6 text-sm text-ink-faint">No purchases match your current filters.</p>
          : <div className="mx-auto w-full min-w-0 overflow-x-auto rounded-xl border border-line-soft bg-white"><table className="mx-auto w-full min-w-0 table-fixed text-left text-sm">
              {role === 'requester'
                ? <colgroup><col className="w-[8%]" /><col className="w-[34%]" /><col className="w-[15%]" /><col className="w-[13%]" /><col className="w-[16%]" /><col className="w-[14%]" /></colgroup>
                : <colgroup><col className="w-[6%]" /><col className="w-[18%]" /><col className="w-[9%]" /><col className="w-[11%]" /><col className="w-[11%]" /><col className="w-[14%]" /><col className="w-[7%]" /><col className="w-[10%]" /><col className="w-[14%]" /></colgroup>}
              <thead className="bg-pill/50 text-xs text-ink-muted"><tr>
                {['Company', 'Purchase item', 'Vendor', 'Order date', 'Expected delivery', ...(role === 'requester' ? [] : ['Requester', 'Card last 4', 'Total']), role === 'requester' ? 'Delivery status' : 'Status / Report'].map(label => <th key={label} className={`px-2 py-3 ${label === 'Company' || label === 'Status / Report' || label === 'Delivery status' ? 'text-center' : ''} ${label === 'Total' ? 'text-right' : ''}`}>{label}</th>)}
              </tr></thead>
              <tbody>{visibleRows.map(row => {
                const isCreator = !!user?.id && row.created_by_user_id === user.id
                const mark = notificationMarks[row.id]
                const alreadyReported = reportedPurchaseIds.has(row.id)
                const overdue = !!row.expected_delivery_date && row.expected_delivery_date < today
                const canReceive = canMarkDelivered(row)
                const cancelled = !!row.cancelled_at
                const title = row.title || (role === 'requester' ? 'Purchase' : row.purchase_number)
                const hasThumbnail = row.screenshot_paths.length > 0 && supportsDeliveryThumbnail(row.vendor_name)
                const itemContent = <>
                  {role === 'requester'
                    ? <span tabIndex={hasThumbnail ? 0 : undefined} className={`block truncate font-semibold ${cancelled ? 'text-gray-400' : 'text-ink'}`}>{title}</span>
                    : <Link href={`/purchases/${row.id}`} title={row.notes || undefined} className={`block truncate font-semibold hover:underline ${cancelled ? 'text-gray-400 hover:text-gray-500' : 'text-ink'}`}>{title}</Link>}
                  {canRecord && ledger?.has(row.id) && <span className="mt-1 inline-flex rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">✓ Recorded in ledger</span>}
                  {row.item_names.length > 0 && <div className={`mt-1 truncate text-xs ${cancelled ? 'text-gray-400' : 'text-ink-muted'}`}>{row.item_names.join(', ')}</div>}
                </>
                return <tr key={row.id}
                  onContextMenu={event => handlePurchaseContextMenu(event, row)}
                  className={`border-t border-line-soft ${cancelled ? 'bg-gray-50 text-gray-400' : ''}`}>
                <td className="whitespace-nowrap px-2 py-3 text-center">{row.company_id.toUpperCase()}</td>
                <td className="px-2 py-3">
                  {hasThumbnail && row.vendor_name
                    ? <PurchaseItemPreview name={title} client={supabase} paths={row.screenshot_paths} vendor={row.vendor_name}>{itemContent}</PurchaseItemPreview>
                    : itemContent}
                </td>
                <td className="break-words px-2 py-3">{row.vendor_name || '—'}</td>
                <td className="whitespace-nowrap px-2 py-3">{row.order_date || '—'}</td><td className="whitespace-nowrap px-2 py-3">{row.expected_delivery_date || '—'}</td>
                {role !== 'requester' && <><td className="px-2 py-3"><span className="block truncate" title={row.created_by_email}>{row.created_by_email || '—'}</span></td><td className="whitespace-nowrap px-2 py-3">{row.card_last4_snapshot || '—'}</td>
                <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{row.total == null ? '—' : `${row.currency} ${Number(row.total).toFixed(2)}`}</td></>}
                <td className="px-2 py-3 text-center"><div className="flex flex-col items-center gap-1">
                  {row.cancelled_at && <span title={`Cancellation recorded ${new Date(row.cancelled_at).toLocaleString()}`} className="inline-flex whitespace-nowrap rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">Cancelled</span>}
                  {!row.cancelled_at && row.delivery_completed_at && <span title={`Delivery completed ${new Date(row.delivery_completed_at).toLocaleString()}`} className="inline-flex whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Delivered</span>}
                  {!row.cancelled_at && !row.delivery_completed_at && row.expected_delivery_date && <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${overdue ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'}`}>{overdue ? 'Overdue' : 'In transit'}</span>}
                  {canCancelPurchases && isCreator && !row.cancelled_at && !row.delivery_completed_at && <button type="button" onClick={() => void cancelPurchase(row)} disabled={cancellingPurchaseId === row.id} title="Record purchase and payment cancellation" aria-label={`Mark ${row.title || row.purchase_number} as cancelled`} className="whitespace-nowrap rounded-md border border-red-200 px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-wait disabled:opacity-50">{cancellingPurchaseId === row.id ? 'Saving…' : 'Cancel'}</button>}
                  {canReceive && !row.cancelled_at && !row.delivery_completed_at && <button type="button" onClick={() => void markDelivered(row)} disabled={completingDeliveryId === row.id} title="Mark delivery complete" aria-label={`Mark ${row.title || row.purchase_number} as delivered`} className="whitespace-nowrap rounded-md border border-emerald-200 px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:cursor-wait disabled:opacity-50">{completingDeliveryId === row.id ? 'Saving…' : 'Mark delivered'}</button>}
                  {role !== 'requester' && (alreadyReported || (isCreator && mark)) ? <span title={alreadyReported ? 'Bookkeeper report email is recorded in the shared purchase history.' : mark?.manually ? 'Marked sent manually' : `Sent ${new Date(mark?.sentAt ?? '').toLocaleString()}`} className="inline-flex whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Reported</span>
                    : role !== 'requester' && isCreator && !row.cancelled_at && <button type="button" onClick={() => void emailBookkeeper(row)} disabled={sendingPurchaseId === row.id} title="Email Bookkeeper" aria-label={`Email Bookkeeper about ${row.title || row.purchase_number}`} className="whitespace-nowrap rounded-md border border-line px-2 py-1 text-xs font-semibold text-ink hover:bg-pill disabled:cursor-wait disabled:opacity-50">{sendingPurchaseId === row.id ? 'Sending…' : 'Report'}</button>}
                </div></td>
              </tr>
              })}</tbody>
            </table></div>}
    {actionMessage && <p role="status" className="text-sm text-ink-muted">{actionMessage}</p>}
    {contextMenu && <>
      <button type="button" aria-label="Close purchase actions" onClick={() => setContextMenu(null)} className="fixed inset-0 z-40 cursor-default" />
      <div aria-label="Purchase actions" style={{ left: contextMenu.x, top: contextMenu.y }} className="fixed z-50 min-w-56 rounded-lg border border-line bg-white p-2 shadow-lg">
        {(() => {
          const row = rows.find(item => item.id === contextMenu.purchaseId)
          if (!row) return null
          const isCreator = row.created_by_user_id === user?.id
          return <>
            {canRecord && <button type="button" disabled={!ledger || ledgerBusy}
              onClick={() => toggleLedger(row.id)}
              className="block w-full rounded-md px-2 py-2 text-left text-sm font-semibold text-ink hover:bg-pill disabled:opacity-50">
              {ledger?.has(row.id) ? 'Remove ledger check' : 'Mark as recorded in ledger'}
            </button>}
            {row.order_status_url && <a href={row.order_status_url} target="_blank" rel="noopener noreferrer"
              onClick={() => setContextMenu(null)}
              className="block rounded-md px-2 py-2 text-sm font-medium text-ink hover:bg-pill">Open order status ↗</a>}
            {role !== 'requester' && isCreator && (reportedPurchaseIds.has(row.id)
              ? <span className="block px-2 py-2 text-sm text-ink-muted">Already reported to Bookkeeping</span>
              : notificationMarks[row.id]
                ? <button type="button" onClick={() => { clearNotificationMark(row.id); setContextMenu(null); setActionMessage('Sent status cleared.') }} className="block w-full rounded-md px-2 py-2 text-left text-sm text-ink hover:bg-pill">Clear sent status</button>
                : <button type="button" onClick={() => { saveNotificationMark(row.id, true); setContextMenu(null); setActionMessage('Marked as sent manually.') }} className="block w-full rounded-md px-2 py-2 text-left text-sm text-ink hover:bg-pill">Mark as sent manually</button>)}
            {canMarkDelivered(row) && !row.cancelled_at && <label className="mt-1 block border-t border-line-soft px-2 pt-2 text-xs text-ink-muted">Delivery completion date
              <input type="date" aria-label="Delivery completion date" defaultValue={row.delivery_completed_at?.slice(0, 10) ?? ''} disabled={completingDeliveryId === row.id} onChange={event => { if (event.target.value) void setDeliveryCompletionDate(row, event.target.value) }} className="mt-1 block w-full rounded-md border border-line px-2 py-1.5 text-sm text-ink disabled:opacity-50" />
            </label>}
          </>
        })()}
      </div>
    </>}
  </div>
}

async function ledgerRequest(change?: { id: string; recorded: boolean }) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Session expired')
  const response = await fetch('/api/ledger', {
    method: change ? 'PUT' : 'GET',
    headers: { Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' },
    body: change ? JSON.stringify(change) : undefined,
  })
  if (!response.ok) throw new Error('Ledger unavailable')
  return response
}
