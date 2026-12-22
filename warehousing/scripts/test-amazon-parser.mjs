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

test('Amazon reads wrapped item details when receipt OCR joins Sold by', () => {
  const result = amazonParser.parse({
    ocrText: [
      order.replace('Grand Total: $38.75', [
        'Item(s) Subtotal: $59.99',
        'Shipping & Handling: $0.00',
        'Estimated $4.20',
        'PST/RST/QST:',
        'Estimated GST/HST: $3.00',
        'Grand Total: $67.19',
      ].join('\n')),
      'Placed by Account',
      'Arriving Thursday',
      'Keychron M6 1000 Hz Silent Wireless Bluetooth 5.1/2.4 GHz/Wired Optical Mouse, Cancel ftems )',
      'Lightweight 78g Programmable PixArt 3395 Sensor with up to 26K DPI/ 650 IPS for',
      'Windows Mac Linux - Black (Ask a Product-Related Question |',
      '® Soldby:Seller CA',
      '“$59.99 ( Write a product review )',
    ].join('\n'),
    referenceDate: new Date(2026, 11, 21, 12),
  })
  assert.equal(result.expectedDeliveryDate, '2026-12-24')
  assert.deepEqual([result.subtotal, result.tax, result.shipping, result.total], [59.99, 7.20, 0, 67.19])
  assert.deepEqual(result.lines, [{
    rawVendorProductName: 'Keychron M6 1000 Hz Silent Wireless Bluetooth 5.1/2.4 GHz/Wired Optical Mouse, Lightweight 78g Programmable PixArt 3395 Sensor with up to 26K DPI/ 650 IPS for Windows Mac Linux - Black',
    quantity: 1,
    unitPrice: 59.99,
    lineTotal: 59.99,
  }])
})

test('Amazon retains separate product prices and quantities', () => {
  const result = amazonParser.parse({ ocrText: [
    order,
    'First Product with a long description',
    'Sold by: Store 1',
    '$8.50',
    'Qty 2',
    'Buy it again',
    'Second Product',
    'Sold by: Store 2',
    '$12.75',
  ].join('\n') })
  assert.deepEqual(result.lines.map(line => [line.rawVendorProductName, line.quantity, line.lineTotal]), [
    ['First Product with a long description', 2, 17],
    ['Second Product', 1, 12.75],
  ])
})

const summary = [
  'Order # 113-1234567-7654321', 'United States', 'Item(s) Subtotal: $59.57',
  'Shipping & Handling: $6.99', 'Free Shipping: -$6.99',
  'Estimated tax to be $5.21', 'collected:', 'Grand Total: $64.78',
].join('\n')
const first = 'Kleenex Facial Tissue\nSold by: Amazon\n$27.97'
const rest = [
  'ecember 9 C irectly to a receptionist or someone at a front desk.',
  'Vobou Correction Tape', 'Sold by: Seller', '$9.99', 'Buy it again',
  'Lysol Wipes', 'Sold by: Amazon', '$12.12', 'Buy it again',
  '(24 Pads) Sticky Notes', 'Sold by: Seller', '$9.49',
].join('\n')

test('Amazon keeps the summary and four items across either screenshot split', () => {
  for (const pages of [[summary, first + '\n' + rest], [summary + '\n' + first, rest]]) {
    const result = amazonParser.parse({ ocrText: pages.join('\n\f\n') })
    assert.deepEqual([result.subtotal, result.tax, result.shipping, result.total, result.currency],
      [59.57, 5.21, 0, 64.78, 'USD'])
    assert.deepEqual(result.lines.map(line => [line.rawVendorProductName, line.lineTotal]), [
      ['Kleenex Facial Tissue', 27.97], ['Vobou Correction Tape', 9.99],
      ['Lysol Wipes', 12.12], ['(24 Pads) Sticky Notes', 9.49],
    ])
  }
})

test('Amazon never treats an item price or subtotal as the order total', () => {
  for (const ocrText of [rest, 'Subtotal: $59.57\n' + first]) {
    assert.equal(amazonParser.parse({ ocrText }).total, undefined)
  }
})
