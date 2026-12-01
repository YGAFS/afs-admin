import assert from 'node:assert/strict'
import { closedHolidaysFor, daysBetweenIso, holidayComparisonFor, HOLIDAY_SCHEDULES } from '../lib/holidays.ts'

assert.equal(closedHolidaysFor('AFS', 2027).length, 11)
assert.equal(closedHolidaysFor('TNT', 2027).length, 9)
assert.equal(closedHolidaysFor('ZFS', 2027).length, 7)
assert.equal(closedHolidaysFor('AFS', 2026).some(entry => entry.date === '2026-07-01'), true)
assert.equal(closedHolidaysFor('AFS', 2026).some(entry => entry.date === '2026-12-25'), true)
assert.equal(HOLIDAY_SCHEDULES[2027].TNT.find(entry => entry.date === '2027-08-02')?.status, 'open')
assert.equal(HOLIDAY_SCHEDULES[2027].ZFS.find(entry => entry.date === '2027-11-25')?.status, 'closed')
assert.equal(holidayComparisonFor(2027).length, 17)
assert.equal(daysBetweenIso('2026-12-01', '2027-01-01'), 31)

console.log('Holiday schedule tests passed')
