'use client'

export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { useAuth } from '@/app/providers'
import { sendGraphMail, sendPendingMailAfterRedirect } from '@/lib/graphMail'
import { isOrderStatusLink, readOrderStatusUrl, safeOrderStatusUrl, saveOrderStatusLink } from '@/lib/orderStatusUrl'
import type { Category, CompanyId, Location, PaymentMethod } from '@/lib/types'

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder')

type Purchase = {
  id: string
  purchase_number: string
  title: string | null
  notes: string | null
  created_by_user_id: string
  company_id: CompanyId
  location_id: string | null
  shipping_location_text: string | null
  vendor_name: string | null
  order_date: string | null
  expected_delivery_date: string | null
  order_number: string | null
  order_status_url: string | null
  description: string | null
  category_id: string | null
  subtotal: number | null
  tax: number | null
  shipping: number | null
  total: number | null
  currency: 'CAD' | 'USD'
  payment_method_id: string | null
  card_last4_snapshot: string | null
  cancelled_at: string | null
  delivery_completed_at: string | null
}

type Line = {
  id: string
  item_id: string | null
  raw_vendor_product_name: string
  vendor_sku: string | null
  product_url: string | null
  quantity: number | null
  unit_price: number | null
  line_subtotal: number | null
}

type LineDraft = Omit<Line, 'id'> & { id: string | null }
type Attachment = { id: string; file_name: string; storage_path: string; mime_type: string | null; attachment_type: string; created_at: string }
type EditDraft = {
  title: string
  notes: string
  company_id: CompanyId
  location_id: string
  shipping_location_text: string
  vendor_name: string
  order_date: string
  expected_delivery_date: string
  order_number: string
  order_status_url: string
  description: string
  category_id: string
  subtotal: string
  tax: string
  shipping: string
  total: string
  currency: 'CAD' | 'USD'
  payment_method_id: string
  card_last4_snapshot: string
}

const companies: Array<{ id: CompanyId; label: string }> = [
  { id: 'afs', label: 'AFS' }, { id: 'tnt', label: 'TNT' }, { id: 'zfs', label: 'ZFS' },
]

function toEditDraft(purchase: Purchase): EditDraft {
  return {
    title: purchase.title ?? '', notes: purchase.notes ?? '', company_id: purchase.company_id,
    location_id: purchase.location_id ?? '', shipping_location_text: purchase.shipping_location_text ?? '',
    vendor_name: purchase.vendor_name ?? '', order_date: purchase.order_date ?? '',
    expected_delivery_date: purchase.expected_delivery_date ?? '', order_number: purchase.order_number ?? '',
    order_status_url: purchase.order_status_url ?? '',
    description: purchase.description ?? '', category_id: purchase.category_id ?? '',
    subtotal: purchase.subtotal == null ? '' : String(purchase.subtotal),
    tax: purchase.tax == null ? '' : String(purchase.tax),
    shipping: purchase.shipping == null ? '' : String(purchase.shipping),
    total: purchase.total == null ? '' : String(purchase.total), currency: purchase.currency,
    payment_method_id: purchase.payment_method_id ?? '', card_last4_snapshot: purchase.card_last4_snapshot ?? '',
  }
}

function toLineDraft(line: Line): LineDraft {
  return { ...line }
}

