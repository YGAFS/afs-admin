'use client'

import { useEffect, useState } from 'react'
import PortalHolidaysView from '@/app/portal/components/PortalHolidaysView'
import { portalFetch } from '@/lib/employeePortal'

type PortalMe = { employee: { id: string; name: string; company: { id: string; code: string; name: string } } }

export default function PortalHolidaysPage() {
  const [company, setCompany] = useState<PortalMe['employee']['company'] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    portalFetch('/api/employee-portal/me').then(async response => {
      if (response.status === 401 || response.status === 403) { window.location.replace('/portal/login'); return }
      if (!response.ok) { setError(true); return }
      const result = await response.json() as PortalMe
      setCompany(result.employee.company)
    }).catch(() => setError(true))
  }, [])

  if (error) return <div className="p-8 text-sm text-ink-muted">Unable to load your company holiday schedule.</div>
  if (!company) return <div className="p-8 text-sm text-ink-muted">Loading holiday schedule…</div>
  return <PortalHolidaysView company={company} />
}
