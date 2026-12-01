import { NextRequest } from 'next/server'
import { authorizeEmployeePortalRequest, portalJsonError } from '@/lib/server/employeePortalAuthorization'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const auth = await authorizeEmployeePortalRequest(req)
  if (!auth) return portalJsonError('Employee portal access denied', 403)
  const company = await auth.db.from('companies').select('id,code,name').eq('id', auth.employee.company_id).maybeSingle()
  if (company.error || !company.data) return portalJsonError('Employee company unavailable', 500)
  return Response.json({ employee: { id: auth.employee.id, name: auth.employee.name, company: company.data } }, {
    headers: { 'Cache-Control': 'no-store' },
  })
}
