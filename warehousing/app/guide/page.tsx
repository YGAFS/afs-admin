'use client'

import { useAuth } from '../providers'
import { RoleGuide } from '@/components/RoleGuide'

export default function GuidePage() {
  const { role } = useAuth()
  if (!role || role === 'none') return null
  return <div className="max-w-5xl space-y-6 p-6">
    <h1 className="text-2xl font-bold tracking-tight">How to Use &amp; Updates</h1>
    <RoleGuide key={role} role={role} />
  </div>
}