function numberOrNull(value: string) {
  if (!value.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function isImageAttachment(file: Attachment) {
  return file.mime_type?.startsWith('image/') || /\.(avif|gif|jpe?g|png|svg|webp)$/i.test(file.file_name)
}

export default function PurchaseDetailPage() {
  const { id } = useParams() as { id: string }
  const router = useRouter()
  const { role, user } = useAuth()
  const [purchase, setPurchase] = useState<Purchase | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [attachments, setAttachments] = useState<Array<Attachment & { url: string }>>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [locations, setLocations] = useState<Location[]>([])
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedMessage, setSavedMessage] = useState<string | null>(null)
  const [draft, setDraft] = useState<EditDraft | null>(null)
  const [lineDrafts, setLineDrafts] = useState<LineDraft[]>([])
  const [bookkeepingEmail, setBookkeepingEmail] = useState('')
  const [sendingEmail, setSendingEmail] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [emailMessage, setEmailMessage] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    async function load() {
      const [{ data: order, error: orderError }, { data: categoryRows }, { data: locationRows }, { data: methodRows }] = await Promise.all([
        supabase.from('purchases').select('id,purchase_number,title,notes,created_by_user_id,company_id,location_id,shipping_location_text,vendor_name,order_date,expected_delivery_date,order_number,description,category_id,subtotal,tax,shipping,total,currency,payment_method_id,card_last4_snapshot,cancelled_at,delivery_completed_at').eq('id', id).maybeSingle(),
        supabase.from('purchase_categories').select('id,name,requires_identifier,is_active,sort_order').eq('is_active', true).order('sort_order'),
        supabase.from('utility_locations').select('id,company_id,name,region,city,address').order('sort_order'),
        supabase.from('payment_methods').select('id,company_id,label,notes').order('label'),
      ])
      if (!active) return
      setCategories((categoryRows as Category[]) ?? [])
      setLocations((locationRows as Location[]) ?? [])
      setPaymentMethods((methodRows as PaymentMethod[]) ?? [])
      if (orderError || !order) {
        setError(orderError?.message ?? 'Purchase not found.')
        setLoading(false)
        return
      }
      const [{ data: itemRows }, { data: fileRows }] = await Promise.all([
        supabase.from('purchase_lines').select('id,item_id,raw_vendor_product_name,vendor_sku,product_url,quantity,unit_price,line_subtotal').eq('purchase_id', id).order('created_at'),
        supabase.from('purchase_attachments').select('id,file_name,storage_path,mime_type,attachment_type,created_at').eq('purchase_id', id).order('created_at', { ascending: false }),
      ])
      if (!active) return
      const loadedLines = (itemRows as Line[]) ?? []
      setLines(loadedLines)
      const files = (fileRows as Attachment[]) ?? []
      const statusLink = files.find(file => isOrderStatusLink(file, id))
      setPurchase({ ...(order as Omit<Purchase, 'order_status_url'>),
        order_status_url: statusLink ? readOrderStatusUrl(statusLink, id) : null,
      })
      const linked = await Promise.all(files.filter(file => !isOrderStatusLink(file, id)).map(async file => {
        const { data } = await supabase.storage.from('purchase-attachments').createSignedUrl(file.storage_path, 60 * 10)
        return { ...file, url: data?.signedUrl ?? '' }
      }))
      if (!active) return
      setAttachments(linked)
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [id])

  useEffect(() => {
    supabase.from('warehousing_settings').select('value').eq('key', 'bookkeeping_email').maybeSingle()
      .then(({ data }) => setBookkeepingEmail(data?.value?.trim() ?? ''))
    void sendPendingMailAfterRedirect().then(result => {
      if (result.sent) setEmailMessage('Purchase notification sent to Bookkeeping.')
      else if (result.error) setEmailMessage(`Email was not sent: ${result.error}`)
    })
  }, [])

  const canEdit = !!purchase && !!user?.id && purchase.created_by_user_id === user.id
  const canDelete = !!purchase && (role === 'admin' || (!!user?.id && purchase.created_by_user_id === user.id))
  const canNotifyBookkeeping = !!purchase && (role === 'admin' || (!!user?.id && purchase.created_by_user_id === user.id))
  const visibleLocations = locations.filter(location => location.company_id === (draft?.company_id ?? purchase?.company_id))

  function beginEdit() {
    if (!purchase) return
    setDraft(toEditDraft(purchase))
    setLineDrafts(lines.map(toLineDraft))
    setSavedMessage(null)
    setError(null)
    setEditing(true)
  }

  function updateDraft<K extends keyof EditDraft>(key: K, value: EditDraft[K]) {
    setDraft(current => current ? { ...current, [key]: value } : current)
  }

  function updateLine(index: number, patch: Partial<LineDraft>) {
    setLineDrafts(current => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line))
  }

  async function sendPurchaseNotification() {
    if (!purchase) return
    setEmailMessage(null)
    if (!bookkeepingEmail) {
      setEmailMessage('Bookkeeping email is not configured. Set it on the Admin page.')
      return
    }
    setSendingEmail(true)
    try {
      const subjectTitle = purchase.title || purchase.vendor_name || purchase.purchase_number
      const body = [
        'A purchase was recorded.',
        '',
        `Purchase: ${purchase.purchase_number}`,
        `Title: ${purchase.title || '-'}`,
        `Company: ${purchase.company_id.toUpperCase()}`,
        `Vendor: ${purchase.vendor_name || '-'}`,
        `Purchase date: ${purchase.order_date || '-'}`,
        `Delivery date: ${purchase.expected_delivery_date || '-'}`,
        `Total: ${purchase.total == null ? '-' : `${purchase.currency} ${Number(purchase.total).toFixed(2)}`}`,
        '',
        `Open purchase: ${window.location.origin}/purchases/${purchase.id}`,
      ].join('\n')
      await sendGraphMail({ to: bookkeepingEmail, subject: `[Purchase Notification] ${subjectTitle}`, body })
      setEmailMessage('Purchase notification sent to Bookkeeping.')
    } catch (caught) {
      setEmailMessage(caught instanceof Error ? caught.message : 'Could not send the purchase notification.')
    } finally {
      setSendingEmail(false)
    }
  }

  async function deletePurchase() {
    if (!purchase || !canDelete) return
    if (!window.confirm(`Delete “${purchase.title || purchase.purchase_number}” and its saved items and attachments? This cannot be undone.`)) return
    setDeleting(true)
    setError(null)
    const { data: files } = await supabase.from('purchase_attachments').select('storage_path,mime_type').eq('purchase_id', purchase.id)
    let deletion = supabase.from('purchases').delete().eq('id', purchase.id)
    if (role !== 'admin' && user?.id) deletion = deletion.eq('created_by_user_id', user.id)
    const { data: deleted, error: deleteError } = await deletion.select('id').maybeSingle()
    if (deleteError || !deleted) {
      setError(deleteError?.message ?? 'Purchase could not be deleted. Confirm that you created this record.')
      setDeleting(false)
      return
    }
    const paths = (files ?? []).filter(file => !isOrderStatusLink(file, purchase.id)).map(file => file.storage_path).filter(Boolean)
    if (paths.length) await supabase.storage.from('purchase-attachments').remove(paths)
    router.replace('/purchases')
  }

  async function saveChanges() {
    if (!purchase || !draft || !user?.id || !canEdit) return
    const orderStatusUrl = safeOrderStatusUrl(draft.order_status_url)
    if (draft.order_status_url.trim() && !orderStatusUrl) {
      setError('Enter an order status URL starting with https:// or http://.')
      return
    }
    if (draft.card_last4_snapshot && !/^\d{4}$/.test(draft.card_last4_snapshot)) {
      setError('Card last 4 must contain exactly four digits.')
      return
    }
    setSaving(true)
    setError(null)
    setSavedMessage(null)

    const selectedLocation = visibleLocations.find(location => location.id === draft.location_id)
    const purchaseUpdate = {
      title: draft.title.trim() || null,
      notes: draft.notes.trim() || null,
      company_id: draft.company_id,
      location_id: draft.location_id || null,
      shipping_location_text: selectedLocation?.name ?? (draft.shipping_location_text.trim() || null),
      vendor_name: draft.vendor_name.trim() || null,
      order_date: draft.order_date || null,
      expected_delivery_date: draft.expected_delivery_date || null,
      order_number: draft.order_number.trim() || null,
      description: draft.description.trim() || null,
      category_id: draft.category_id || null,
      subtotal: numberOrNull(draft.subtotal),
      tax: numberOrNull(draft.tax),
      shipping: numberOrNull(draft.shipping),
      total: numberOrNull(draft.total),
      currency: draft.currency,
      payment_method_id: draft.payment_method_id || null,
      card_last4_snapshot: draft.card_last4_snapshot || null,
    }
    const { data: updated, error: purchaseError } = await supabase.from('purchases').update(purchaseUpdate).eq('id', purchase.id).eq('created_by_user_id', user.id).select('id').maybeSingle()
    if (purchaseError || !updated) {
      setError(purchaseError?.message ?? 'Purchase was not updated. Confirm that you created this record.')
      setSaving(false)
      return
    }

    if (orderStatusUrl !== purchase.order_status_url) {
      const { error: linkError } = await saveOrderStatusLink(supabase, purchase.id, user.id, orderStatusUrl)
      if (linkError) {
        setError(`Purchase details were saved, but the order status link could not be saved: ${linkError.message}`)
        setSaving(false)
        return
      }
    }
    setPurchase({ ...purchase, ...purchaseUpdate, order_status_url: orderStatusUrl })

    const persistedDrafts = lineDrafts.filter(line => line.raw_vendor_product_name.trim())
    const keepIds = persistedDrafts.flatMap(line => line.id ? [line.id] : [])
    const removedIds = lines.map(line => line.id).filter(lineId => !keepIds.includes(lineId))
    if (removedIds.length) {
      const { error: deleteError } = await supabase.from('purchase_lines').delete().eq('purchase_id', purchase.id).in('id', removedIds)
      if (deleteError) {
        setError(`Purchase details were saved, but removed items could not be deleted: ${deleteError.message}`)
        setSaving(false)
        return
      }
    }

    const savedLines: Line[] = []
    for (const line of persistedDrafts) {
      const payload = {
        item_id: line.item_id,
        raw_vendor_product_name: line.raw_vendor_product_name.trim(),
        vendor_sku: line.vendor_sku?.trim() || null,
        product_url: line.product_url?.trim() || null,
        quantity: line.quantity,
        unit_price: line.unit_price,
        line_subtotal: line.line_subtotal,
      }
      if (line.id) {
        const { data, error: lineError } = await supabase.from('purchase_lines').update(payload).eq('purchase_id', purchase.id).eq('id', line.id).select('id,item_id,raw_vendor_product_name,vendor_sku,product_url,quantity,unit_price,line_subtotal').single()
        if (lineError || !data) {
          setError(`Purchase details were saved, but an item could not be updated: ${lineError?.message ?? 'Unknown error'}`)
          setSaving(false)
          return
        }
        savedLines.push(data as Line)
      } else {
        const { data, error: lineError } = await supabase.from('purchase_lines').insert({ purchase_id: purchase.id, ...payload }).select('id,item_id,raw_vendor_product_name,vendor_sku,product_url,quantity,unit_price,line_subtotal').single()
        if (lineError || !data) {
          setError(`Purchase details were saved, but a new item could not be added: ${lineError?.message ?? 'Unknown error'}`)
          setSaving(false)
          return
        }
        savedLines.push(data as Line)
      }
    }

    setLines(savedLines)
    setEditing(false)
    setSavedMessage('Purchase updated.')
    setSaving(false)
  }

  if (!role || role === 'none') return null
  if (role !== 'bookkeeping' && role !== 'admin' && role !== 'purchasing') return <div className="p-8 text-sm text-ink-muted">Purchasing access is required.</div>
  if (loading) return <div className="p-8 text-sm text-ink-faint">Loading purchase...</div>
  const orderStatusUrl = safeOrderStatusUrl(purchase?.order_status_url)
  if (!purchase) return <div className="p-8 text-sm text-ink-muted">{error || 'Purchase not found.'}</div>

  return <div className="max-w-4xl space-y-6 p-6">
    <Link href="/purchases" className="text-sm text-ink-muted underline">← Recorded Purchases</Link>
    <header className="flex items-start justify-between gap-4">
      <div><p className="text-sm text-ink-muted">{purchase.company_id.toUpperCase()} · {purchase.order_date || 'Date not entered'}</p><h1 className="mt-1 text-xl font-bold text-ink">{purchase.title || 'Purchase'}</h1><p className="mt-1 text-sm">{purchase.vendor_name || 'Vendor not entered'}{purchase.order_number ? ` · Order ${purchase.order_number}` : ''}</p></div>
      <div className="flex shrink-0 flex-wrap justify-end gap-2">
        {canNotifyBookkeeping && <button type="button" onClick={sendPurchaseNotification} disabled={sendingEmail} className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-pill disabled:opacity-50">{sendingEmail ? 'Sending...' : 'Send Purchase Notice'}</button>}
        {canEdit && !editing && <button type="button" onClick={beginEdit} className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-pill">Edit Purchase</button>}
        {canDelete && !editing && <button type="button" onClick={deletePurchase} disabled={deleting} className="rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">{deleting ? 'Deleting...' : 'Delete Purchase'}</button>}
      </div>
    </header>

    {purchase.cancelled_at && <p role="status" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">Purchase and payment cancellation recorded · {new Date(purchase.cancelled_at).toLocaleString()}</p>}
    {purchase.delivery_completed_at && <p role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm font-semibold text-green-800">Delivery completed · {new Date(purchase.delivery_completed_at).toLocaleString()}</p>}
    {savedMessage && <p role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{savedMessage}</p>}
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
    {emailMessage && <p role="status" className="rounded-lg border border-line-soft bg-white px-4 py-3 text-sm text-ink-muted">{emailMessage}</p>}

    {editing && draft ? <>
      <section className="space-y-4 rounded-xl border border-line-soft bg-white p-5">
        <h2 className="text-sm font-semibold">Edit purchase details</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Purchase title"><input value={draft.title} onChange={event => updateDraft('title', event.target.value)} className={inputClass} /></Field>
          <Field label="Company"><select value={draft.company_id} onChange={event => updateDraft('company_id', event.target.value as CompanyId)} className={inputClass}>{companies.map(company => <option key={company.id} value={company.id}>{company.label}</option>)}</select></Field>
          <Field label="Vendor"><input value={draft.vendor_name} onChange={event => updateDraft('vendor_name', event.target.value)} className={inputClass} /></Field>
          <Field label="Order number"><input value={draft.order_number} onChange={event => updateDraft('order_number', event.target.value)} className={inputClass} /></Field>
          <Field label="Purchase date"><input type="date" value={draft.order_date} onChange={event => updateDraft('order_date', event.target.value)} className={inputClass} /></Field>
          <Field label="Expected delivery"><input type="date" value={draft.expected_delivery_date} onChange={event => updateDraft('expected_delivery_date', event.target.value)} className={inputClass} /></Field>
          <Field label="Location"><select value={draft.location_id} onChange={event => updateDraft('location_id', event.target.value)} className={inputClass}><option value="">Select</option>{visibleLocations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}</select></Field>
          <Field label="Category"><select value={draft.category_id} onChange={event => {
            const categoryId = event.target.value
            updateDraft('category_id', categoryId)
            const category = categories.find(value => value.id === categoryId)
            if (category) updateDraft('description', category.name)
          }} className={inputClass}><option value="">Select</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
          <Field label="Email description"><input value={draft.description} onChange={event => updateDraft('description', event.target.value)} className={inputClass} /></Field>
          <Field label="Payment method"><select value={draft.payment_method_id} onChange={event => updateDraft('payment_method_id', event.target.value)} className={inputClass}><option value="">Select</option>{paymentMethods.map(method => <option key={method.id} value={method.id}>{method.company_id.toUpperCase()} · {method.label}</option>)}</select></Field>
          <Field label="Subtotal"><input type="number" min="0" step="0.01" value={draft.subtotal} onChange={event => updateDraft('subtotal', event.target.value)} className={inputClass} /></Field>
          <Field label="Tax"><input type="number" min="0" step="0.01" value={draft.tax} onChange={event => updateDraft('tax', event.target.value)} className={inputClass} /></Field>
          <Field label="Shipping"><input type="number" min="0" step="0.01" value={draft.shipping} onChange={event => updateDraft('shipping', event.target.value)} className={inputClass} /></Field>
          <Field label="Total"><input type="number" min="0" step="0.01" value={draft.total} onChange={event => updateDraft('total', event.target.value)} className={inputClass} /></Field>
          <Field label="Currency"><select value={draft.currency} onChange={event => updateDraft('currency', event.target.value as 'CAD' | 'USD')} className={inputClass}><option value="CAD">CAD</option><option value="USD">USD</option></select></Field>
          <Field label="Card last 4"><input inputMode="numeric" maxLength={4} value={draft.card_last4_snapshot} onChange={event => updateDraft('card_last4_snapshot', event.target.value.replace(/\D/g, '').slice(0, 4))} className={inputClass} /></Field>
          <Field label="Order status URL" className="sm:col-span-2">
            <input type="url" value={draft.order_status_url} onChange={event => updateDraft('order_status_url', event.target.value)} placeholder="https://" className={inputClass} />
          </Field>
          <Field label="Notes" className="sm:col-span-2"><textarea value={draft.notes} onChange={event => updateDraft('notes', event.target.value)} className={`${inputClass} min-h-24 resize-y`} /></Field>
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-line-soft bg-white p-5">
        <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold">Items</h2><button type="button" onClick={() => setLineDrafts(current => [...current, { id: null, item_id: null, raw_vendor_product_name: '', vendor_sku: null, product_url: null, quantity: 1, unit_price: null, line_subtotal: null }])} className="rounded-lg border border-line px-3 py-1.5 text-xs text-ink-muted hover:bg-pill">+ Add Item</button></div>
        {lineDrafts.length ? <div className="space-y-3">{lineDrafts.map((line, index) => <div key={line.id ?? `new-${index}`} className="rounded-lg border border-line-soft p-3">
          <div className="mb-3 flex items-center justify-between"><span className="text-xs font-semibold text-ink-muted">Item {index + 1}</span><button type="button" onClick={() => setLineDrafts(current => current.filter((_, lineIndex) => lineIndex !== index))} className="text-xs text-red-600 hover:underline">Remove</button></div>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Item name"><input value={line.raw_vendor_product_name} onChange={event => updateLine(index, { raw_vendor_product_name: event.target.value })} className={inputClass} /></Field><Field label="SKU"><input value={line.vendor_sku ?? ''} onChange={event => updateLine(index, { vendor_sku: event.target.value || null })} className={inputClass} /></Field><Field label="Quantity"><input type="number" min="0" step="0.001" value={line.quantity ?? ''} onChange={event => updateLine(index, { quantity: numberOrNull(event.target.value) })} className={inputClass} /></Field><Field label="Unit price"><input type="number" min="0" step="0.01" value={line.unit_price ?? ''} onChange={event => updateLine(index, { unit_price: numberOrNull(event.target.value) })} className={inputClass} /></Field><Field label="Line total"><input type="number" min="0" step="0.01" value={line.line_subtotal ?? ''} onChange={event => updateLine(index, { line_subtotal: numberOrNull(event.target.value) })} className={inputClass} /></Field><Field label="Product URL"><input type="url" value={line.product_url ?? ''} onChange={event => updateLine(index, { product_url: event.target.value || null })} className={inputClass} /></Field></div>
        </div>)}</div> : <p className="text-sm text-ink-faint">No item lines. Use Add Item to add one.</p>}
      </section>
      <div className="flex justify-end gap-3"><button type="button" onClick={() => { setEditing(false); setError(null) }} disabled={saving} className="rounded-lg border border-line px-4 py-2 text-sm text-ink-muted hover:bg-pill">Cancel</button><button type="button" onClick={saveChanges} disabled={saving} className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90 disabled:opacity-50">{saving ? 'Saving...' : 'Save changes'}</button></div>
    </> : <>
      <details open className="group overflow-hidden rounded-xl border border-line-soft bg-white text-sm">
        <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 font-semibold hover:bg-pill">
          Accounting breakdown
          <span className="text-xs font-medium text-ink-muted"><span className="group-open:hidden">Show details ▾</span><span className="hidden group-open:inline">Hide details ▴</span></span>
        </summary>
        <dl className="grid gap-4 border-t border-line-soft px-5 py-4 sm:grid-cols-2 lg:grid-cols-3">
          <Detail label="Company" value={purchase.company_id.toUpperCase()} />
          <Detail label="Vendor" value={purchase.vendor_name} />
          <Detail label="Order number" value={purchase.order_number} />
          <Detail label="Order date" value={purchase.order_date} />
          <Detail label="Category" value={categories.find(c => c.id === purchase.category_id)?.name ?? null} />
          <Detail label="Location" value={locations.find(l => l.id === purchase.location_id)?.name || purchase.shipping_location_text} />
          <Detail label="Payment method" value={paymentMethods.find(m => m.id === purchase.payment_method_id)?.label ?? null} />
          <Detail label="Card ending" value={purchase.card_last4_snapshot} />
          <Detail label="Purchase number" value={purchase.purchase_number} />
        </dl>
        {lines.length > 0 && <div className="overflow-x-auto">
          <table className="w-full text-right tabular-nums">
            <thead className="bg-pill text-xs text-ink-muted"><tr>
              <th className="px-5 py-3 text-left">Item / SKU</th><th className="px-3">Qty</th>
              <th className="px-3">Unit price</th><th className="px-5">Line subtotal</th>
            </tr></thead>
            <tbody>{lines.map(line => <tr key={line.id} className="border-b border-line-soft">
              <td className="px-5 py-3 text-left">{line.raw_vendor_product_name}<span className="block text-xs text-ink-muted">{line.vendor_sku}</span></td>
              <td className="px-3">{line.quantity ?? '—'}</td>
              <td className="whitespace-nowrap px-3">{money(line.unit_price, purchase.currency)}</td>
              <td className="whitespace-nowrap px-5">{money(line.line_subtotal, purchase.currency)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
        <dl className="ml-auto max-w-sm space-y-2 px-5 py-4 tabular-nums">
          {(['subtotal', 'shipping', 'tax', 'total'] as const).map(key =>
            <div key={key} className={'flex justify-between ' + (key === 'total' ? 'border-t border-line pt-3 font-bold' : '')}>
              <dt className="capitalize">{key}</dt><dd>{money(purchase[key], purchase.currency)}</dd>
            </div>)}
        </dl>
      </details>
      <section className="rounded-xl border border-line-soft bg-white p-5"><h2 className="mb-3 text-sm font-semibold">Purchase details</h2><dl className="grid gap-3 text-sm sm:grid-cols-2"><Detail label="Email description" value={purchase.description} /><Detail label="Expected delivery" value={purchase.expected_delivery_date} /><Detail label="Total" value={purchase.total == null ? null : `${purchase.currency} ${Number(purchase.total).toFixed(2)}`} />{orderStatusUrl && <div><dt className="text-ink-muted">Order status</dt><dd><a href={orderStatusUrl} target="_blank" rel="noopener noreferrer" className="text-signal-pos hover:underline">Open order status ↗</a></dd></div>}{purchase.notes && <div className="sm:col-span-2"><dt className="text-ink-muted">Notes</dt><dd className="mt-1 whitespace-pre-wrap text-ink">{purchase.notes}</dd></div>}</dl></section>
      <section className="overflow-hidden rounded-xl border border-line-soft bg-white"><h2 className="border-b border-line-soft px-5 py-4 text-sm font-semibold">Items</h2>{lines.length ? <ul className="divide-y divide-line-soft">{lines.map(line => <li key={line.id} className="flex justify-between gap-4 px-5 py-3 text-sm"><span>{line.raw_vendor_product_name}{line.vendor_sku && <span className="block text-xs text-ink-muted">SKU {line.vendor_sku}</span>}</span><span className="shrink-0 text-ink-muted">{line.quantity ?? '—'} · {line.line_subtotal == null ? '—' : `${purchase.currency} ${Number(line.line_subtotal).toFixed(2)}`}</span></li>)}</ul> : <p className="px-5 py-4 text-sm text-ink-faint">No item lines.</p>}</section>
      <section className="overflow-hidden rounded-xl border border-line-soft bg-white"><h2 className="border-b border-line-soft px-5 py-4 text-sm font-semibold">Invoice and attachments</h2>{attachments.length ? <ul className="divide-y divide-line-soft">{attachments.map(file => <li key={file.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm"><span>📎 {file.file_name}<span className="ml-2 text-xs text-ink-muted">{file.attachment_type}</span></span>{file.url ? <a href={file.url} target="_blank" rel="noreferrer" className="shrink-0 text-signal-pos underline">View file</a> : <span className="text-xs text-ink-faint">File unavailable</span>}</li>)}</ul> : <p className="px-5 py-4 text-sm text-ink-faint">No invoice or attachments uploaded.</p>}</section>
      {attachments.some(isImageAttachment) && <section className="overflow-hidden rounded-xl border border-line-soft bg-white">
        <h2 className="border-b border-line-soft px-5 py-4 text-sm font-semibold">Image previews</h2>
        <div className="space-y-4 p-4">{attachments.filter(isImageAttachment).map(file => <figure key={file.id} className="overflow-hidden rounded-lg border border-line-soft bg-pill/30">
          {file.url ? <a href={file.url} target="_blank" rel="noreferrer" aria-label={`Open ${file.file_name}`} className="block">
            <img src={file.url} alt={`Preview of ${file.file_name}`} className="mx-auto max-h-[70vh] w-full object-contain" />
          </a> : <p className="p-4 text-sm text-ink-faint">Preview unavailable for {file.file_name}.</p>}
          <figcaption className="border-t border-line-soft px-3 py-2 text-xs text-ink-muted">{file.file_name}</figcaption>
        </figure>)}</div>
      </section>}
    </>}
  </div>
}

const inputClass = 'w-full rounded-lg border border-line px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ink/20'

function Field({ label, className = '', children }: { label: string; className?: string; children: React.ReactNode }) {
  return <label className={className}><span className="mb-1 block text-xs font-semibold text-ink-muted">{label}</span>{children}</label>
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return <div><dt className="text-ink-muted">{label}</dt><dd className="mt-1">{value || '—'}</dd></div>
}

function money(value: number | null, currency: string) {
  return value == null ? '—' : currency + ' ' + Number(value).toFixed(2)
}
