import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { graphConfig, listDirectoryAudits, listSubscribedSkus, listUsers, M365_SKU_DISPLAY_NAMES, type M365AuditEvent, type M365Company, type M365Sku, type M365User } from '@/lib/server/m365Graph'

export const dynamic = 'force-dynamic'

function db(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Supabase server configuration is missing')
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } })
}

async function requireAdmin(req: NextRequest) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return false
  const client = db()
  const { data, error } = await client.auth.getUser(token)
  return !error && data.user?.email?.trim().toLowerCase() === 'admin@afstransco.com'
}

type LicenseRow = { id: string; account_id: string; display_name: string | null; email_address: string | null; license_plan: string | null; status: string | null; company: string | null; created_date: string | null; notes: string | null }

function userEmails(user: M365User) {
  const aliases = (user.proxyAddresses ?? []).map(value => value.replace(/^smtp:/i, '').trim())
  return [user.mail, user.userPrincipalName, ...(user.otherMails ?? []), ...aliases]
    .filter((value): value is string => !!value).map(value => value.trim().toLowerCase())
}
function emailOf(user: M365User, domain: string) {
  return userEmails(user).find(value => value.endsWith(`@${domain}`)) ?? userEmails(user)[0] ?? ''
}
function isCompanyUser(user: M365User, domain: string) { return userEmails(user).some(value => value.endsWith(`@${domain}`)) }
function clean(value: string | null | undefined) { return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ') }
function planTokens(value: string | null | undefined) { return clean(value).replace(/[^a-z0-9]+/g, '') }

function planKeys(value: string | null | undefined) {
  const token = planTokens(value)
  const keys: string[] = []
  if (token.includes('businesspremium') || token === 'spb') keys.push('businesspremium')
  if (token.includes('businessstandard') || token === 'o365businesspremium') keys.push('businessstandard')
  if (token.includes('businessbasic') || token === 'o365businessessentials') keys.push('businessbasic')
  if (token.includes('powerautomatefree') || token === 'flowfree') keys.push('powerautomatefree')
  if (token.includes('exchangeonlineplan1') || token === 'exchangestandard') keys.push('exchangeonlineplan1')
  return [...new Set(keys)]
}

function planMatches(local: string | null, graphPlans: string[]) {
  const localKeys = planKeys(local)
  const graphKeys = [...new Set(graphPlans.flatMap(planKeys))]
  if (!localKeys.length || !graphKeys.length) return null
  return localKeys.length === graphKeys.length && localKeys.every(key => graphKeys.includes(key))
}

function operationDate(notes: string | null | undefined) {
  return notes?.match(/M365 operation (\d{4}-\d{2}-\d{2})/)?.[1] ?? ''
}

function preferredLocal(rows: LicenseRow[], email: string) {
  return [...rows].sort((a, b) => {
    const dateOrder = operationDate(b.notes).localeCompare(operationDate(a.notes))
    if (dateOrder) return dateOrder
    const exactEmailOrder = Number(clean(b.email_address) === clean(email)) - Number(clean(a.email_address) === clean(email))
    if (exactEmailOrder) return exactEmailOrder
    const activeOrder = Number(clean(b.status) === 'active') - Number(clean(a.status) === 'active')
    if (activeOrder) return activeOrder
    return b.account_id.localeCompare(a.account_id, undefined, { numeric: true })
  })[0] ?? null
}

function relevantAuditEvents(events: M365AuditEvent[], users: M365User[]) {
  const ids = new Set(users.map(user => user.id))
  const relevant = events.filter(event => {
    if (!event.targetResources?.some(target => target.id && ids.has(target.id))) return false
    const activity = clean(event.activityDisplayName)
    const properties = event.targetResources?.flatMap(target => target.modifiedProperties ?? []).map(property => clean(property.displayName)) ?? []
    const emailChanged = properties.some(property => ['mail', 'userprincipalname', 'proxyaddresses', 'othermails'].includes(property))
    const accountDisabled = properties.includes('accountenabled')
    return activity.includes('add user') || activity.includes('create user') || activity.includes('delete user') ||
      activity.includes('remove license') || activity.includes('revoke license') || activity.includes('assign license') ||
      activity.includes('update user license') || activity.includes('change user license') ||
      (activity.includes('update user') && (emailChanged || accountDisabled))
  })
  const unique = new Map<string, M365AuditEvent>()
  for (const event of relevant) {
    const target = event.targetResources?.map(item => item.userPrincipalName ?? item.displayName ?? item.id ?? '').sort().join('|') ?? ''
    const actor = event.initiatedBy?.user?.userPrincipalName ?? event.initiatedBy?.app?.displayName ?? ''
    const timestamp = event.activityDateTime ? new Date(event.activityDateTime).toISOString().slice(0, 19) : ''
    const key = `${timestamp}|${clean(event.activityDisplayName)}|${target}|${actor}`
    if (!unique.has(key)) unique.set(key, event)
  }
  return [...unique.values()].sort((a, b) => (b.activityDateTime ?? '').localeCompare(a.activityDateTime ?? '')).map(event => {
    const activity = clean(event.activityDisplayName)
    const properties = event.targetResources?.flatMap(target => target.modifiedProperties ?? []).map(property => clean(property.displayName)) ?? []
    const kind = activity.includes('add user') || activity.includes('create user') ? 'created' :
      activity.includes('delete user') ? 'deleted' :
      activity.includes('remove license') || activity.includes('revoke license') || activity.includes('assign license') || activity.includes('license') ? 'license' :
      properties.some(property => ['mail', 'userprincipalname', 'proxyaddresses', 'othermails'].includes(property)) ? 'email' : 'changed'
    return { ...event, audit_kind: kind }
  })
}

export async function GET(req: NextRequest) {
  if (!(await requireAdmin(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const requestedDays = Number(req.nextUrl.searchParams.get('days') ?? '30')
  const requestedCompany = (req.nextUrl.searchParams.get('company') ?? 'AFS').toUpperCase()
  const company = (requestedCompany === 'TNT' || requestedCompany === 'ZFS' ? requestedCompany : 'AFS') as M365Company
  const days = Number.isFinite(requestedDays) ? Math.min(Math.max(Math.trunc(requestedDays), 1), 90) : 30
  const effectiveDays = Math.min(days, 30)

  try {
    const since = new Date(Date.now() - effectiveDays * 24 * 60 * 60 * 1000)
    const config = graphConfig(company)
    const [localResult, allUsers, skus, audits] = await Promise.all([
      db().from('licenses').select('id,account_id,display_name,email_address,license_plan,status,company,created_date,notes').eq('company', company).order('account_id'),
      listUsers(company), listSubscribedSkus(company), listDirectoryAudits(since, company),
    ])
    if (localResult.error) throw new Error('Unable to read local license records')
    const users = allUsers.filter(user => isCompanyUser(user, config.domain))
    // Unlicensed users do not represent an active subscription and are
    // intentionally excluded from comparison counts.
    const licensedUsers = users.filter(user => (user.assignedLicenses?.length ?? 0) > 0)

    const local = (localResult.data ?? []) as LicenseRow[]
    const byEmail = new Map<string, LicenseRow[]>()
    for (const row of local) {
      const key = clean(row.email_address)
      if (key) byEmail.set(key, [...(byEmail.get(key) ?? []), row])
    }
    const skuMap = new Map(skus.map(sku => [sku.skuId.toLowerCase(), sku]))
    const matchedLocalIds = new Set<string>()
    const comparisons = licensedUsers.map(user => {
      const email = emailOf(user, config.domain)
      const candidates = [...new Map(userEmails(user).flatMap(key => byEmail.get(clean(key)) ?? []).map(row => [row.id, row])).values()]
      const row = preferredLocal(candidates, email)
      if (row) matchedLocalIds.add(row.id)
      const graphPlans = (user.assignedLicenses ?? []).map(license => {
        const sku = skuMap.get((license.skuId ?? '').toLowerCase())
        const code = sku?.skuPartNumber ?? license.skuId
        return code ? M365_SKU_DISPLAY_NAMES[code.toUpperCase()] ?? code : null
      }).filter((value): value is string => !!value)
      const localActive = row ? clean(row.status) === 'active' : null
      const graphActive = user.accountEnabled !== false && graphPlans.length > 0
      const planStatus = row ? planMatches(row.license_plan, graphPlans) : null
      return {
        graph_user_id: user.id, email: email || null,
        graph_name: user.displayName ?? ([user.givenName, user.surname].filter(Boolean).join(' ') || null),
        graph_created_at: user.createdDateTime ?? null, graph_account_enabled: user.accountEnabled ?? null,
        graph_plans: graphPlans, local: row, local_match_count: candidates.length,
        plan_status: planStatus === true ? 'match' : planStatus === false ? 'mismatch' : 'unverified',
        result: !row ? 'microsoft_only' : localActive !== graphActive ? 'active_status_mismatch' : planStatus === false ? 'plan_mismatch' : planStatus === null ? 'plan_unverified' : 'match',
      }
    })
    const knownGraphEmails = new Set(users.flatMap(userEmails))
    const dbOnly = local.filter(row => !matchedLocalIds.has(row.id) && !knownGraphEmails.has(clean(row.email_address))).map(row => ({ result: 'database_only', local: row }))
    const allComparisons = [...comparisons, ...dbOnly]
    const summary = allComparisons.reduce<Record<string, number>>((acc, item) => { acc[item.result] = (acc[item.result] ?? 0) + 1; return acc }, {})

    return NextResponse.json({ tenant_company: company, domain: config.domain, mode: 'dry-run', writes_performed: false, requested_days: days, effective_days: effectiveDays, retention_limited: days > effectiveDays, checked_at: new Date().toISOString(), audit_since: since.toISOString(), summary, comparisons: allComparisons, audit_events: relevantAuditEvents(audits, users).slice(0, 500), sku_catalog: skus })
  } catch (error) {
    console.error('[m365-dry-run]', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'M365 dry run failed' }, { status: 500 })
  }
}
