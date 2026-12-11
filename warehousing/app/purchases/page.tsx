'use client'

export const dynamic = 'force-dynamic'

import { useAuth } from '@/app/providers'
import PurchaseHistory from '@/components/PurchaseHistory'

export default function PurchasesPage() {
  const { role } = useAuth()
  if (!role || role === 'none') return null
  if (role !== 'bookkeeping' && role !== 'admin' && role !== 'purchasing' && role !== 'requester') return <div className="p-8 text-sm text-ink-muted">Purchasing access is required.</div>
  const requester = role === 'requester'
  return <div className="mx-auto w-full max-w-[1800px] space-y-5 p-6"><header><h1 className="text-xl font-bold text-ink">{requester ? 'My Deliveries' : 'Recorded Purchases'}</h1><p className="mt-1 text-sm text-ink-muted">{requester ? 'Track purchases linked to your requests and mark them delivered when they arrive.' : 'Open a purchase to review its invoice and attachments.'}</p></header><PurchaseHistory /></div>
}
