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

test('Unbranded Uline order is recognized before and after table OCR', () => {
  const header = [
    'Order Date: 12/23/2026',
    'Back To Order History',
    'Billing Address Shipping Address Shipping Payment',
    'CA Subtotal $144.00',
    'Tax $21.89',
    'Order Placed By: Shipping: $24.42',
    'Total : $190.31',
    'Shipment 1 of 1',
    'Placed Processing Not Not',
    '12/23/2026 Shipped Delivered',
  ]
  assert.ok(ulineParser.canParse({ ocrText: [...header, 'unit Price ay Ext.Price Select'].join('\n') }))
  const input = { ocrText: [
    'Shipping Address: PICKERING, ON L1S1L9',
    'ORDER DETAILS ORDER # 12345678',
    ...header,
    'Unit Price Ext. Price Select',
    'Industrial Thermal Transfer Ribbons for Zebra Printers - Wax $24.00/ROLL 6 | $144.00 0',
    '$-6799',
  ].join('\n') }
  assert.ok(ulineParser.canParse(input))
  const result = ulineParser.parse(input)
  assert.deepEqual([result.orderNumber, result.orderDate, result.expectedDeliveryDate], ['12345678', '2026-12-23', undefined])
  assert.deepEqual([result.currency, result.subtotal, result.tax, result.shipping, result.total], ['CAD', 144, 21.89, 24.42, 190.31])
  assert.equal(result.shippingLocationText, 'PICKERING, ON L1S1L9')
  assert.deepEqual(result.lines, [{
    rawVendorProductName: 'Industrial Thermal Transfer Ribbons for Zebra Printers - Wax',
    vendorSku: 'S-6799', quantity: 6, unitPrice: 24, lineTotal: 144,
  }])
})

test('Generic order details with a price table do not identify Uline', () => {
  assert.equal(ulineParser.canParse({ text: 'Order Details Order # 12345678\nShipment 1 of 1\nUnit Price Qty Ext. Price' }), false)
})
