import type { ParsedPurchaseLine, ParsedPurchaseSuggestion, PurchaseParseInput, PurchaseParser } from './types'

function textFor(input: PurchaseParseInput) {
  let html = ''
  if (input.html && typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(input.html, 'text/html')
    html = doc.body.innerText || doc.body.textContent || ''
  } else if (input.html) {
    html = input.html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
  }
  return [html, input.text, input.ocrText].filter(Boolean).join('\n').replace(/\u00a0/g, ' ')
}

function parseMoney(value: string | undefined) {
  if (!value) return undefined
  const amount = Number(value.replace(/,/g, '').replace(/[Oo]/g, '0'))
  return Number.isFinite(amount) ? amount : undefined
}

function labeledAmount(text: string, label: RegExp) {
  const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean)
  for (let index = 0; index < rows.length; index += 1) {
    const match = rows[index].match(label)
    if (!match || match.index == null) continue
    const after = rows[index].slice(match.index + match[0].length)
    const sameRow = after.match(/(?:CA|US|CAD|USD)?\s*[$S]\s*([0-9Oo,]+\.[0-9Oo]{2})/i)
    if (sameRow) return parseMoney(sameRow[1])
    const nextRow = (rows[index + 1] ?? '').match(/(?:CA|US|CAD|USD)?\s*[$S]\s*([0-9Oo,]+\.[0-9Oo]{2})/i)
    if (nextRow) return parseMoney(nextRow[1])
  }
  return undefined
}

function parseDateAfter(text: string, label: RegExp) {
  const match = text.match(new RegExp(`${label.source}\\s*:?\\s*(\\d{1,2})[/-](\\d{1,2})[/-](\\d{4})`, 'i'))
  if (!match) return undefined
  return `${match[3]}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`
}

function parseOrderNumber(text: string) {
  return text.match(/\border\s*#\s*(\d{5,})/i)?.[1]
    ?? text.match(/\border\s*(?:number|no\.?)[\s:#]*(\d{5,})/i)?.[1]
}

function priceValues(text: string) {
  return [...text.matchAll(/[$S]\s*([0-9Oo,]+\.[0-9Oo]{2})/g)]
    .map(match => ({ value: parseMoney(match[1]), index: match.index ?? 0, text: match[0] }))
    .filter((match): match is { value: number; index: number; text: string } => match.value != null)
}

function productName(row: string) {
  return row
    .replace(/\bS-\d{4,}\b/gi, '')
    .replace(/[$S]\s*[0-9Oo,]+\.[0-9Oo]{2}(?:\/[A-Z]+)?/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[|•\-\s]+|[|•\-\s]+$/g, '')
    .trim()
}

function parseLines(text: string): ParsedPurchaseLine[] {
  const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean)
  const skuRows = rows.map((row, index) => ({ row, index, match: row.match(/\b(S-\d{4,})\b/i) })).filter(value => value.match)
  const result: ParsedPurchaseLine[] = []

  for (let skuIndex = 0; skuIndex < skuRows.length; skuIndex += 1) {
    const entry = skuRows[skuIndex]
    const nextSkuIndex = skuRows[skuIndex + 1]?.index ?? Math.min(rows.length, entry.index + 9)
    const start = Math.max(0, entry.index - 3)
    const end = Math.min(rows.length, nextSkuIndex)
    const nearbyRows = rows.slice(start, end)
    const ignored = /^(?:unit price|qty|quantity|ext\.? price|select|order details|download pdf|download invoice|back to order history|billing address|shipping address|shipping|payment|order placed by|invoice\s*#|shipment\b|placed|processed|shipped|delivered|save to list|add to cart)\b/i
    const candidates = nearbyRows
      .map(productName)
      .filter(row => row.length >= 8 && !ignored.test(row) && !/^\d+(?:\.\d+)?$/.test(row) && !/^\$?[0-9,.]+(?:\/[A-Z]+)?$/i.test(row))
    const name = candidates.find(row => /[A-Za-z]{3}/.test(row) && !/^S-\d+$/i.test(row))
    const segment = rows.slice(entry.index, end).join(' ')
    const prices = priceValues(segment)
    const unitPrice = prices[0]?.value
    const lineTotal = prices.length > 1 ? prices[prices.length - 1].value : undefined
    const quantityLabel = segment.match(/\b(?:qty|quantity)\s*:?\s*(\d{1,4})\b/i)
    const betweenPrices = unitPrice != null && lineTotal != null
      ? segment.match(/[$S]\s*[0-9Oo,]+\.[0-9Oo]{2}(?:\/[A-Z]+)?\s+(\d{1,4})\s+[$S]\s*[0-9Oo,]+\.[0-9Oo]{2}/i)
      : null
    const numericRow = nearbyRows.find(row => /^\d{1,4}$/.test(row))
    const quantity = Number(quantityLabel?.[1] ?? betweenPrices?.[1] ?? numericRow ?? 1)
    if (!name) continue
    result.push({
      rawVendorProductName: name,
      vendorSku: entry.match?.[1]?.toUpperCase(),
      quantity,
      unitPrice,
      lineTotal: lineTotal ?? (unitPrice == null ? undefined : Number((unitPrice * quantity).toFixed(2))),
    })
  }
  return result
}

function shippingAddress(text: string) {
  const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean)
  const index = rows.findIndex(row => /^shipping address\b/i.test(row))
  if (index < 0) return undefined
  const first = rows[index].replace(/^shipping address\s*:*/i, '').trim()
  const address = first ? [first] : []
  for (let next = index + 1; next < rows.length && next <= index + 7; next += 1) {
    if (/^(?:shipping|payment|subtotal|tax|total|shipment\b)/i.test(rows[next])) break
    address.push(rows[next])
  }
  return address.join(', ') || undefined
}

export const ulineParser: PurchaseParser = {
  id: 'uline',
  canParse(input) {
    const value = `${input.html ?? ''}\n${input.text ?? ''}\n${input.ocrText ?? ''}`
    return /\buline(?:\.ca)?\b/i.test(value) && /order\s+details|order\s*#|order\s+history/i.test(value)
  },
  parse(input): ParsedPurchaseSuggestion {
    const text = textFor(input)
    const lines = parseLines(text)
    const suggestion: ParsedPurchaseSuggestion = {
      parserId: 'uline',
      vendorName: 'Uline',
      orderDate: parseDateAfter(text, /order\s+date/i),
      expectedDeliveryDate: parseDateAfter(text, /delivered/i),
      orderNumber: parseOrderNumber(text),
      subtotal: labeledAmount(text, /^subtotal\b/i),
      tax: labeledAmount(text, /^tax\b/i),
      shipping: labeledAmount(text, /^shipping\b/i),
      total: labeledAmount(text, /^total\b/i),
      currency: /\buline\s*\.?\s*ca\b|\bCAD\b|\bCanada\b/i.test(text) ? 'CAD' : 'USD',
      shippingLocationText: shippingAddress(text),
      lines,
      warnings: [],
    }
    if (!suggestion.orderNumber) suggestion.warnings.push('Order number was not recognized.')
    if (!suggestion.orderDate) suggestion.warnings.push('Order date was not recognized.')
    if (suggestion.total == null) suggestion.warnings.push('Order total was not recognized.')
    if (!suggestion.lines.length) suggestion.warnings.push('Product lines were not recognized.')
    return suggestion
  },
}
