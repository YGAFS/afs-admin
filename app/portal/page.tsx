'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { employeeSlug, getPortalAuth, portalFetch } from '@/lib/employeePortal'

export default function PortalEntryPage() {
  const router = useRouter()
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<'loading' | 'unavailable' | 'error'>('loading')

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const login = '/portal/login?next=/portal'

    async function openPortal() {
      setStatus('loading')
      const { data: { session }, legacy } = await getPortalAuth()
      if (signal.aborted) return
      if (!session) {
        router.replace(login)
        return
      }

      const response = await portalFetch('/api/employee-portal/me', { signal })
      if (signal.aborted) return
      if (response.ok) {
        const { employee } = await response.json()
        if (!signal.aborted) router.replace(`/portal/${employeeSlug(employee.name)}`)
        return
      }
      if (response.status === 401 || response.status === 403) {
        const setup = await portalFetch('/api/employee-portal/password/setup', { signal })
        const state = setup.ok ? await setup.json() : null
        if (signal.aborted) return
        if (state?.required) router.replace('/portal/update-password')
        else if (legacy || response.status === 401) router.replace(login)
        else setStatus('unavailable')
        return
      }
      setStatus('error')
    }

    void openPortal().catch(() => { if (!signal.aborted) setStatus('error') })
    return () => controller.abort()
  }, [attempt, router])

  if (status === 'loading') {
    return <div className="flex min-h-screen items-center justify-center text-sm text-ink-muted">Loading your portal…</div>
  }

  return (
    <div className="grid min-h-screen place-items-center p-6">
      <div className="w-full max-w-sm rounded-2xl border border-line-soft bg-white p-6 text-center">
        <h1 className="text-lg font-semibold text-ink">
          {status === 'error' ? 'Unable to load the Employee Portal' : 'Employee Portal unavailable'}
        </h1>
        {status === 'error'
          ? <button onClick={() => setAttempt(value => value + 1)} className="mt-4 text-sm font-medium text-ink underline">Try again</button>
          : <Link href="/portal/login?next=/portal" className="mt-4 inline-block text-sm font-medium text-ink underline">Sign in to the Employee Portal</Link>}
      </div>
    </div>
  )
}
