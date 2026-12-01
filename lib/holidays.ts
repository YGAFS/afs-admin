export type CompanyCode = 'AFS' | 'TNT' | 'ZFS'
export type HolidayStatus = 'closed' | 'open'

export type HolidayEntry = {
  date: string
  name: string
  status: HolidayStatus
}

type HolidayYear = Record<CompanyCode, HolidayEntry[]>

// The 2027 rows are transcribed from 2027_Warehouse_Holiday_Schedule_Final.pdf.
// The 2026 rows preserve the same warehouse rules and the dates already used in
// the attendance data, including Canadian/US observed dates.
export const HOLIDAY_SCHEDULES: Record<number, HolidayYear> = {
  2026: {
    AFS: [
      ['2026-01-01', "New Year's Day", 'closed'],
      ['2026-02-16', 'Family Day', 'closed'],
      ['2026-04-03', 'Good Friday', 'closed'],
      ['2026-05-18', 'Victoria Day', 'closed'],
      ['2026-05-25', 'Memorial Day', 'open'],
      ['2026-07-01', 'Canada Day', 'closed'],
      ['2026-07-03', 'Independence Day (Observed)', 'open'],
      ['2026-08-03', 'BC Day / Civic Holiday', 'closed'],
      ['2026-09-07', 'Labour / Labor Day', 'closed'],
      ['2026-09-30', 'National Day for Truth and Reconciliation', 'closed'],
      ['2026-10-12', 'Canadian Thanksgiving', 'closed'],
      ['2026-11-11', 'Remembrance Day', 'closed'],
      ['2026-11-26', 'US Thanksgiving', 'open'],
      ['2026-11-27', 'Day after Thanksgiving', 'open'],
      ['2026-12-25', 'Christmas Day', 'closed'],
      ['2026-12-28', 'Boxing Day (Observed)', 'open'],
    ].map(([date, name, status]) => ({ date, name, status: status as HolidayStatus })),
    TNT: [
      ['2026-01-01', "New Year's Day", 'closed'],
      ['2026-02-16', 'Family Day', 'closed'],
      ['2026-04-03', 'Good Friday', 'closed'],
      ['2026-05-18', 'Victoria Day', 'closed'],
      ['2026-05-25', 'Memorial Day', 'open'],
      ['2026-07-01', 'Canada Day', 'closed'],
      ['2026-07-03', 'Independence Day (Observed)', 'open'],
      ['2026-08-03', 'BC Day / Civic Holiday', 'closed'],
      ['2026-09-07', 'Labour / Labor Day', 'closed'],
      ['2026-09-30', 'National Day for Truth and Reconciliation', 'open'],
      ['2026-10-12', 'Canadian Thanksgiving', 'closed'],
      ['2026-11-11', 'Remembrance Day', 'open'],
      ['2026-11-26', 'US Thanksgiving', 'open'],
      ['2026-11-27', 'Day after Thanksgiving', 'open'],
      ['2026-12-25', 'Christmas Day', 'closed'],
      ['2026-12-28', 'Boxing Day (Observed)', 'closed'],
    ].map(([date, name, status]) => ({ date, name, status: status as HolidayStatus })),
    ZFS: [
      ['2026-01-01', "New Year's Day", 'closed'],
      ['2026-02-16', 'Family Day', 'open'],
      ['2026-04-03', 'Good Friday', 'open'],
      ['2026-05-18', 'Victoria Day', 'open'],
      ['2026-05-25', 'Memorial Day', 'closed'],
      ['2026-07-01', 'Canada Day', 'open'],
      ['2026-07-03', 'Independence Day (Observed)', 'closed'],
      ['2026-08-03', 'BC Day / Civic Holiday', 'open'],
      ['2026-09-07', 'Labour / Labor Day', 'closed'],
      ['2026-09-30', 'National Day for Truth and Reconciliation', 'open'],
      ['2026-10-12', 'Canadian Thanksgiving', 'open'],
      ['2026-11-11', 'Remembrance Day', 'open'],
      ['2026-11-26', 'US Thanksgiving', 'closed'],
      ['2026-11-27', 'Day after Thanksgiving', 'closed'],
      ['2026-12-25', 'Christmas Day', 'closed'],
      ['2026-12-28', 'Boxing Day (Observed)', 'open'],
    ].map(([date, name, status]) => ({ date, name, status: status as HolidayStatus })),
  },
  2027: {
    AFS: [
      ['2027-01-01', "New Year's Day", 'closed'],
      ['2027-02-15', 'Family Day', 'closed'],
      ['2027-03-26', 'Good Friday', 'closed'],
      ['2027-05-24', 'Victoria Day', 'closed'],
      ['2027-05-31', 'Memorial Day', 'open'],
      ['2027-07-01', 'Canada Day', 'closed'],
      ['2027-07-05', 'Independence Day (Observed)', 'open'],
      ['2027-08-02', 'BC Day / Civic Holiday', 'closed'],
      ['2027-09-06', 'Labour / Labor Day', 'closed'],
      ['2027-09-30', 'National Day for Truth and Reconciliation', 'closed'],
      ['2027-10-11', 'Canadian Thanksgiving', 'closed'],
      ['2027-11-11', 'Remembrance Day', 'closed'],
      ['2027-11-25', 'US Thanksgiving', 'open'],
      ['2027-11-26', 'Day after Thanksgiving', 'open'],
      ['2027-12-24', 'Christmas Day (US Observed)', 'open'],
      ['2027-12-27', 'Christmas Day (Canada Observed)', 'closed'],
      ['2027-12-28', 'Boxing Day (Observed)', 'open'],
    ].map(([date, name, status]) => ({ date, name, status: status as HolidayStatus })),
    TNT: [
      ['2027-01-01', "New Year's Day", 'closed'],
      ['2027-02-15', 'Family Day', 'closed'],
      ['2027-03-26', 'Good Friday', 'closed'],
      ['2027-05-24', 'Victoria Day', 'closed'],
      ['2027-05-31', 'Memorial Day', 'open'],
      ['2027-07-01', 'Canada Day', 'closed'],
      ['2027-07-05', 'Independence Day (Observed)', 'open'],
      ['2027-08-02', 'BC Day / Civic Holiday', 'open'],
      ['2027-09-06', 'Labour / Labor Day', 'closed'],
      ['2027-09-30', 'National Day for Truth and Reconciliation', 'open'],
      ['2027-10-11', 'Canadian Thanksgiving', 'closed'],
      ['2027-11-11', 'Remembrance Day', 'open'],
      ['2027-11-25', 'US Thanksgiving', 'open'],
      ['2027-11-26', 'Day after Thanksgiving', 'open'],
      ['2027-12-24', 'Christmas Day (US Observed)', 'open'],
      ['2027-12-27', 'Christmas Day (Canada Observed)', 'closed'],
      ['2027-12-28', 'Boxing Day (Observed)', 'closed'],
    ].map(([date, name, status]) => ({ date, name, status: status as HolidayStatus })),
    ZFS: [
      ['2027-01-01', "New Year's Day", 'closed'],
      ['2027-02-15', 'Family Day', 'open'],
      ['2027-03-26', 'Good Friday', 'open'],
      ['2027-05-24', 'Victoria Day', 'open'],
      ['2027-05-31', 'Memorial Day', 'closed'],
      ['2027-07-01', 'Canada Day', 'open'],
      ['2027-07-05', 'Independence Day (Observed)', 'closed'],
      ['2027-08-02', 'BC Day / Civic Holiday', 'open'],
      ['2027-09-06', 'Labour / Labor Day', 'closed'],
      ['2027-09-30', 'National Day for Truth and Reconciliation', 'open'],
      ['2027-10-11', 'Canadian Thanksgiving', 'open'],
      ['2027-11-11', 'Remembrance Day', 'open'],
      ['2027-11-25', 'US Thanksgiving', 'closed'],
      ['2027-11-26', 'Day after Thanksgiving', 'closed'],
      ['2027-12-24', 'Christmas Day (US Observed)', 'closed'],
      ['2027-12-27', 'Christmas Day (Canada Observed)', 'open'],
      ['2027-12-28', 'Boxing Day (Observed)', 'open'],
    ].map(([date, name, status]) => ({ date, name, status: status as HolidayStatus })),
  },
}

