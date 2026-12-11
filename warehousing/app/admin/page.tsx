'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { createClient } from '@supabase/supabase-js'
import { useAuth, type Role } from '@/app/providers'
import type { UiLanguage } from '@/lib/i18n'
import AdminWorkspace, { type AdminWorkspaceSection } from '@/components/workspaces/AdminWorkspace'
import RequestList from '@/components/RequestList'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder'
)

const ROLES: { key: Role; label: string }[] = [
  { key: 'admin', label: 'Admin' },
  { key: 'bookkeeping', label: 'Bookkeeping' },
  { key: 'requester', label: 'Warehouse Manager' },
  { key: 'purchasing', label: 'Office' },
  { key: 'operations', label: 'Accounting Manager' },
]

export default function AdminPage() {
  const searchParams = useSearchParams()
  const { locale, canManageLocale, isSuperAdmin, setLocale } = useAuth()
  const { user, role } = useAuth()
  const requestedSection = searchParams.get('section')
  const section: AdminWorkspaceSection = requestedSection === 'requests' || requestedSection === 'record' || requestedSection === 'history' || requestedSection === 'administration' || requestedSection === 'guide'
    ? requestedSection
    : 'overview'
  const direct = searchParams.get('source') === 'direct'

  const settings = isSuperAdmin ? (
    <>
      <Link href="/admin/categories" className="inline-block text-sm text-ink-muted hover:text-ink underline">
        Manage purchase categories -&gt;
      </Link>
      <LanguagePanel locale={locale} canManageLocale={canManageLocale} setLocale={setLocale} />
      <BookkeepingEmailPanel locale={locale} />
      <PaymentMethodsPanel />
      <RoleAccessPanel locale={locale} />
    </>
  ) : (
    <div className="bg-white rounded-xl border border-line-soft p-6 text-sm text-ink-muted">
      You do not have access to this page.
    </div>
  )

  if (!role || role === 'none') return null
  if (role !== 'admin') return <div className="p-8 text-sm text-ink-muted">Admin access is required.</div>
  if (section === 'requests') return <RequestList config={{ title: 'Purchase Requests', subtitle: 'Select a request to review it and record the completed purchase.', scope: 'all', columnSet: 'purchasing' }} role={role} userEmail={user?.email ?? null} />

  return (
    <AdminWorkspace section={section} direct={direct} settings={settings} />
  )
}

type ManagedPaymentMethod = { id: string; company_id: 'afs' | 'tnt' | 'zfs'; label: string; notes: string | null; card_name: string; last4: string }

function splitCardLabel(label: string) {
  const match = label.match(/^(.*?)\s+[•●*xX]{2,}\s*(\d{4})$/)
  return match ? { card_name: match[1].trim(), last4: match[2] } : { card_name: label.trim(), last4: '' }
}

function normalizeFacilityLinks(value: string) {
  const facilities = value.split(/[,;\n]+/).map(name => name.trim()).filter(Boolean)
  return [...new Map(facilities.map(name => [name.toLocaleLowerCase(), name])).values()].join(', ')
}

