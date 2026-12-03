import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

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

export async function PATCH(req: NextRequest) {
  if (!(await isAdmin(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  try {
    const body = await req.json() as { license_id?: string; company?: string; license_plan?: string }
    const licenseId = body.license_id?.trim()
    const company = body.company?.trim().toUpperCase()
    const licensePlan = body.license_plan?.trim()
    if (!licenseId || !licensePlan) return NextResponse.json({ error: 'License and Microsoft plan are required' }, { status: 400 })
    if (company !== 'AFS' && company !== 'TNT' && company !== 'ZFS') return NextResponse.json({ error: 'A valid company is required' }, { status: 400 })

    const client = db()
    const { data: existing, error: lookupError } = await client
      .from('licenses')
      .select('id,company,email_address,license_plan,notes')
      .eq('id', licenseId)
      .maybeSingle()
    if (lookupError) throw new Error(`Unable to read the license record: ${lookupError.message}`)
    if (!existing) return NextResponse.json({ error: 'License record not found' }, { status: 404 })
    if (existing.company !== company) return NextResponse.json({ error: 'License company does not match the selected tenant' }, { status: 400 })

    const operationDate = new Date().toISOString().slice(0, 10)
    const note = `M365 operation ${operationDate}: Registered plan matched to Microsoft plan (${licensePlan}).`
    const notes = [existing.notes?.trim(), note].filter(Boolean).join('\n')
    const { data, error } = await client
      .from('licenses')
      .update({ license_plan: licensePlan, notes })
      .eq('id', licenseId)
      .select('id,email_address,license_plan')
      .single()
    if (error) throw new Error(`Unable to match the license plan: ${error.message}`)

    return NextResponse.json({ ok: true, account: data, previous_plan: existing.license_plan })
  } catch (error) {
    console.error('[m365-plan-match]', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Plan match failed' }, { status: 500 })
  }
}