export const HOLIDAY_YEARS = Object.keys(HOLIDAY_SCHEDULES).map(Number).sort((a, b) => a - b)

export function holidayEntriesFor(company: CompanyCode, year: number) {
  return HOLIDAY_SCHEDULES[year]?.[company] ?? []
}

export function closedHolidaysFor(company: CompanyCode, year: number) {
  return holidayEntriesFor(company, year).filter(entry => entry.status === 'closed')
}

export function holidayComparisonFor(year: number) {
  const entries = new Map<string, { date: string; name: string; companies: Record<CompanyCode, HolidayStatus> }>()
  for (const company of ['AFS', 'TNT', 'ZFS'] as CompanyCode[]) {
    for (const entry of holidayEntriesFor(company, year)) {
      const row = entries.get(entry.date) ?? {
        date: entry.date,
        name: entry.name,
        companies: { AFS: 'open', TNT: 'open', ZFS: 'open' },
      }
      row.companies[company] = entry.status
      entries.set(entry.date, row)
    }
  }
  return Array.from(entries.values()).sort((a, b) => a.date.localeCompare(b.date))
}

export function nextClosedHoliday(company: CompanyCode, fromDate: string) {
  return HOLIDAY_YEARS.flatMap(year => closedHolidaysFor(company, year))
    .filter(entry => entry.date >= fromDate)
    .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
}

export function daysBetweenIso(fromDate: string, toDate: string) {
  const toUtc = (iso: string) => {
    const [year, month, day] = iso.split('-').map(Number)
    return Date.UTC(year, month - 1, day)
  }
  return Math.max(0, Math.round((toUtc(toDate) - toUtc(fromDate)) / 86_400_000))
}
