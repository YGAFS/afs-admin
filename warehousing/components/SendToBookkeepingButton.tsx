'use client'

import { useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { sendGraphMail } from '@/lib/graphMail'
import type { Customer, PaymentMethod, PurchaseRequest } from '@/lib/types'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder'
)

async function buildBody(req: PurchaseRequest): Promise<string> {
  let customerName = ''
  if (req.customer_id) {
    const { data } = await supabase.from('customers').select('name').eq('id', req.customer_id).maybeSingle()
    customerName = (data as Customer | null)?.name ?? ''
  }
  let cardLabel = ''
  if (req.payment_method_id) {
    const { data } = await supabase.from('payment_methods').select('label').eq('id', req.payment_method_id).maybeSingle()
    cardLabel = (data as PaymentMethod | null)?.label ?? ''
  }
  const lines = [
    `Request Number: ${req.request_number}`,
    `Vendor: ${req.vendor ?? '-'}`,
    `Order Date: ${req.order_date ?? '-'}`,
    `Total: ${req.total != null ? `${req.total} ${req.currency}` : '-'}`,
    `Payment Card: ${cardLabel || '-'}`,
    `Requester: ${req.requested_by_email}`,
    `Purchaser: ${req.purchased_by ?? '-'}`,
  ]
  if (customerName) lines.push(`Customer: ${customerName}`)
  if (req.po_number) lines.push(`PO Number: ${req.po_number}`)
  lines.push(`Order Number: ${req.order_number ?? '-'}`)
  return lines.join('\n')
}

export default function SendToBookkeepingButton({ req, onSent }: { req: PurchaseRequest; onSent: () => void }) {
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleClick() {
    setSending(true)
    setError(null)

    const { data: setting } = await supabase.from('warehousing_settings').select('value').eq('key', 'bookkeeping_email').maybeSingle()
    const to = setting?.value?.trim()
    if (!to) {
      setError('The bookkeeping email is not configured. Set it on the Admin page.')
      setSending(false)
      return
    }

    try {
      const body = await buildBody(req)
      await sendGraphMail({
        to,
        subject: `[Purchase Request] ${req.request_number} — ${req.item_name}`,
        body,
      })
      onSent()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to send the request.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button onClick={handleClick} disabled={sending} className="px-3 py-1.5 text-sm text-white bg-ink rounded-lg hover:bg-ink/90 disabled:bg-ink-faint">
        {sending ? 'Sending...' : 'Send to Bookkeeping'}
      </button>
      {error && <p className="text-xs text-signal-neg">{error}</p>}
    </div>
  )
}