function PaymentMethodsPanel() {
  const [rows, setRows] = useState<ManagedPaymentMethod[]>([])
  const [companyId, setCompanyId] = useState<ManagedPaymentMethod['company_id']>('afs')
  const [label, setLabel] = useState('')
  const [last4, setLast4] = useState('')
  const [facility, setFacility] = useState('')
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => { void load() }, [])

  async function load() {
    const { data, error: loadError } = await supabase.from('payment_methods').select('id,company_id,label,notes').order('company_id').order('label')
    if (loadError) setError(loadError.message)
    else setRows(((data as Array<Omit<ManagedPaymentMethod, 'card_name' | 'last4'>>) ?? []).map(row => ({ ...row, ...splitCardLabel(row.label) })))
  }

  async function addCard() {
    if (!label.trim() || !/^\d{4}$/.test(last4)) {
      setError('Enter a card name and exactly four digits.')
      return
    }
    setSaving(true); setError(null); setMessage(null)
    const { error: insertError } = await supabase.from('payment_methods').insert({
      company_id: companyId,
      label: `${label.trim()} •••• ${last4}`,
      holder_name: label.trim(),
      card_brand: null,
      bank_name: null,
      is_auto: true,
      notes: normalizeFacilityLinks(facility) || null,
    })
    setSaving(false)
    if (insertError) { setError(insertError.message); return }
    setLabel(''); setLast4(''); setFacility(''); setMessage('Card added.')
    await load()
  }

  async function saveRow(row: ManagedPaymentMethod) {
    if (!row.card_name.trim() || (row.last4 && !/^\d{4}$/.test(row.last4))) {
      setError('Enter a card name and either no digits or exactly four digits.')
      return
    }
    setBusyId(row.id); setError(null); setMessage(null)
    const cardName = row.card_name.trim()
    const { error: saveError } = await supabase.from('payment_methods').update({ company_id: row.company_id, label: row.last4 ? `${cardName} •••• ${row.last4}` : cardName, notes: normalizeFacilityLinks(row.notes ?? '') || null }).eq('id', row.id)
    setBusyId(null)
    if (saveError) { setError(saveError.message); return }
    setMessage('Card settings saved.')
    await load()
  }

  async function deleteRow(row: ManagedPaymentMethod) {
    if (!window.confirm(`Remove ${row.label}? Existing purchases will keep their saved card snapshot.`)) return
    setBusyId(row.id); setError(null); setMessage(null)
    const { error: deleteError } = await supabase.from('payment_methods').delete().eq('id', row.id)
    setBusyId(null)
    if (deleteError) { setError(deleteError.message); return }
    setRows(current => current.filter(value => value.id !== row.id))
    setMessage('Card removed.')
  }

  function patchRow(id: string, patch: Partial<ManagedPaymentMethod>) {
    setRows(current => current.map(row => row.id === id ? { ...row, ...patch } : row))
  }

  const inputClass = 'min-w-0 rounded-lg border border-line px-3 py-2 text-sm'
  return <section className="space-y-4 rounded-xl border border-line-soft bg-white p-6">
    <div><h2 className="text-sm font-semibold text-ink">Purchase Cards</h2><p className="mt-0.5 text-xs text-ink-faint">Save company cards by their last four digits. No full card number is stored. Enter one or more facility names, separated by commas, to link a card to multiple warehouses.</p></div>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <select aria-label="Company" value={companyId} onChange={event => setCompanyId(event.target.value as ManagedPaymentMethod['company_id'])} className={inputClass}><option value="afs">AFS</option><option value="tnt">TNT</option><option value="zfs">ZFS</option></select>
      <input aria-label="Card name" value={label} onChange={event => setLabel(event.target.value)} placeholder="RBC Business Visa" className={inputClass} />
      <input aria-label="Card last four digits" inputMode="numeric" maxLength={4} value={last4} onChange={event => setLast4(event.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="Last 4 digits" className={inputClass} />
      <input aria-label="Linked facilities" value={facility} onChange={event => setFacility(event.target.value)} placeholder="Facilities (e.g. Cambridge, Surrey)" className={inputClass} />
    </div>
    <button type="button" onClick={addCard} disabled={saving} className="rounded-lg bg-ink px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving ? 'Adding...' : 'Add Card'}</button>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {message && <p role="status" className="text-sm text-green-700">{message}</p>}
    <div className="space-y-2">
      {rows.map(row => <div key={row.id} className="grid gap-2 rounded-lg border border-line-soft p-3 sm:grid-cols-[110px_minmax(150px,1fr)_minmax(100px,.55fr)_minmax(130px,.8fr)_auto_auto]">
        <select aria-label="Card company" value={row.company_id} onChange={event => patchRow(row.id, { company_id: event.target.value as ManagedPaymentMethod['company_id'] })} className={inputClass}><option value="afs">AFS</option><option value="tnt">TNT</option><option value="zfs">ZFS</option></select>
        <input aria-label="Card name" value={row.card_name} onChange={event => patchRow(row.id, { card_name: event.target.value })} className={inputClass} />
        <input aria-label="Card last four digits" inputMode="numeric" maxLength={4} value={row.last4} onChange={event => patchRow(row.id, { last4: event.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="Last 4 digits" className={inputClass} />
        <input aria-label="Linked facilities" value={row.notes ?? ''} onChange={event => patchRow(row.id, { notes: event.target.value })} placeholder="Facilities (e.g. Cambridge, Surrey)" className={inputClass} />
        <button type="button" onClick={() => saveRow(row)} disabled={busyId === row.id} className="rounded-lg bg-ink px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Save</button>
        <button type="button" onClick={() => void deleteRow(row)} disabled={busyId === row.id} className="rounded-lg border border-line px-3 py-2 text-xs text-red-700 disabled:opacity-50">Remove</button>
      </div>)}
      {!rows.length && <p className="text-sm text-ink-faint">No purchase cards configured.</p>}
    </div>
  </section>
}

function LanguagePanel({ locale, canManageLocale, setLocale }: { locale: UiLanguage; canManageLocale: boolean; setLocale: (locale: UiLanguage) => Promise<boolean> }) {
  const [value, setValue] = useState<UiLanguage>(locale)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setValue(locale)
  }, [locale])

  async function save() {
    setSaving(true)
    setSaved(false)
    const ok = await setLocale(value)
    setSaving(false)
    setSaved(ok)
  }

  return (
    <div className="bg-white rounded-xl border border-line-soft p-6">
      <h2 className="text-sm font-semibold text-ink mb-0.5">Language</h2>
      <p className="text-xs text-ink-faint mb-3">
        English is the only supported UI language.
      </p>
      <div className="flex items-center gap-2">
        <select
          disabled={!canManageLocale || saving}
          value={value}
          onChange={e => setValue(e.target.value as UiLanguage)}
          className="border border-line rounded-lg px-3 py-2 text-sm"
        >
          <option value="en">English</option>
        </select>
        <button
          onClick={save}
          disabled={!canManageLocale || saving}
          className="px-3 py-1.5 text-xs text-white bg-ink rounded-lg hover:bg-ink/90 disabled:bg-ink-faint"
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
        {saved && <span className="text-xs text-signal-pos">Saved ✓</span>}
      </div>
    </div>
  )
}

function BookkeepingEmailPanel({ locale }: { locale: UiLanguage }) {
  const [value, setValue] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    supabase.from('warehousing_settings').select('value').eq('key', 'bookkeeping_email').maybeSingle()
      .then(({ data }) => { setValue(data?.value ?? ''); setLoading(false) })
  }, [])

  async function save() {
    setSaving(true)
    setSaved(false)
    const { error } = await supabase
      .from('warehousing_settings')
      .upsert({ key: 'bookkeeping_email', value: value.trim() }, { onConflict: 'key' })
    setSaving(false)
    setSaved(!error)
  }

  return (
    <div className="bg-white rounded-xl border border-line-soft p-6">
      <h2 className="text-sm font-semibold text-ink mb-0.5">Bookkeeping Email</h2>
      <p className="text-xs text-ink-faint mb-3">
        Email recipient used by the "Send to Bookkeeping" action.
      </p>
      {loading ? (
        <p className="text-sm text-ink-faint">Loading...</p>
      ) : (
        <div className="flex items-center gap-2">
          <input
            type="email"
            value={value}
            onChange={e => setValue(e.target.value)}
            placeholder="bookkeeping@afstransco.com"
            className="flex-1 border border-line rounded-lg px-3 py-2 text-sm"
          />
          <button onClick={save} disabled={saving} className="px-3 py-1.5 text-xs text-white bg-ink rounded-lg hover:bg-ink/90 disabled:bg-ink-faint">
            {saving ? 'Saving...' : 'Save'}
          </button>
          {saved && <span className="text-xs text-signal-pos">Saved ✓</span>}
        </div>
      )}
    </div>
  )
}

