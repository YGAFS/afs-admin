'use client'

export const dynamic = 'force-dynamic'

import { useAuth } from '@/app/providers'
import PurchaseHistory from '@/components/PurchaseHistory'

export default function PurchasesPage() {
  const { role } = useAuth()
  if (!role || role === 'none') return null
  if (role !== 'bookkeeping' && role !== 'admin' && role !== 'purchasing') return <div className="p-8 text-sm text-ink-muted">Purchasing access is required.</div>
  return <div className="p-6 space-y-5"><header><h1 className="text-xl font-bold text-ink">Recorded Purchases</h1><p className="mt-1 text-sm text-ink-muted">Open a purchase to review its invoice and attachments.</p></header><PurchaseHistory /></div>
}
