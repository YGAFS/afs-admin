import { createClient } from '@supabase/supabase-js'

// One private marker per purchase, independent of delivery and email status.
const bucket = 'warehousing-ledger'
async function authorize(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return null
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: { user }, error } = await db.auth.getUser(token)
  if (error || !user?.email) return null
  const profile = await db.from('user_profiles').select('status,authz_migrated_at').eq('user_id', user.id).maybeSingle()
  if (profile.error || (profile.data && profile.data.status !== 'active')) return null
  const query = profile.data?.authz_migrated_at
    ? db.from('app_user_roles').select('role').eq('user_id', user.id).eq('app_key', 'warehousing')
    : db.from('app_access').select('role').eq('email', user.email.trim().toLowerCase()).eq('app', 'warehousing')
  const { data } = await query.maybeSingle()
  if (data?.role !== 'admin' && data?.role !== 'bookkeeping') return null
  return { db, user, markers: db.storage.from(bucket) }
}

export async function GET(request: Request) {
  const access = await authorize(request)
  if (!access) return new Response(null, { status: 403 })
  const ids: string[] = []
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await access.markers.list('', { offset, limit: 100, sortBy: { column: 'name', order: 'asc' } })
    if (error) return new Response(null, { status: 503 })
    for (const file of data) if (file.name.endsWith('.json')) ids.push(file.name.slice(0, -5))
    if (data.length < 100) break
  }
  return Response.json(ids, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function PUT(request: Request) {
  const access = await authorize(request)
  if (!access) return new Response(null, { status: 403 })
  const body = await request.json().catch(() => null)
  if (typeof body?.id !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(body.id) || typeof body.recorded !== 'boolean') {
    return new Response(null, { status: 400 })
  }
  const { db, markers, user } = access
  const { data, error } = await db.from('purchases').select('id').eq('id', body.id).maybeSingle()
  if (error || !data) return new Response(null, { status: 404 })
  const path = data.id + '.json'
  const result = body.recorded
    ? await markers.upload(path, JSON.stringify({ by: user.id, at: new Date().toISOString() }), { contentType: 'application/json' })
    : await markers.remove([path])
  if (result.error) return new Response(null, { status: 409 })
  return new Response(null, { status: 204 })
}
