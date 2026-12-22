'use client'

import { useEffect, useState } from 'react'
import { DashboardMenu } from '@/app/components/AccountMenu'
import { portalFetch } from '@/lib/employeePortal'

type Access = { email: string; sections: string[]; warehousing: boolean }

export default function PortalDashboardMenu() {
  const [access, setAccess] = useState<Access | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    portalFetch('/api/employee-portal/me/dashboards', { signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (!signal.aborted) setAccess(data) })
      .catch(() => { if (!signal.aborted) setAccess(null) })
    return () => controller.abort()
  }, [])

  return access ? <DashboardMenu {...access} portal /> : null
}