interface AuthUser {
  user_id: string
  email: string
  created_at: string
  role: Role | null
  source: 'uuid' | 'legacy'
}

interface UserRow { user_id: string; email: string; role: Role | null; saving: boolean; saved: boolean }

function RoleAccessPanel({ locale }: { locale: UiLanguage }) {
  const [rows, setRows] = useState<Record<string, UserRow>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    load()
  }, [])

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) {
        setError('You must be signed in.')
        return
      }

      const usersRes = await fetch('/api/admin/users', {
        headers: { Authorization: `Bearer ${token}` },
      })
      const body: unknown = await usersRes.json().catch(() => null)

      if (!usersRes.ok) {
        const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
          ? body.error
          : `Failed to load users (${usersRes.status})`
        setError(message)
        return
      }

      if (!body || typeof body !== 'object' || !('users' in body) || !Array.isArray(body.users)) {
        throw new Error('Invalid user list response')
      }

      const next: Record<string, UserRow> = {}
      for (const user of body.users) {
        if (!user || typeof user !== 'object' || typeof user.user_id !== 'string' || !user.user_id || typeof user.email !== 'string' || !user.email) {
          throw new Error('Invalid user list row')
        }
        next[user.user_id] = { user_id: user.user_id, email: user.email, role: typeof user.role === 'string' ? user.role as Role : null, saving: false, saved: false }
      }
      setRows(next)
    } catch {
      setError('Failed to load users.')
    } finally {
      setLoading(false)
    }
  }

  function updateRow(userId: string, patch: Partial<UserRow>) {
    setRows(r => ({ ...r, [userId]: { ...r[userId], ...patch, saved: false } }))
  }

  async function save(userId: string) {
    const row = rows[userId]
    if (!row) return
    updateRow(userId, { saving: true })

    if (row.role === null) {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) {
        updateRow(userId, { saving: false, saved: false })
        return
      }

      const response = await fetch('/api/admin/users', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ user_id: userId, app: 'warehousing' }),
      })
      updateRow(userId, { saving: false, saved: response.ok })
      return
    }

    const { data: sessionData } = await supabase.auth.getSession()
    const token = sessionData.session?.access_token
    if (!token) {
      updateRow(userId, { saving: false, saved: false })
      return
    }

    const response = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ user_id: userId, app: 'warehousing', role: row.role }),
    })
    updateRow(userId, { saving: false, saved: response.ok })
  }

  if (loading) {
    return <div className="bg-white rounded-xl border border-line-soft p-6"><p className="text-sm text-ink-faint">Loading users...</p></div>
  }

  if (error) {
    return <div className="bg-white rounded-xl border border-line-soft p-6"><h2 className="text-sm font-semibold text-ink mb-1">User Access</h2><p className="text-xs text-signal-neg">{error}</p></div>
  }

  return (
    <div className="bg-white rounded-xl border border-line-soft p-6">
      <h2 className="text-sm font-semibold text-ink mb-0.5">User Access</h2>
      <p className="text-xs text-ink-faint mb-4">
        Assign Warehousing access and roles per account. Accounts without a role cannot access the app.
      </p>

      <div className="space-y-2">
        {Object.values(rows).map(row => (
          <div key={row.email} className="flex items-center justify-between gap-3 border border-line-soft rounded-lg px-4 py-3">
            <span className="text-sm text-ink truncate">{row.email}</span>
            <div className="flex items-center gap-3 shrink-0">
              {row.saved && <span className="text-xs text-signal-pos">Saved ✓</span>}
              <select
                value={row.role ?? ''}
                onChange={e => updateRow(row.user_id, { role: (e.target.value || null) as Role | null })}
                className="border border-line rounded-lg px-2 py-1.5 text-sm"
              >
                <option value="">-- No Access --</option>
                {ROLES.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}
              </select>
              <button
                onClick={() => save(row.user_id)}
                disabled={row.saving}
                className="px-3 py-1.5 text-xs text-white bg-ink rounded-lg hover:bg-ink/90 disabled:bg-ink-faint transition-colors"
              >
                {row.saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
