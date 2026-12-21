import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readOrderStatusUrl, safeOrderStatusUrl } from '../lib/orderStatusUrl.ts'

test('Order status URLs accept web links and reject scripts and embedded credentials', () => {
  assert.equal(safeOrderStatusUrl(' https://example.com/orders/123?tab=status '), 'https://example.com/orders/123?tab=status')
  for (const bad of ['javascript:alert(1)', '//example.com/order', 'file:///order', 'https://user:pass@example.com', 'https://']) {
    assert.equal(safeOrderStatusUrl(bad), null, bad)
  }
})

test('Only the reserved URL attachment belongs to a purchase order status link', () => {
  const link = {
    storage_path: 'links/purchases/purchase-a/order-status',
    mime_type: 'text/uri-list',
    file_name: 'https://example.com/order/123',
  }
  assert.equal(readOrderStatusUrl(link, 'purchase-a'), link.file_name)
  assert.equal(readOrderStatusUrl(link, 'purchase-b'), null)
  assert.equal(readOrderStatusUrl({ ...link, mime_type: 'image/png' }, 'purchase-a'), null)
})
