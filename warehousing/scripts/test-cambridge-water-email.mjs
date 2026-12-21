import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cambridgeWaterEmailParser } from '../lib/purchaseParsers/cambridgeWaterEmail.ts'

const email = [
  'Dear Account Holder,',
  'We are pleased to confirm your payment with The Corporation of the City of Cambridge.',
  'Confirmation number. 1234567890',
  'Payment date: Dec 18, 2026, 1:21:19 PM',
  'Payment amount $214.98',
  'Paymentus fee $3.76',
  'Gross amount including fee: $218.74',
  'Payment status ACCEPTED',
  'Payment type Utility Bill',
  'Account number. 12345',
  'Card number: ************1234',
].join('\n')

test('Cambridge Water parses its email receipt and separates the Paymentus fee', () => {
  const input = { ocrText: `Payment amount $999.99\n\f\n${email}` }
  assert.ok(cambridgeWaterEmailParser.canParse(input))
  const result = cambridgeWaterEmailParser.parse(input)
  assert.equal(result.parserId, 'cambridge-water-email')
  assert.deepEqual([result.orderNumber, result.orderDate, result.subtotal, result.total, result.tax, result.shipping],
    ['1234567890', '2026-12-18', 214.98, 218.74, undefined, undefined])
  assert.deepEqual(result.lines.map(line => line.lineTotal), [214.98, 3.76])
  assert.equal(result.cardLast4, '1234')
  assert.match(result.notes, /Utility account 12345/)
})

test('Cambridge Water email parser excludes portal screenshots and other municipal payments', () => {
  const portal = email.replace(/^Dear Account Holder,\n/, '')
  assert.equal(cambridgeWaterEmailParser.canParse({ ocrText: portal }), false)
  assert.equal(cambridgeWaterEmailParser.canParse({ text: email.replace('Utility Bill', 'Parking Ticket') }), false)
})

test('Cambridge Water parses pasted email HTML and checks accepted status', () => {
  const html = `<table>${email.split('\n').map(row => `<tr><td>${row}</td></tr>`).join('')}</table>`
  assert.ok(cambridgeWaterEmailParser.canParse({ html }))
  assert.equal(cambridgeWaterEmailParser.parse({ html }).total, 218.74)
  const declined = cambridgeWaterEmailParser.parse({ text: email.replace('ACCEPTED', 'DECLINED') })
  assert.equal(declined.total, undefined)
  assert.equal(declined.lines.length, 0)
  assert.match(declined.warnings.join(' '), /payment status/)
})
