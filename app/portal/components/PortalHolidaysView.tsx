'use client'

import { useMemo, useState } from 'react'
import {
  closedHolidaysFor,
  daysBetweenIso,
  holidayComparisonFor,
  HOLIDAY_YEARS,
  nextClosedHoliday,
  type CompanyCode,
  type HolidayStatus,
} from '@/lib/holidays'
import { portalBusinessDate } from '@/lib/portalAccess'

const COMPANY_META: Record<CompanyCode, { label: string; location: string }> = {
  AFS: { label: 'AFS', location: 'Surrey, BC' },
  TNT: { label: 'TNT', location: 'Cambridge, ON' },
  ZFS: { label: 'ZFS', location: 'Fontana, CA' },
}

const COMPANY_CODES: CompanyCode[] = ['AFS', 'TNT', 'ZFS']

function asCompanyCode(value: string): CompanyCode {
  return COMPANY_CODES.includes(value as CompanyCode) ? value as CompanyCode : 'AFS'
}

function dateLabel(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString('en-CA', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  })
}

function statusClass(status: HolidayStatus) {
  return status === 'closed'
    ? 'border-red-200 bg-red-50 text-red-700'
    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
}

function StatusBadge({ status }: { status: HolidayStatus }) {
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${statusClass(status)}`}>{status === 'closed' ? 'Closed' : 'Open'}</span>
}

export default function PortalHolidaysView({ company }: { company: { code: string; name: string } }) {
  const companyCode = asCompanyCode(company.code)
  const years = useMemo(() => [...HOLIDAY_YEARS].sort((a, b) => b - a), [])
  const currentYear = new Date().getFullYear()
  const [year, setYear] = useState(years.includes(currentYear) ? currentYear : years[0])
  const [compare, setCompare] = useState(false)
  const ownRows = closedHolidaysFor(companyCode, year)
  const comparisonRows = holidayComparisonFor(year)
  const meta = COMPANY_META[companyCode]
  const today = portalBusinessDate()
  const todayLabel = new Date(`${today}T12:00:00`).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  const upcomingFrom = year > Number(today.slice(0, 4)) ? `${year}-01-01` : today
  const nextHoliday = nextClosedHoliday(companyCode, upcomingFrom)
  const daysToHoliday = nextHoliday ? daysBetweenIso(today, nextHoliday.date) : null

  return <div className="mx-auto max-w-6xl p-6 md:p-10">
    <header className="mb-8 flex flex-wrap items-end justify-between gap-5">
      <div>
        <p className="mb-2 text-sm font-medium text-signal-pos">{company.name} · {meta.location}</p>
        <h1 className="text-3xl font-bold tracking-tight text-ink">Company Holidays</h1>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <span className="text-sm font-medium text-ink-muted">Today · {todayLabel}</span>
        <select aria-label="Holiday year" value={year} onChange={event => setYear(Number(event.target.value))} className="rounded-xl border border-line bg-white py-3 pl-4 pr-10 font-semibold text-ink outline-none focus:ring-2 focus:ring-ink">
          {years.map(value => <option key={value}>{value}</option>)}
        </select>
      </div>
    </header>

    <section className="mb-6 grid gap-4 md:grid-cols-[1fr_auto]">
      <div className="rounded-3xl border border-line-soft bg-ink p-6 text-white shadow-sm">
        <p className="text-sm font-medium text-white/65">Upcoming Holiday</p>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-5">
          {nextHoliday ? <div><p className="text-3xl font-bold tracking-tight">{nextHoliday.name}</p><p className="mt-2 text-sm text-white/75">{new Date(`${nextHoliday.date}T12:00:00`).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</p></div> : <p className="text-xl font-semibold text-white/80">No upcoming holiday published</p>}
          {nextHoliday && <p className="text-3xl font-bold tracking-tight">{daysToHoliday === 0 ? 'Today' : `${daysToHoliday} days`}</p>}
        </div>
      </div>
      <label className="flex cursor-pointer items-center justify-between gap-5 rounded-3xl border border-line-soft bg-white px-6 py-5 shadow-sm md:min-w-72 md:flex-col md:items-start md:justify-center">
        <span><span className="block text-sm font-semibold text-ink">Compare all companies</span><span className="mt-1 block text-xs leading-5 text-ink-muted">Show Open / Closed for AFS, TNT, and ZFS.</span></span>
        <span className="relative inline-flex shrink-0 items-center">
          <input type="checkbox" className="peer sr-only" checked={compare} onChange={event => setCompare(event.target.checked)} />
          <span className="h-7 w-12 rounded-full bg-line transition peer-checked:bg-ink" />
          <span className="pointer-events-none absolute left-1 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
        </span>
      </label>
    </section>

    {!compare ? (
      <section className="overflow-hidden rounded-3xl border border-line-soft bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-line-soft bg-pill px-5 py-4">
          <div><h2 className="font-semibold text-ink">{companyCode} Holiday</h2><p className="mt-1 text-xs text-ink-muted">{meta.location}</p></div>
          <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-ink-muted">{year}</span>
        </div>
        <div className="divide-y divide-line-soft">
          {ownRows.map(entry => <div key={entry.date} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="flex min-w-0 items-center gap-4"><div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl bg-pill text-center"><span className="text-[10px] font-bold uppercase text-ink-faint">{entry.date.slice(5, 7)}</span><span className="text-lg font-bold leading-5 text-ink">{Number(entry.date.slice(8, 10))}</span></div><div className="min-w-0"><p className="font-semibold text-ink">{entry.name}</p><p className="mt-1 text-sm text-ink-muted">{dateLabel(entry.date)}</p></div></div>
          </div>)}
        </div>
      </section>
    ) : (
      <section className="overflow-hidden rounded-3xl border border-line-soft bg-white shadow-sm">
        <div className="border-b border-line-soft bg-pill px-5 py-4"><h2 className="font-semibold text-ink">Company comparison</h2><p className="mt-1 text-xs text-ink-muted">The highlighted column is your company.</p></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b border-line-soft bg-white"><tr><th className="px-5 py-4 font-semibold text-ink-muted">Holiday</th>{COMPANY_CODES.map(code => { const isMine = code === companyCode; return <th key={code} className={`border-x px-4 py-4 font-semibold ${isMine ? 'border-amber-200 bg-amber-50 text-ink shadow-[inset_0_-2px_0_#f59e0b]' : 'border-transparent text-ink-muted'}`}>{COMPANY_META[code].label}<span className="mt-1 block text-xs font-normal text-ink-faint">{COMPANY_META[code].location}</span></th> })}</tr></thead><tbody className="divide-y divide-line-soft">{comparisonRows.map(row => <tr key={row.date} className={row.companies[companyCode] === 'closed' ? 'bg-red-50/25' : ''}><td className="px-5 py-4"><p className="font-semibold text-ink">{row.name}</p><p className="mt-1 text-xs text-ink-muted">{dateLabel(row.date)}</p></td>{COMPANY_CODES.map(code => { const isMine = code === companyCode; return <td key={code} className={`border-x px-4 py-4 ${isMine ? 'border-amber-200 bg-amber-50/80' : 'border-transparent'}`}><StatusBadge status={row.companies[code]} /></td> })}</tr>)}</tbody></table></div>
      </section>
    )}
    <p className="mt-5 text-xs leading-5 text-ink-faint">Schedule source: warehouse holiday calendar. Closed means scheduled holiday closure; Open means regular operations.</p>
  </div>
}
