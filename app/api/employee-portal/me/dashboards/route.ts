import type { NextRequest } from 'next/server'
import { authorizeEmployeePortalRequest, portalJsonError } from '@/lib/server/employeePortalAuthorization'
import { loadDashboardAccess } from '@/lib/dashboardAccess'

export async function GET(req: NextRequest) {
  const auth = await authorizeEmployeePortalRequest(req)
  if (!auth?.user.email) return portalJsonError('Employee portal access denied', 403)
  const access = await loadDashboardAccess(auth.db, auth.user.id, auth.user.email)
  if (!access) return portalJsonError('Dashboard access unavailable', 403)
  return Response.json({
    email: auth.user.email, sections: access.sections, warehousing: access.warehousing,
  }, { headers: { 'Cache-Control': 'no-store' } })
}
