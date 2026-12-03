'use client'

export const dynamic = 'force-dynamic'

import { useAuth } from '@/app/providers'
import RequestList, { type QueueConfig } from '@/components/RequestList'

const config: QueueConfig = {
  title: 'Bookkeeping Queue',
  subtitle: 'Purchases that need accounting or customer billing.',
  scope: 'all',
  baseStatusFilter: ['awaiting_bookkeeping', 'accounting_recorded'],
  columnSet: 'bookkeeping',
}

export default function BookkeepingPage() {
  const { user, role } = useAuth()
  if (!role || role === 'none') return null

  return <RequestList config={config} role={role} userEmail={user?.email ?? null} />
}
