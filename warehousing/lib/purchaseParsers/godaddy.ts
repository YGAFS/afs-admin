import type { PurchaseParser, PurchaseParseInput, ParsedPurchaseLine } from './types'

function receiptText(input: PurchaseParseInput) {
  return (input.text || input.ocrText || '').replace(/\s+/g, ' ').trim()
}

function money(value?: string) {
  return value ? Number(value.replace(/,/g, '')) : undefined
}

export const goDaddyParser: PurchaseParser = {
  id: 'godaddy',
  canParse(input) {
    const text = receiptText(input)
    return /\bgodaddy\b/i.test(text) && /\breceipt\b/i.test(text)
  },
  parse(input) {
    const text = receiptText(input)
    const summary = text.split(/\bREFERENCE\b/i)[0]
    const orderNumber = summary.match(/\breceipt\s*(?:№|#|No\.?)?\s*(\d{5,})/i)?.[1]
    const date = summary.match(/\bdate\s*:?\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i)
    const orderDate = date
      ? [date[3], date[1].padStart(2, '0'), date[2].padStart(2, '0')].join('-') : undefined
    const cardLast4 = summary.match(/\b(?:visa|master\s*card|amex|american express)\s*[•*·x]+\s*(\d{4})\b/i)?.[1]
    const subtotal = money(summary.match(/\bsubtotal\s*(?:CA?|US)?\$\s*([\d,]+\.\d{2})/i)?.[1])
    const tax = money(summary.match(/\btax(?:es)?\s*(?:CA?|US)?\$\s*([\d,]+\.\d{2})/i)?.[1])
    const fees = money(summary.match(/\bfees\s*(?:CA?|US)?\$\s*([\d,]+\.\d{2})/i)?.[1])
    const grand = summary.match(/\btotal\s*\((CAD|USD)\)\s*(?:CA?|US)?\$\s*([\d,]+\.\d{2})/i)
    const total = money(grand?.[2])
    const currency = grand?.[1].toUpperCase()
    const table = summary.split(/\bterm\s+product\s+amount\b/i)[1]?.split(/\bsubtotal\b/i)[0] ?? ''
    const lines: ParsedPurchaseLine[] = []
    for (const match of table.matchAll(/(\d+\s*(?:yr|mo|year|month)s?)\s+(.{1,180}?)\s+(?:CA?|US)?\$\s*([\d,]+\.\d{2})(?:\s+((?:[\w-]+\.)+[a-z]{2,}))?/gi)) {
      const price = money(match[3])
      const name = [match[2], match[4], match[1]].filter(Boolean).join(' - ')
      lines.push({ rawVendorProductName: name, quantity: 1, unitPrice: price, lineTotal: price })
    }
    const warnings: string[] = []
    if (!orderNumber || !orderDate || total == null) warnings.push('Check the receipt number, date and total.')
    if (!lines.length || (subtotal != null && Math.abs(lines.reduce((sum, line) => sum + (line.lineTotal ?? 0), 0) - subtotal) > 0.005)) {
      warnings.push('Check product lines against the receipt subtotal.')
    }
    return {
      parserId: 'godaddy', vendorName: 'GoDaddy', orderNumber, orderDate, cardLast4,
      companyId: /\bbill to\s*:?.*?\bTNT Express Lines\b/i.test(summary.split(/\bpayment\b/i)[0]) ? 'tnt' : undefined,
      subtotal, tax, total, currency: currency === 'CAD' || currency === 'USD' ? currency : undefined,
      notes: fees ? [/\bICANN\b/i.test(text) ? 'ICANN fee' : 'GoDaddy fees', currency, fees.toFixed(2), '(included in total)'].filter(Boolean).join(' ') : undefined,
      lines, warnings,
    }
  },
}
