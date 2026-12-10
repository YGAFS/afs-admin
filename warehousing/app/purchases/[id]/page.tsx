'use client'

export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { useAuth } from '@/app/providers'

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder')
type Purchase = { id: string; purchase_number: string; title: string | null; notes: string | null; company_id: string; vendor_name: string | null; order_date: string | null; expected_delivery_date: string | null; order_number: string | null; total: number | null; currency: string; description: string | null }
type Line = { id: string; raw_vendor_product_name: string; vendor_sku: string | null; quantity: number | null; line_subtotal: number | null }
type Attachment = { id: string; file_name: string; storage_path: string; attachment_type: string; created_at: string }

export default function PurchaseDetailPage() {
  const { id } = useParams() as { id: string }
  const { role } = useAuth()
  const [purchase, setPurchase] = useState<Purchase | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [attachments, setAttachments] = useState<Array<Attachment & { url: string }>>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      const { data: order } = await supabase.from('purchases').select('id,purchase_number,title,notes,company_id,vendor_name,order_date,expected_delivery_date,order_number,total,currency,description').eq('id', id).maybeSingle()
      if (!order) { setLoading(false); return }
      setPurchase(order as Purchase)
      const [{ data: itemRows }, { data: fileRows }] = await Promise.all([
        supabase.from('purchase_lines').select('id,raw_vendor_product_name,vendor_sku,quantity,line_subtotal').eq('purchase_id', id).order('created_at'),
        supabase.from('purchase_attachments').select('id,file_name,storage_path,attachment_type,created_at').eq('purchase_id', id).order('created_at', { ascending: false }),
      ])
      setLines((itemRows as Line[]) ?? [])
      const linked = await Promise.all(((fileRows as Attachment[]) ?? []).map(async file => {
        const { data } = await supabase.storage.from('purchase-attachments').createSignedUrl(file.storage_path, 60 * 10)
        return { ...file, url: data?.signedUrl ?? '' }
      }))
      setAttachments(linked)
      setLoading(false)
    }
    load()
  }, [id])

  if (!role || role === 'none') return null
  if (role !== 'bookkeeping' && role !== 'admin' && role !== 'purchasing') return <div className="p-8 text-sm text-ink-muted">Purchasing access is required.</div>
  if (loading) return <div className="p-8 text-sm text-ink-faint">Loading purchase...</div>
  if (!purchase) return <div className="p-8 text-sm text-ink-muted">Purchase not found.</div>

  return <div className="max-w-4xl space-y-6 p-6">
    <Link href="/purchases" className="text-sm text-ink-muted underline">← Recorded Purchases</Link>
    <header><p className="text-sm text-ink-muted">{purchase.company_id.toUpperCase()} · {purchase.order_date || 'Date not entered'}</p><h1 className="mt-1 text-xl font-bold text-ink">{purchase.title || purchase.purchase_number}</h1>{purchase.title && <p className="mt-1 text-xs text-ink-faint">{purchase.purchase_number}</p>}<p className="mt-1 text-sm">{purchase.vendor_name || 'Vendor not entered'}{purchase.order_number ? ` · Order ${purchase.order_number}` : ''}</p></header>
    <section className="rounded-xl border border-line-soft bg-white p-5"><h2 className="mb-3 text-sm font-semibold">Purchase details</h2><dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-ink-muted">Email description</dt><dd>{purchase.description || '—'}</dd></div><div><dt className="text-ink-muted">Expected delivery</dt><dd>{purchase.expected_delivery_date || '—'}</dd></div><div><dt className="text-ink-muted">Total</dt><dd>{purchase.total == null ? '—' : `${purchase.currency} ${Number(purchase.total).toFixed(2)}`}</dd></div></dl>{purchase.notes && <div className="mt-4 border-t border-line-soft pt-4"><h3 className="text-xs font-semibold text-ink-muted">Notes</h3><p className="mt-1 whitespace-pre-wrap text-sm text-ink">{purchase.notes}</p></div>}</section>
    <section className="overflow-hidden rounded-xl border border-line-soft bg-white"><h2 className="border-b border-line-soft px-5 py-4 text-sm font-semibold">Items</h2>{lines.length ? <ul className="divide-y divide-line-soft">{lines.map(line => <li key={line.id} className="flex justify-between gap-4 px-5 py-3 text-sm"><span>{line.raw_vendor_product_name}{line.vendor_sku && <span className="block text-xs text-ink-muted">SKU {line.vendor_sku}</span>}</span><span className="shrink-0 text-ink-muted">{line.quantity ?? '—'} · {line.line_subtotal == null ? '—' : `${purchase.currency} ${Number(line.line_subtotal).toFixed(2)}`}</span></li>)}</ul> : <p className="px-5 py-4 text-sm text-ink-faint">No item lines.</p>}</section>
    <section className="overflow-hidden rounded-xl border border-line-soft bg-white"><h2 className="border-b border-line-soft px-5 py-4 text-sm font-semibold">Invoice and attachments</h2>{attachments.length ? <ul className="divide-y divide-line-soft">{attachments.map(file => <li key={file.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm"><span>📎 {file.file_name}<span className="ml-2 text-xs text-ink-muted">{file.attachment_type}</span></span>{file.url ? <a href={file.url} target="_blank" rel="noreferrer" className="shrink-0 text-signal-pos underline">View file</a> : <span className="text-xs text-ink-faint">File unavailable</span>}</li>)}</ul> : <p className="px-5 py-4 text-sm text-ink-faint">No invoice or attachments uploaded.</p>}</section>
  </div>
}
