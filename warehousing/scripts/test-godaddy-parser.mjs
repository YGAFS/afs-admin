import assert from 'node:assert/strict'
import { test } from 'node:test'
import { goDaddyParser } from '../lib/purchaseParsers/godaddy.ts'

const receipt = [
  'Receipt', '№ 1234567890', 'DATE:', '12/21/2026', 'BILL TO:', 'TNT Express Lines',
  'PAYMENT:', 'Visa •••• 1234', 'C$34.93', 'Balance Due (CAD)', 'C$0.00',
  'Term', 'Product', 'Amount', '1 yr', '.COM Domain Renewal', 'C$32.99', 'example.com',
  'Subtotal', 'C$32.99', 'Taxes', 'C$1.66', '1/2', 'Fees', 'C$0.28',
  'Total (CAD)', 'C$34.93', 'REFERENCE', 'Taxes', 'C$1.66', 'GoDaddy.com, LLC',
  'ICANN', 'C$0.28', 'example.com', 'C$0.28',
].join('\n')

test('GoDaddy reads both receipt pages without counting reference amounts twice', () => {
  const input = { ocrText: receipt }
  assert.ok(goDaddyParser.canParse(input))
  const r = goDaddyParser.parse(input)
  assert.deepEqual([r.companyId, r.orderNumber, r.orderDate, r.cardLast4], ['tnt', '1234567890', '2026-12-21', '1234'])
  assert.deepEqual([r.subtotal, r.tax, r.total, r.currency], [32.99, 1.66, 34.93, 'CAD'])
  assert.match(r.notes, /ICANN fee CAD 0.28/)
  assert.deepEqual(r.lines, [{ rawVendorProductName: '.COM Domain Renewal - example.com - 1 yr', quantity: 1, unitPrice: 32.99, lineTotal: 32.99 }])
  assert.deepEqual(r.warnings, [])
})

test('GoDaddy never substitutes the zero balance for a missing total', () => {
  const r = goDaddyParser.parse({ text: receipt.replace('Total (CAD)', '').replace('TNT Express Lines', 'Other') })
  assert.equal(r.total, undefined)
  assert.equal(r.companyId, undefined)
  assert.ok(r.warnings.length)
  assert.equal(goDaddyParser.canParse({ text: 'GoDaddy domain' }), false)
})
