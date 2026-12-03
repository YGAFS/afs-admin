import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { graphConfig, listUsers, type M365Company, type M365User } from '@/lib/server/m365Graph'

export const dynamic = 'force-dynamic'

function db(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Supabase server configuration is missing')
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } })
}

async function isAdmin(req: NextRequest) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return false
  const { data, error } = await db().auth.getUser(token)
  return !error && data.user?.email?.trim().toLowerCase() === 'admin@afstransco.com'
}

function userEmails(user: M365User) {
  const aliases = (user.proxyAddresses ?? []).map(value => value.replace(/^smtp:/i, '').trim())
  return [user.mail, user.userPrincipalName, ...(user.otherMails ?? []), ...aliases]
    .filter((value): value is string => !!value).map(value => value.toLowerCase())
}

export async function POST(req: NextRequest) {
  if (!(await isAdmin(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  try {
    const body = await req.json() as { display_name?: string | null; email_address?: string | null; license_plan?: string | null; created_date?: string | null; company?: string | null; graph_user_id?: string | null }
    const company = body.company?.trim().toUpperCase()
    const allowed = company === 'AFS' || company === 'TNT' || company === 'ZFS' ? company : null
    if (!allowed) return NextResponse.json({ error: 'A valid company is required' }, { status: 400 })
    const domain = allowed === 'AFS' ? 'afstransco.com' : allowed === 'TNT' ? 'tnt-expresslines.com' : 'zenithfortio.com'
    const graphCompany = allowed as M365Company
    let graphUser: M365User | null = null
    if (body.graph_user_id?.trim()) {
      const config = graphConfig(graphCompany)
      const users = await listUsers(graphCompany)
      graphUser = users.find(user => user.id === body.graph_user_id?.trim()) ?? null
      if (!graphUser) return NextResponse.json({ error: 'Microsoft account was not found in the selected tenant' }, { status: 404 })
      if (!userEmails(graphUser).some(value => value.endsWith(`@${config.domain}`))) {
        return NextResponse.json({ error: `${allowed} Microsoft account is required` }, { status: 400 })
      }
    }
    const email = (graphUser ? userEmails(graphUser).find(value => value.endsWith(`@${domain}`)) : body.email_address?.trim().toLowerCase())
    if (!email || !email.endsWith(`@${domain}`)) return NextResponse.json({ error: `${allowed} email address is required` }, { status: 400 })
    const client = db()
    // account_id has a table-wide unique constraint, so include TNT/ZFS IDs
    // when allocating the next label even though the imported account is AFS.
    const { data: existing, error: lookupError } = await client.from('licenses').select('account_id')
    if (lookupError) throw new Error(`Unable to read AFS account IDs: ${lookupError.message}`)
    const used = new Set((existing ?? []).map(row => String(row.account_id ?? '').toUpperCase()))
    const prefix = allowed === 'AFS' ? 'A' : allowed === 'TNT' ? 'T' : 'Z'
    const numbers = [...used].map(value => Number(value.match(new RegExp(`^${prefix}-?(\\d+)$`))?.[1] ?? 0))
    let next = Math.max(0, ...numbers) + 1
    let accountId = `${prefix}${String(next).padStart(3, '0')}`
    while (used.has(accountId) && next < 100000) { next += 1; accountId = `${prefix}${String(next).padStart(3, '0')}` }
    const createdDate = (graphUser?.createdDateTime ?? body.created_date)?.trim() ? (graphUser?.createdDateTime ?? body.created_date)!.trim().slice(0, 10) : new Date().toISOString().slice(0, 10)
    const operationDate = new Date().toISOString().slice(0, 10)
    const { data, error } = await client.from('licenses').insert({
      account_id: accountId, display_name: graphUser?.displayName?.trim() || body.display_name?.trim() || null, email_address: email,
      account_type: 'Individual', license_plan: body.license_plan?.trim() || null, monthly_cost_cad: 0,
      status: 'Active', company: allowed, created_date: createdDate,
      notes: `M365 operation ${operationDate}: Registered from Microsoft comparison.`,
    }).select('id,account_id,email_address').single()
    if (error) throw new Error(`Unable to register ${allowed} account: ${error.message}`)
    return NextResponse.json({ ok: true, account: data })
  } catch (error) {
    console.error('[m365-register]', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'M365 account registration failed' }, { status: 500 })
  }
}
