'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { useAuth, useLocale } from '@/app/providers'
import { t, type Locale } from '@/lib/i18n'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { isWarehousingRole, WAREHOUSING_ROLE_OPTIONS, type WarehousingRole } from '@/lib/warehousingRoles'

const SECTIONS: { key: string; label: string }[] = [
  { key: 'hr', label: 'HR / Attendance' },
  { key: 'utilities', label: 'Utility Dashboard' },
  { key: 'licenses', label: 'Licenses' },
  { key: 'assets', label: 'Assets' },
  { key: 'supplies', label: 'Supplies' },
  { key: 'admin', label: 'Admin / Settings' },
]

export default function AdminPage() {
  const { locale, setLocale } = useLocale()
  const { user, isSuperAdmin, loading } = useAuth()
  // Access is role-based. The legacy admin email remains supported because
  // the provider resolves it to super-admin access for unmigrated accounts.
  const isAdminOwner = isSuperAdmin

  const languages: { code: Locale; label: string; flag: string }[] = [
    { code: 'en', label: t('settings.lang.en', locale), flag: '🇺🇸' },
    { code: 'ko', label: t('settings.lang.ko', locale), flag: '🇰🇷' },
  ]

  return (
    <div className="p-6 max-w-xl">
      <h1 className="text-xl font-bold text-gray-800 mb-1">{t('settings.title', locale)}</h1>
      <p className="text-sm text-gray-400 mb-6">{t('nav.admin', locale)}</p>

      {!loading && !isAdminOwner && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          This Admin page is restricted to super administrators.
        </div>
      )}

      {isAdminOwner && isSuperAdmin && (
        <div className="bg-white rounded-xl shadow border border-gray-100 p-6">
          <h2 className="text-sm font-semibold text-gray-700 mb-0.5">{t('settings.language', locale)}</h2>
          <p className="text-xs text-gray-400 mb-4">{t('settings.language.desc', locale)}</p>
          <div className="flex gap-3">
            {languages.map(lang => (
              <button
                key={lang.code}
                onClick={() => setLocale(lang.code)}
                className={`flex items-center gap-2.5 px-5 py-3 rounded-xl border-2 text-sm font-medium transition-colors ${
                  locale === lang.code
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-gray-200 text-gray-600 hover:border-gray-300 hover:bg-gray-50'
                }`}
              >
                <span className="text-lg">{lang.flag}</span>
                {lang.label}
                {locale === lang.code && <span className="ml-1 text-blue-500">✓</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {isAdminOwner && isSuperAdmin && (
        <div className="mt-6">
          <UserAccessPanel />
        </div>
      )}
      {isAdminOwner && isSuperAdmin && <Link href="/admin/pto-policy" className="mt-6 block rounded-xl border border-line-soft bg-white p-5 text-sm font-semibold text-ink shadow-sm hover:bg-pill">Manage company PTO policies <span className="text-ink-muted">→</span></Link>}
      {isAdminOwner && isSuperAdmin && <Link href="/admin/employees" className="mt-6 block rounded-xl border border-line-soft bg-white p-5 text-sm font-semibold text-ink shadow-sm hover:bg-pill">Employee Portal accounts <span className="text-ink-muted">→</span></Link>}
    </div>
  )
}

type AdminEmailNotification = { id: string; bill_id: string; bill_name: string; status: 'queued' | 'sending' | 'sent' | 'failed'; created_at: string; sent_at: string | null }
type AdminEmailThread = { id: string; subject: string; sender_email: string; created_at: string }

function UtilityEmailAdminPanel() {
  const [thread, setThread] = useState<AdminEmailThread | null>(null)
  const [notifications, setNotifications] = useState<AdminEmailNotification[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function load() {
    const session = (await supabase.auth.getSession()).data.session
    if (!session?.access_token) return
    const response = await fetch('/api/utility/email-thread', { headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store' })
    if (!response.ok) return
    const data = await response.json() as { thread: AdminEmailThread | null; notifications?: AdminEmailNotification[] }
    setThread(data.thread); setNotifications(data.notifications ?? [])
  }

  useEffect(() => { load() }, [])

  async function call(action: 'root' | 'retry', billId?: string) {
    const session = (await supabase.auth.getSession()).data.session
    if (!session?.access_token) { setMessage('Please sign in again.'); return }
    setBusy(true); setMessage('')
    const response = await fetch('/api/utility/email-thread', {
      method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, billId, version: action === 'retry' ? `manual-retry:${Date.now()}` : undefined }),
    })
    const text = await response.text()
    let data: { error?: string } = {}
    try { data = text ? JSON.parse(text) as { error?: string } : {} } catch { data = { error: text } }
    setMessage(response.ok ? (action === 'root' ? 'Monthly root email sent.' : 'Email resent.') : (data.error ?? `Request failed (${response.status})`))
    await load(); setBusy(false)
  }

  const sent = notifications.filter(notification => notification.status === 'sent')
  return (
    <section className="mt-6 rounded-xl border border-line-soft bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Utility email thread</h2>
          <p className="mt-1 text-xs text-ink-muted">Monthly root email, resend controls, and delivery history.</p>
        </div>
        {!thread && <button onClick={() => call('root')} disabled={busy} className="rounded-lg bg-ink px-3 py-2 text-xs font-semibold text-white hover:bg-ink/90 disabled:opacity-50">{busy ? 'Sending…' : 'Send monthly root'}</button>}
      </div>
      {thread ? (
        <>
          <div className="mt-4 rounded-lg bg-pill px-3 py-2 text-xs text-ink-muted"><span className="font-semibold text-ink">Root sent:</span> {thread.subject}</div>
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-medium text-ink">Sent in this thread: {sent.length + 1} emails</summary>
            <div className="mt-2 space-y-2 border-l-2 border-line pl-3 text-sm">
              <div className="text-ink-muted">Monthly root email</div>
              {sent.length ? sent.map(notification => (
                <div key={notification.id} className="flex items-center justify-between gap-3">
                  <span className="text-ink">{notification.bill_name}</span>
                  <button onClick={() => { if (window.confirm(`Resend ${notification.bill_name}?`)) call('retry', notification.bill_id) }} disabled={busy} className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50">Resend</button>
                </div>
              )) : <div className="text-ink-faint">No bill notifications yet.</div>}
            </div>
          </details>
        </>
      ) : <p className="mt-4 text-xs text-ink-faint">No monthly thread has been sent yet.</p>}
      {message && <p className="mt-3 text-xs text-ink-muted">{message}</p>}
    </section>
  )
}

interface AuthUser {
  user_id: string
  email: string
  created_at: string
  sections: string[]
  source: 'uuid' | 'legacy'
}

interface UserRow {
  user_id: string
  email: string
  fullAccess: boolean
  sections: Set<string>
  sectionsDirty: boolean
  warehousingRole: WarehousingRole | null
  savedWarehousingRole: WarehousingRole | null
  inactive: boolean
  saveError: string | null
  saving: boolean
  saved: boolean
}

function UserAccessPanel() {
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
        setError('Not signed in.')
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
        const allowed = Array.isArray(user.sections) ? user.sections : []
        const role = isWarehousingRole(user.warehousing_role) ? user.warehousing_role : null
        next[user.user_id] = {
          user_id: user.user_id,
          email: user.email,
          fullAccess: SECTIONS.every(s => allowed.includes(s.key)),
          sections: new Set(allowed),
          sectionsDirty: false,
          warehousingRole: role,
          savedWarehousingRole: role,
          inactive: typeof user.status === 'string' && user.status !== 'active',
          saveError: null,
          saving: false,
          saved: false,
        }
      }
      setRows(next)
    } catch {
      setError('Failed to load users.')
    } finally {
      setLoading(false)
    }
  }

  function updateRow(userId: string, patch: Partial<UserRow>) {
    setRows(r => ({ ...r, [userId]: { ...r[userId], saved: false, saveError: null, ...patch } }))
  }

  async function save(userId: string) {
    const row = rows[userId]
    if (!row || row.saving) return
    const roleChanged = row.warehousingRole !== row.savedWarehousingRole
    if (!row.sectionsDirty && !roleChanged) return
    updateRow(userId, { saving: true })

    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) throw new Error('Sign in before saving access changes.')

      const response = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          ...(row.sectionsDirty && { sections: row.fullAccess ? SECTIONS.map(section => section.key) : Array.from(row.sections) }),
          ...(roleChanged && { warehousing_role: row.warehousingRole }),
        }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string; sections_saved?: boolean } | null
        updateRow(userId, {
          saving: false,
          sectionsDirty: row.sectionsDirty && !body?.sections_saved,
          saveError: body?.error ?? 'Could not save access changes.',
        })
        return
      }
      updateRow(userId, { saving: false, saved: true, sectionsDirty: false, savedWarehousingRole: row.warehousingRole })
    } catch (error) {
      updateRow(userId, { saving: false, saveError: error instanceof Error ? error.message : 'Could not save access changes.' })
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-xl shadow border border-gray-100 p-6">
        <p className="text-sm text-gray-400">Loading users…</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="bg-white rounded-xl shadow border border-gray-100 p-6">
        <h2 className="text-sm font-semibold text-gray-700 mb-1">User Access</h2>
        <p className="text-xs text-red-500">{error}</p>
      </div>
    )
  }

  return (
    <div className="bg-white rounded-xl shadow border border-gray-100 p-6">
      <h2 className="text-sm font-semibold text-gray-700 mb-0.5">User Access</h2>
      <p className="text-xs text-gray-400 mb-4">
        Full Access covers Intranet sections. Assign a Warehousing role separately.
      </p>

      <div className="space-y-4">
        {Object.values(rows).map(row => (
          <div key={row.user_id} className="border border-gray-100 rounded-lg p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium text-gray-800">{row.email}</span>
              <div className="flex items-center gap-3">
                {row.saved && <span className="text-xs text-emerald-600">Saved ✓</span>}
                <button
                  onClick={() => save(row.user_id)}
                  disabled={row.saving || (!row.sectionsDirty && row.warehousingRole === row.savedWarehousingRole)}
                  className="px-3 py-1 text-xs text-white bg-gray-900 rounded-lg hover:bg-gray-700 disabled:bg-gray-300 transition-colors"
                >
                  {row.saving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-gray-700 mb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={row.fullAccess}
                disabled={row.saving}
                onChange={e => updateRow(row.user_id, { fullAccess: e.target.checked, sectionsDirty: true })}
                className="w-4 h-4 accent-blue-600"
              />
              Full Access
            </label>

            {!row.fullAccess && (
              <div className="flex flex-wrap gap-3 pl-6">
                {SECTIONS.map(s => (
                  <label key={s.key} className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={row.sections.has(s.key)}
                      disabled={row.saving}
                      onChange={e => {
                        const next = new Set(row.sections)
                        if (e.target.checked) next.add(s.key)
                        else next.delete(s.key)
                        updateRow(row.user_id, { sections: next, sectionsDirty: true })
                      }}
                      className="w-3.5 h-3.5 accent-blue-600"
                    />
                    {s.label}
                  </label>
                ))}
              </div>
            )}
            <label className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 text-sm text-gray-700">
              <span>Warehousing access</span>
              <select
                aria-label={`Warehousing access for ${row.email}`}
                value={row.warehousingRole ?? ''}
                disabled={row.saving || row.inactive}
                onChange={event => {
                  const value = event.target.value
                  updateRow(row.user_id, { warehousingRole: isWarehousingRole(value) ? value : null })
                }}
                className="min-w-36 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm text-gray-800 disabled:opacity-60"
              >
                <option value="">No access</option>
                {WAREHOUSING_ROLE_OPTIONS.map(option => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            {row.saveError && <p role="alert" className="mt-2 text-xs text-red-600">{row.saveError}</p>}
          </div>
        ))}
      </div>
    </div>
  )
}
