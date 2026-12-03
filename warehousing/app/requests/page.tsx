'use client'

export const dynamic = 'force-dynamic'

import { useAuth } from '@/app/providers'
import RequestList, { type QueueConfig } from '@/components/RequestList'

export default function RequestsPage() {
  const { user, role } = useAuth()
  if (!role || role === 'none') return null

  const config: QueueConfig =
    role === 'requester'
      ? { title: 'My Requests', subtitle: 'Purchase requests submitted by you.', scope: 'mine', columnSet: 'purchasing' }
      : { title: 'Purchase Requests', subtitle: 'Review and process all purchase requests.', scope: 'all', columnSet: 'purchasing' }

  return <RequestList config={config} role={role} userEmail={user?.email ?? null} />
}
