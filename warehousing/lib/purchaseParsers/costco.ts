import type { ParsedPurchaseLine, ParsedPurchaseSuggestion, PurchaseParseInput, PurchaseParser } from './types'

function textFor(input: PurchaseParseInput) {
  const html = input.html
    ? typeof DOMParser !== 'undefined'
      ? (() => { const doc = new DOMParser().parseFromString(input.html!, 'text/html'); return doc.body.innerText || doc.body.textContent || '' })()
      : input.html.replace(/<\/(?:p|div|tr|li|h[1-6])\s*>/gi, '\n').replace(/<br\s*\/?\s*>/gi, '\n').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    : ''
  return [html, input.text, input.ocrText].filter(Boolean).join('\n').replace(/\u00a0/g, ' ')
}

const itemNumber = /\bitem\s*#?\s*(\d{4,8})\b/i
const deposit = /^deposit\b/i
const taxLabels = ['GST', 'HST', 'PST', 'QST']

function moneyValues(value: string) {
  return [...value.matchAll(/\$\s*([0-9Oo,]+\.[0-9Oo]{2})\b/g)]
    .map(match => Number(match[1].replace(/,/g, '').replace(/o/gi, '0')))
    .filter(Number.isFinite)
}

function amountAfterLabel(rows: string[], label: RegExp) {
  for (const [index, row] of rows.entries()) {
    const match = row.match(label)
    if (!match) continue
    const sameLine = moneyValues(row.slice((match.index ?? 0) + match[0].length))[0]
    const next = rows[index + 1] ?? ''
    const nextLine = /^-?\s*\$/.test(next) ? moneyValues(next)[0] : undefined
    if (sameLine != null || nextLine != null) return sameLine ?? nextLine
  }
  return undefined
}

function isoDate(value: string | undefined, fallbackYear?: number) {
  if (!value) return undefined
  const numeric = value.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/)
  if (numeric) return `${numeric[3]}-${numeric[1].padStart(2, '0')}-${numeric[2].padStart(2, '0')}`
  const named = value.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:,?\s+(\d{4}))?/i)
  if (!named) return undefined
  const month = new Date(`${named[1]} 1, 2000`).getMonth() + 1
  const year = Number(named[3] ?? fallbackYear)
  if (!year) return undefined
  return `${year}-${String(month).padStart(2, '0')}-${named[2].padStart(2, '0')}`
}

function parseLines(rows: string[]): ParsedPurchaseLine[] {
  const entries = rows.flatMap((row, index) => {
    const item = row.match(itemNumber)
    if (!item && !deposit.test(row)) return []

    const inlineName = item && row.slice(0, item.index).trim()
    const name = item
      ? (inlineName && inlineName.length > 4 ? inlineName : rows.slice(Math.max(0, index - 4), index).reverse().find(candidate =>
        candidate.length > 4 && !/^(?:[-_=]|order placed|costco|estimated delivery|tracking|item|buy again|total|quantity|return or replace|write a review|\$)/i.test(candidate)
        && !/\b(?:buy again|business days)\b/i.test(candidate)))
      : row.split(/\s+\$/)[0]
    return [{ index, name, sku: item?.[1] }]
  })

  return entries.flatMap(({ index, name, sku }, entryIndex) => {
    if (!name) return []
    const end = entries[entryIndex + 1]?.index ?? rows.length
    const block = rows.slice(index, end)
    const summaryStart = block.findIndex(row => /^(?:order summary|subtotal)\b/i.test(row))
    const segment = summaryStart < 0 ? block : block.slice(0, summaryStart)
    const detail = segment.join(' ')
    const unitPrice = moneyValues(detail)[0]
    const quantity = Number(detail.match(/\b(?:quantity|qty)\s*:?\s*(\d{1,4})\b/i)?.[1] ?? 1)
    const lineTotal = amountAfterLabel(segment, /^(?:(?:quantity|qty)\s*:?\s*\d+\s+)?total\b/i)
      ?? (unitPrice == null ? undefined : Math.round(unitPrice * quantity * 100) / 100)
    return [{ rawVendorProductName: name.replace(/\s+\.$/, ''), vendorSku: sku, quantity, unitPrice, lineTotal }]
  })
}

