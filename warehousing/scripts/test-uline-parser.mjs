import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ulineParser } from '../lib/purchaseParsers/uline.ts'

test('Uline reads a screenshot table with the SKU on the next row', () => {
  const result = ulineParser.parse({ ocrText: [
    'Shipping Address: FONTANA, CA 92337-7105',
    'Delivered 12/18/2026',
    'ULINE Order Details ORDER # 12345678',
    'Order Date: 12/17/2026',
    'Billing Address Shipping Address Shipping Payment',
    'SURREY, BC V3S5X7 FONTANA, CA 92337-7105 TOTAL TRUCK',
    'Subtotal: $2,340.00',
    'Order Placed By: Tax: $204.88',
    'Shipping: $142.17',
    'Total : $2,687.05',
    'Unit Price Qty Ext. Price Select',
    'Uline Machine Length Stretch Film - Cast, 80 gauge, 20" x 5,000 $78.00/ROLL 30 | $2,340.00 O',
    '$2193',
    'Return Center',
  ].join('\n') })
  assert.deepEqual([result.orderNumber, result.orderDate, result.expectedDeliveryDate], ['12345678', '2026-12-17', '2026-12-18'])
  assert.deepEqual([result.subtotal, result.tax, result.shipping, result.total], [2340, 204.88, 142.17, 2687.05])
  assert.equal(result.shippingLocationText, 'FONTANA, CA 92337-7105')
  assert.equal(result.currency, 'USD')
  assert.deepEqual(result.lines, [{
    rawVendorProductName: 'Uline Machine Length Stretch Film - Cast, 80 gauge, 20" x 5,000',
    vendorSku: 'S-2193',
    quantity: 30,
    unitPrice: 78,
    lineTotal: 2340,
  }])
})

test('Uline keeps adjacent item rows and pasted price labels with the correct SKU', () => {
  const result = ulineParser.parse({ text: [
    'ULINE Order Details ORDER # 12345678',
    'Shipping Address:',
    'Surrey, BC V3S 5X7',
    'Shipping',
    'Total: CAD $24.00',
    'Unit Price Qty Ext. Price Select',
    'Shipping Boxes $5.00/EA 2 $10.00',
    'S-1001',
    'Packing Tape',
    'S-1002',
    'Unit Price: $2.00/ROLL',
    'Qty: 4',
    'Ext. Price: $8.00',
    'Packing Tape S-1003 $3.00/ROLL $6.00',
  ].join('\n') })
  assert.deepEqual(result.lines.map(line =>
    [line.rawVendorProductName, line.vendorSku, line.quantity, line.unitPrice, line.lineTotal]), [
    ['Shipping Boxes', 'S-1001', 2, 5, 10],
    ['Packing Tape', 'S-1002', 4, 2, 8],
    ['Packing Tape', 'S-1003', 2, 3, 6],
  ])
  assert.equal(result.currency, 'CAD')
})
