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
    .replace(/\bS\s*-\s*\d{4,}\b/gi, '')
    .replace(/[$S]\s*[0-9Oo,]+\.[0-9Oo]{2}(?:\/[A-Z]+)?/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[=|•\-\s]+|[=|•\-\s]+$/g, '')
    .trim()
}

function parseLines(text: string): ParsedPurchaseLine[] {
  const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean)
  const skuRows = rows.map((row, index) => ({ row, index, match: row.match(/\b(S\s*-\s*\d{4,})\b/i) })).filter(value => value.match)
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
    const name = candidates.find(row => /[A-Za-z]{3}/.test(row) && !/^S\s*-\s*\d+$/i.test(row))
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
      vendorSku: entry.match?.[1]?.replace(/\s+/g, '').toUpperCase(),
      quantity,
      unitPrice,
      lineTotal: lineTotal ?? (unitPrice == null ? undefined : Number((unitPrice * quantity).toFixed(2))),
    })
  }
  // Uline OCR frequently puts the item description, unit price, quantity,
  // and extended price on one row but misses the small SKU below the name.
  for (const row of rows) {
    if (/\b(?:subtotal|tax|shipping|total|unit price|ext\.? price|order details|payment)\b/i.test(row)) continue
    const prices = priceValues(row)
    if (prices.length < 2) continue
    const name = productName(row.slice(0, prices[0].index))
    if (name.length < 8 || !/[A-Za-z]{3}/.test(name)) continue
    const unitPrice = prices[0].value
    const lineTotal = prices[prices.length - 1].value
    const betweenPrices = row.slice(prices[0].index + prices[0].text.length, prices[prices.length - 1].index)
    const readQuantity = betweenPrices.match(/\b(\d{1,4})\b/)?.[1]
    const ratio = unitPrice ? lineTotal / unitPrice : 0
    const inferredQuantity = ratio >= 1 && Math.abs(ratio - Math.round(ratio)) < 0.02 ? Math.round(ratio) : undefined
    const sku = row.match(/\b(S\s*-\s*\d{4,})\b/i)?.[1]?.replace(/\s+/g, '').toUpperCase()
    result.push({
      rawVendorProductName: name,
      vendorSku: sku,
      quantity: inferredQuantity ?? Number(readQuantity ?? 1),
      unitPrice,
      lineTotal,
    })
  }

  const unique: ParsedPurchaseLine[] = []
  for (const line of result) {
    const key = line.rawVendorProductName.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    const existingIndex = unique.findIndex(value => value.rawVendorProductName.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === key)
    if (existingIndex < 0) unique.push(line)
    else unique[existingIndex] = { ...unique[existingIndex], ...line, vendorSku: line.vendorSku ?? unique[existingIndex].vendorSku }
  }
  return unique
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
      subtotal: labeledAmount(text, /\bsubtotal\b/i),
      tax: labeledAmount(text, /\btax\b/i),
      shipping: labeledAmount(text, /\bshipping\b/i),
      total: labeledAmount(text, /\btotal\b/i),
      currency: /\bUSD\b|\bUS\s*\$/i.test(text) || /\buline\s*\.com\b/i.test(text) ? 'USD' : 'CAD',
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
