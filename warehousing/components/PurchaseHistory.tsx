'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder')

type PurchaseRow = { id: string; purchase_number: string; company_id: string; vendor_name: string | null; order_date: string | null; expected_delivery_date: string | null; total: number | null; currency: string; purchase_request_id: string | null }

export default function PurchaseHistory() {
  const [rows, setRows] = useState<PurchaseRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.from('purchases').select('id,purchase_number,company_id,vendor_name,order_date,expected_delivery_date,total,currency,purchase_request_id').order('created_at', { ascending: false })
      .then(({ data }) => { setRows((data as PurchaseRow[]) ?? []); setLoading(false) })
  }, [])

  if (loading) return <p className="rounded-xl border border-line-soft bg-white p-6 text-sm text-ink-faint">Loading purchases...</p>
  if (!rows.length) return <p className="rounded-xl border border-line-soft bg-white p-6 text-sm text-ink-faint">No recorded purchases yet.</p>

  return <div className="overflow-x-auto rounded-xl border border-line-soft bg-white"><table className="w-full min-w-[800px] text-left text-sm">
    <thead className="bg-pill/50 text-xs text-ink-muted"><tr>{['Purchase', 'Company', 'Vendor', 'Order date', 'Expected delivery', 'Request', 'Total'].map(label => <th key={label} className="px-4 py-3">{label}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.id} className="border-t border-line-soft">
      <td className="px-4 py-3"><Link href={`/purchases/${row.id}`} className="font-semibold text-ink hover:underline">{row.purchase_number}</Link></td>
      <td className="px-4 py-3">{row.company_id.toUpperCase()}</td><td className="px-4 py-3">{row.vendor_name || '—'}</td>
      <td className="px-4 py-3">{row.order_date || '—'}</td><td className="px-4 py-3">{row.expected_delivery_date || '—'}</td>
      <td className="px-4 py-3">{row.purchase_request_id || 'Direct purchase'}</td><td className="px-4 py-3">{row.total == null ? '—' : `${row.currency} ${Number(row.total).toFixed(2)}`}</td>
    </tr>)}</tbody>
  </table></div>
}
