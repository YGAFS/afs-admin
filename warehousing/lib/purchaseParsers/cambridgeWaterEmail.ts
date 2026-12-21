import type { ParsedPurchaseLine, PurchaseParseInput, PurchaseParser } from './types'

const monthNumbers: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
}

function emailText(input: PurchaseParseInput) {
  const html = input.html && (typeof DOMParser === 'undefined'
    ? input.html.replace(/<[^>]*>/g, ' ')
    : new DOMParser().parseFromString(input.html.replace(/<\/(?:td|th|p|div|tr)\s*>|<br\b[^>]*>/gi, '$& '), 'text/html').body.textContent)
  return [input.text, ...(input.ocrText?.split('\f') ?? []), html]
    .map(text => text?.replace(/&nbsp;|\u00a0/gi, ' ') ?? '')
    .find(hasEmailLayout) ?? ''
}

function hasEmailLayout(text: string) {
  return /\b(?:dear\s+[a-z]|from\s*:[\s\S]+?subject\s*:)/i.test(text)
    && /\bconfirm\s+your\s+payment\s+with\s+(?:the\s+corporation\s+of\s+the\s+)?city\s+of\s+cambridge\b/i.test(text)
    && /\bpayment\s+type[\s:.]*utility\s+bill\b/i.test(text)
    && /\bconfirmation\s+number\b/i.test(text)
    && /\bgross\s+amount\s+including\s+fee\b/i.test(text)
}

function readAmount(text: string, label: string) {
  const value = text.match(new RegExp(`\\b${label}[\\s:.]*\\$\\s*([\\d,]+\\.\\d{2})\\b`, 'i'))?.[1]
  return value ? Number(value.replace(/,/g, '')) : undefined
}

function readPaymentDate(text: string) {
  const date = text.match(/\bpayment\s+date[\s:.]*([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/i)
  if (!date) return undefined
  const [, monthName, dayText, yearText] = date
  const month = monthNumbers[monthName.slice(0, 3).toLowerCase()]
  const day = Number(dayText)
  const year = Number(yearText)
  if (!month || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return undefined
  return `${yearText}-${String(month).padStart(2, '0')}-${dayText.padStart(2, '0')}`
}

export const cambridgeWaterEmailParser: PurchaseParser = {
  id: 'cambridge-water-email',
  canParse(input) {
    return Boolean(emailText(input))
  },
  parse(input) {
    const text = emailText(input)
    const orderNumber = text.match(/\bconfirmation\s+number[\s:.]*(\d{6,})\b/i)?.[1]
    const account = text.match(/\baccount\s+number[\s:.]*(\d+)\b/i)?.[1]
    const orderDate = readPaymentDate(text)
    const accepted = /\bpayment\s+status[\s:.]*accepted\b/i.test(text)
    const subtotal = accepted ? readAmount(text, 'payment\\s+amount') : undefined
    const fee = accepted ? readAmount(text, 'payment\\s*us\\s+fee') : undefined
    const total = accepted ? readAmount(text, 'gross\\s+amount\\s+including\\s+fee') : undefined
    const cardLast4 = text.match(/\bcard\s+number[\s:.]*(?:[*X•]\s*){2,}(\d{4})\b/i)?.[1]
    const lines: ParsedPurchaseLine[] = []
    if (subtotal != null) {
      lines.push({ rawVendorProductName: 'Cambridge Water utility payment', quantity: 1, unitPrice: subtotal, lineTotal: subtotal })
    }
    if (fee != null && fee > 0) {
      lines.push({ rawVendorProductName: 'Paymentus processing fee', quantity: 1, unitPrice: fee, lineTotal: fee })
    }

    const warnings: string[] = []
    if (!orderNumber || !orderDate) warnings.push('Verify the payment date and confirmation number.')
    if (!accepted) warnings.push('The receipt does not show an accepted payment. Verify the payment status.')
    else if (subtotal == null || fee == null || total == null) warnings.push('Verify the payment amount, fee, and gross total.')
    else if (Math.round(subtotal * 100) + Math.round(fee * 100) !== Math.round(total * 100)) {
      warnings.push('The payment and fee do not add up to the gross total.')
    }

    return {
      parserId: 'cambridge-water-email',
      vendorName: 'Cambridge Water',
      orderDate,
      orderNumber,
      subtotal,
      total,
      currency: 'CAD',
      cardLast4,
      notes: ['Cambridge Water payment confirmation email', account && `Utility account ${account}`].filter(Boolean).join('\n'),
      lines,
      warnings,
    }
  },
}
