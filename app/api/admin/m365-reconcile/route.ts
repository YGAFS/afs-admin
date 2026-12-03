import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export const dynamic = 'force-dynamic'

type Action = 'switch' | 'suspend' | 'delete'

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

function domainFor(company: string) {
  return company === 'AFS' ? 'afstransco.com' : company === 'TNT' ? 'tnt-expresslines.com' : 'zenithfortio.com'
}

function appendNote(existing: string | null | undefined, note: string) {
  return [existing?.trim(), note].filter(Boolean).join('\n')
}

export async function PATCH(req: NextRequest) {
  if (!(await isAdmin(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  try {
    const body = await req.json() as {
      action?: Action
      license_id?: string
      company?: string
      target_email?: string
      target_display_name?: string | null
      target_plan?: string | null
    }
    const action = body.action
    const licenseId = body.license_id?.trim()
    const company = body.company?.trim().toUpperCase()
    if (!licenseId || !action || !['switch', 'suspend', 'delete'].includes(action)) {
      return NextResponse.json({ error: 'A valid action and registered account are required' }, { status: 400 })
    }
    if (company !== 'AFS' && company !== 'TNT' && company !== 'ZFS') {
      return NextResponse.json({ error: 'A valid company is required' }, { status: 400 })
    }

    const client = db()
    const { data: existing, error: lookupError } = await client
      .from('licenses')
      .select('id,company,email_address,display_name,license_plan,status,notes')
      .eq('id', licenseId)
      .maybeSingle()
    if (lookupError) throw new Error(`Unable to read the license record: ${lookupError.message}`)
    if (!existing) return NextResponse.json({ error: 'License record not found' }, { status: 404 })
    if (existing.company !== company) return NextResponse.json({ error: 'License company does not match the selected tenant' }, { status: 400 })

    const operationDate = new Date().toISOString().slice(0, 10)
    if (action === 'delete') {
      const { error } = await client.from('licenses').delete().eq('id', licenseId)
      if (error) throw new Error(`Unable to delete the registered account: ${error.message}`)
      return NextResponse.json({ ok: true, action, previous_email: existing.email_address })
    }

    if (action === 'suspend') {
      const note = `M365 operation ${operationDate}: Register-only account suspended because it was not found in Microsoft (${existing.email_address ?? 'no email'}).`
      const { data, error } = await client.from('licenses').update({ status: 'Inactive', notes: appendNote(existing.notes, note) }).eq('id', licenseId).select('id,email_address,status,notes').single()
      if (error) throw new Error(`Unable to suspend the registered account: ${error.message}`)
      return NextResponse.json({ ok: true, action, account: data })
    }

    const email = body.target_email?.trim().toLowerCase()
    const domain = domainFor(company)
    if (!email || !email.endsWith(`@${domain}`)) return NextResponse.json({ error: `A ${company} Microsoft account from ${domain} is required` }, { status: 400 })
    const { data: duplicate, error: duplicateError } = await client.from('licenses').select('id').eq('company', company).eq('email_address', email).neq('id', licenseId).maybeSingle()
    if (duplicateError) throw new Error(`Unable to check the target account: ${duplicateError.message}`)
    if (duplicate) return NextResponse.json({ error: 'That Microsoft account is already registered' }, { status: 409 })
    const targetName = body.target_display_name?.trim() || null
    const targetPlan = body.target_plan?.trim() || null
    const note = `M365 operation ${operationDate}: Register-only account switched from ${existing.email_address ?? 'no email'} to ${email}.`
    const { data, error } = await client.from('licenses').update({
      email_address: email,
      display_name: targetName,
      license_plan: targetPlan,
      status: 'Active',
      notes: appendNote(existing.notes, note),
    }).eq('id', licenseId).select('id,email_address,display_name,license_plan,status,notes').single()
    if (error) throw new Error(`Unable to switch the registered account: ${error.message}`)
    return NextResponse.json({ ok: true, action, account: data })
  } catch (error) {
    console.error('[m365-reconcile]', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Account reconciliation failed' }, { status: 500 })
  }
}
