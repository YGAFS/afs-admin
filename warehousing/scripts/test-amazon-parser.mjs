import assert from 'node:assert/strict'
import { test } from 'node:test'
import { amazonParser } from '../lib/purchaseParsers/amazon.ts'

const order = 'Your Account > Your Orders > Order Details\nOrder placed December 18, 2026\nOrder number 701-1234567-7654321\nGrand Total: $38.75'

test('Amazon recognizes a cropped order with no vendor name or logo', () => {
  const input = { ocrText: order.replaceAll('-', '–') }
  assert.ok(amazonParser.canParse(input))
  const result = amazonParser.parse(input)
  assert.equal(result.parserId, 'amazon')
  assert.equal(result.vendorName, 'Amazon')
  assert.equal(result.orderNumber, '701-1234567-7654321')
})

test('Amazon resolves relative delivery dates against the local capture date', () => {
  const referenceDate = new Date(2026, 11, 31, 23, 45)
  for (const [label, expected] of [
    ['Arriving tomorrow', '2027-01-01'],
    ['Arrives by 8 PM tomorrow', '2027-01-01'],
    ['Expected delivery date:\nToday', '2026-12-31'],
    ['Arriving the day after tomorrow', '2027-01-02'],
    ['Arriving Saturday', '2027-01-02'],
    ['Delivered yesterday', '2026-12-30'],
    ['Delivered on December 20, 2026', '2026-12-20'],
    ['Arriving December 29', '2026-12-29'],
    ['No longer arriving tomorrow', undefined],
  ]) {
    const result = amazonParser.parse({ ocrText: `${order}\n${label}`, referenceDate })
    assert.equal(result.expectedDeliveryDate, expected, label)
  }
})

test('A generic invoice with a different order-number format stays generic', () => {
  const input = { text: 'Your invoice for order\nOrder number ABC-123456\nGrand Total: $38.75' }
  assert.ok(amazonParser.canParse(input))
  const result = amazonParser.parse(input)
  assert.equal(result.parserId, 'invoice')
  assert.equal(result.vendorName, undefined)
})
