import assert from 'node:assert/strict'
import { test } from 'node:test'
import { costcoParser } from '../lib/purchaseParsers/costco.ts'

const orderSummary = [
  'Costco.ca Order Details',
  'Order Summary',
  'City, BC Subtotal $65.67',
  'Discount on Order -$3.00',
  'Shipping $0.00',
  'Billing Address Payment Method GST (G) $3.05',
  'HST (H) $0.00',
  'PST (P) $4.27',
  'QST (Q) $0.00',
  'Total $69.99',
].join('\n')

const shipment = [
  'CostcoGrocery',
  'Order Placed',
  'Cola 32-pack .',
  'Buy Again',
  'Eg Item 232952',
  '$24.99 Return or Replace Item',
  'Quantity 1 Total',
  '(GP)',
  'DEPOSIT CL',
  '$3.20',
  'Quantity 1 Total',
  '$3.20',
].join('\n')

const continuation = [
  'Paper Towels',
  'Item 580517',
  '$18.74',
  'Quantity 2 Total',
  '$37.48',
].join('\n')

test('Costco parses split screenshots and keeps the deposit separate', () => {
  const input = { ocrText: [shipment, continuation, orderSummary, shipment].join('\n\f\n') }
  assert.ok(costcoParser.canParse(input))
  const result = costcoParser.parse(input)
  assert.deepEqual([result.subtotal, result.tax, result.shipping, result.total], [65.67, 7.32, 0, 69.99])
  assert.deepEqual(result.lines.map(line => [
    line.rawVendorProductName, line.quantity, line.unitPrice, line.lineTotal,
  ]), [
    ['Cola 32-pack', 1, 24.99, 24.99],
    ['DEPOSIT CL', 1, 3.2, 3.2],
    ['Paper Towels', 2, 18.74, 37.48],
  ])
})

test('Costco leaves the order total empty for product-only screenshots', () => {
  const result = costcoParser.parse({ ocrText: [shipment, continuation].join('\n\f\n') })
  assert.equal(result.total, undefined)
  assert.equal(result.lines.length, 3)
})