export const costcoParser: PurchaseParser = {
  id: 'costco',
  canParse(input) {
    const value = `${input.html ?? ''}\n${input.text ?? ''}\n${input.ocrText ?? ''}`
    return /\bcostco(?:\s*grocery|\.ca)?\b/i.test(value)
      && (/order\s*(?:details|number|#|placed)/i.test(value) || itemNumber.test(value))
  },
  parse(input): ParsedPurchaseSuggestion {
    const text = textFor(input)
    const pages = text.split('\f').map(page => page.split(/\n+/).map(row => row.replace(/\s+/g, ' ').trim()).filter(Boolean))
    const rows = pages.flat()
    const orderDateMatch = text.match(/order\s*date\s*:?\s*(\d{1,2}[/-]\d{1,2}[/-]\d{4})/i)
    const orderDate = isoDate(orderDateMatch?.[1])
    const year = Number(orderDate?.slice(0, 4))
    const deliveryDate = text.match(/estimated\s+delivery\s*:?[ \t]*(?:[A-Za-z]+,?\s+)?(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:,?\s+\d{4})?/i)?.[0]
    // Merchandise totals also use the label "Total". Read order amounts only
    // from the summary or an email's estimated totals section.
    const summaryRows = pages.flatMap(page => {
      const start = page.findIndex(row => /\b(?:order summary|subtotal|estimated (?:gst|hst|pst|qst|total)|order total)\b/i.test(row))
      if (start < 0) return []
      const end = page.findIndex((row, index) => index > start && (itemNumber.test(row) || /costco\s*grocery/i.test(row)))
      return page.slice(start, end < 0 ? undefined : end)
    })
    const total = amountAfterLabel(summaryRows, /^(?:order\s+|estimated\s+)?total\b/i)
    const subtotal = amountAfterLabel(summaryRows, /\bsubtotal\b/i)
    const shipping = amountAfterLabel(summaryRows, /\bshipping(?:\s+(?:and|&)\s+handling)?(?=\s*[:$]|$)/i)
    const taxes = taxLabels.map(label => amountAfterLabel(summaryRows, new RegExp(
      `\\b(?:estimated\\s+)?${label}(?:\\s*\\([GHPQ]\\))?(?=\\s*[:$]|$)`, 'i',
    ))).filter(value => value !== undefined)
    const tax = taxes.length ? Math.round(taxes.reduce((sum, value) => sum + value, 0) * 100) / 100 : undefined
    const lines = new Map<string, ParsedPurchaseLine>()
    for (const line of pages.flatMap(parseLines)) {
      const key = line.vendorSku ?? line.rawVendorProductName.toLowerCase()
      lines.set(key, line)
    }
    const cardLast4 = text.match(/(?:visa|mastercard|master\s*card|amex)[^\n\d]{0,30}(?:ending\s+in\s*)?(\d{4})\b/i)?.[1]
      ?? text.match(/(?:ending\s+in|card\s+(?:no\.?|number))\s*(\d{4})\b/i)?.[1]
    const shippingAddressIndex = rows.findIndex(row => /shipping address/i.test(row))
    const shippingLocationText = shippingAddressIndex < 0 ? undefined : rows.slice(shippingAddressIndex + 1, shippingAddressIndex + 7)
      .find(row => /\b[A-Z][A-Z .'-]+,\s*[A-Z]{2}\b/i.test(row))
    const suggestion: ParsedPurchaseSuggestion = {
      parserId: 'costco',
      vendorName: 'Costco',
      orderDate,
      expectedDeliveryDate: isoDate(deliveryDate, year || new Date().getFullYear()),
      orderNumber: text.match(/order\s*(?:number|no\.?|#)\s*:?\s*(\d{6,})/i)?.[1],
      subtotal,
      tax,
      shipping,
      total,
      currency: 'CAD',
      cardLast4,
      shippingLocationText,
      lines: [...lines.values()],
      warnings: [],
    }
    if (!suggestion.orderNumber) suggestion.warnings.push('Order number was not recognized.')
    if (!suggestion.orderDate) suggestion.warnings.push('Order date was not recognized.')
    if (suggestion.total == null) suggestion.warnings.push('Order total was not recognized.')
    if (!suggestion.lines.length) suggestion.warnings.push('Product lines were not recognized.')
    return suggestion
  },
}
