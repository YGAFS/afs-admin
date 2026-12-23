import type { ParsedPurchaseLine, ParsedPurchaseSuggestion, PurchaseParseInput, PurchaseParser } from './types'

function textFor(input: PurchaseParseInput) {
  const markedHtml = input.html?.replace(/<br\b[^>]*>|<\/(?:p|div|tr|section|li|h[1-6])\s*>/gi, '$&\n')
  let html = ''
  if (markedHtml && typeof DOMParser !== 'undefined') {
    html = new DOMParser().parseFromString(markedHtml.replace(/<\/(?:td|th)\s*>/gi, '$& '), 'text/html').body.textContent ?? ''
  } else if (markedHtml) {
    html = markedHtml.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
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
  for (const [index, row] of rows.entries()) {
    if (/\bunit price\b.*\bext\.?\s*price\b/i.test(row)) break
    const match = row.match(label)
    if (!match || match.index == null) continue
    const after = row.slice(match.index + match[0].length).replace(/^\s*:?\s*/, '')
    const value = after || rows[index + 1] || ''
    const amount = value.match(/^(?:(?:CAD|USD|CA|US)\s*)?[$S]\s*([0-9Oo,]+\.[0-9Oo]{2})\b/i)
    if (amount) return parseMoney(amount[1])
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

const skuPattern = /\b([A-Z])\s*-\s*(\d{3,8}(?:-[A-Z0-9]+)?)\b/i
const nonProductRow = /^(?:order details|order date|download|back to order|billing address|shipping address|shipping(?=\s*:|$)|payment|order placed by|invoice\s*#|shipment\b|placed|processed|shipped|delivered|save to list|add to cart|unit price|qty|quantity|ext\.? price|select|subtotal|tax|total\b|return center)\b/i

function skuIn(row: string) {
  const match = row.match(skuPattern)
  return match ? `${match[1]}-${match[2]}`.toUpperCase() : undefined
}

function productName(row: string) {
  return row.replace(skuPattern, '').replace(/^[=|•\s]+|[=|•\s]+$/g, '').trim()
}

function validName(name: string) {
  return !nonProductRow.test(name) && /[A-Za-z]{3}/.test(name) && !/^[$S]\s*[0-9Oo,]+\./i.test(name)
}

function purchaseLine(rawVendorProductName: string, vendorSku: string | undefined, detail: string): ParsedPurchaseLine {
  const prices = priceValues(detail)
  const unitPrice = prices[0]?.value
  const extendedPrice = prices[1]
  const betweenPrices = extendedPrice && detail.slice(prices[0].index + prices[0].text.length, extendedPrice.index)
  const quantityText = detail.match(/\b(?:qty|quantity)\s*:?\s*([\d,]+)\b/i)?.[1]
    ?? (betweenPrices || '').replace(/[|]/g, '').match(/^(?:\s*\/[A-Z]+)?\s+([\d,]+)\s*$/i)?.[1]
  const inferred = unitPrice && extendedPrice ? extendedPrice.value / unitPrice : undefined
  const quantity = quantityText ? Number(quantityText.replace(/,/g, ''))
    : inferred && inferred >= 1 && Math.abs(inferred - Math.round(inferred)) < 0.02 ? Math.round(inferred) : 1
  return {
    rawVendorProductName,
    vendorSku,
    quantity,
    unitPrice,
    lineTotal: extendedPrice?.value ?? (unitPrice == null ? undefined : Math.round(unitPrice * quantity * 100) / 100),
  }
}

function parseLines(text: string): ParsedPurchaseLine[] {
  const rows = text.split(/\n+/).map(row => row.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const result = new Map<number, ParsedPurchaseLine>()
  const usedSkuRows = new Set<number>()

  for (const [index, row] of rows.entries()) {
    if (nonProductRow.test(row)) continue
    const prices = priceValues(row)
    if (prices.length < 2) continue
    const label = row.slice(0, prices[0].index)
    const name = productName(label)
    if (!validName(name)) continue

    const following = rows[index + 1] ?? ''
    const followingSku = skuIn(following)
    // Uline's small S-#### label can appear as "$####" in screenshot OCR.
    // Only normalize it directly below a complete product row, without cents.
    const misread = following.match(/^\$\s*-?\s*(\d{3,8})(?:\s*[|_=—-]+)?$/)?.[1]
    const below = !productName(following) ? followingSku : misread && `S-${misread}`
    const inline = skuIn(label)
    if (!inline && below) usedSkuRows.add(index + 1)
    if (inline) usedSkuRows.add(index)
    result.set(index, purchaseLine(name, inline ?? below ?? undefined, row.slice(prices[0].index)))
  }

  // Pasted order text can put the SKU, unit price, quantity and total on separate lines.
  for (const [index, row] of rows.entries()) {
    const sku = skuIn(row)
    if (!sku || usedSkuRows.has(index) || nonProductRow.test(row)) continue
    const firstPrice = priceValues(row)[0]
    const sameRow = productName(row.slice(0, firstPrice?.index ?? row.length))
    const preceding = rows[index - 1] ?? ''
    const name = validName(sameRow) ? sameRow : !priceValues(preceding).length ? productName(preceding) : ''
    if (!validName(name)) continue

    const following = rows.slice(index + 1)
    const end = following.findIndex((value, offset) => {
      const detailLabel = /^(?:unit price|qty|quantity|ext\.? price)\s*:/i.test(value)
      return (!detailLabel && nonProductRow.test(value)) || result.has(index + offset + 1) || skuIn(value)
    })
    const detail = [row.slice(firstPrice?.index ?? row.length), ...following.slice(0, end < 0 ? undefined : end)].join(' ')
    const line = purchaseLine(name, sku, detail)
    if (line.unitPrice != null) result.set(index, line)
  }
  return [...result.entries()].sort(([a], [b]) => a - b).map(([, line]) => line)
}

function shippingAddress(text: string) {
  const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean)
  const index = rows.findIndex(row => /^shipping address\b/i.test(row))
  if (index < 0) return undefined
  const first = rows[index].replace(/^shipping address\s*:*/i, '').trim()
  if (/^(?:shipping|payment)\b/i.test(first)) return undefined
  const address = first ? [first] : []
  if (first && /\b(?:\d{5}(?:-\d{4})?|[A-Z]\d[A-Z]\s*\d[A-Z]\d)\s*$/i.test(first)) return first
  for (let next = index + 1; next < rows.length && next <= index + 7; next += 1) {
    if (/^(?:shipping|payment|subtotal|tax|total|shipment\b)/i.test(rows[next])) break
    address.push(rows[next])
  }
  return address.join(', ') || undefined
}

// Cropped order pages may show neither the logo nor a branded product.
// The initial OCR pass can also drop the title and the order number.
export function isUlineOrder(value: string) {
  if (/\buline\b/i.test(value) && /order\s+(?:details|date|history)|order\s*#/i.test(value)) return true
  return /\border\s+(?:date|details)\b/i.test(value)
    && /\bshipment\s+\d+\s+of\s+\d+\b/i.test(value)
    && /\bunit\s*price\b/i.test(value) && /\bext\.?\s*price\b/i.test(value)
    && (/\bback\s+to\s+order\s+history\b/i.test(value) || /\border\s+placed\s+by\b/i.test(value))
}

export const ulineParser: PurchaseParser = {
  id: 'uline',
  canParse(input) {
    const value = `${input.html ?? ''}\n${input.text ?? ''}\n${input.ocrText ?? ''}`
    return isUlineOrder(value)
  },
  parse(input): ParsedPurchaseSuggestion {
    const text = textFor(input)
    const lines = parseLines(text)
    const destination = shippingAddress(text)
    const explicitCurrency = /\bUSD\b|\bUS\s*\$/i.test(text) ? 'USD'
      : /\bCAD\b|\bCA\s*\$/i.test(text) ? 'CAD' : undefined
    const siteCurrency = /\buline\s*\.com\b/i.test(text) ? 'USD'
      : /\buline\s*\.ca\b/i.test(text) ? 'CAD' : undefined
    const usDestination = /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/i.test(destination ?? '')
    const currency = explicitCurrency ?? siteCurrency ?? (usDestination ? 'USD' : 'CAD')
    const suggestion: ParsedPurchaseSuggestion = {
      parserId: 'uline',
      vendorName: 'Uline',
      orderDate: parseDateAfter(text, /order\s+date/i),
      expectedDeliveryDate: parseDateAfter(text, /\b(?:delivered|estimated delivery|expected delivery)\b/i),
      orderNumber: parseOrderNumber(text),
      subtotal: labeledAmount(text, /\bsubtotal\b/i),
      tax: labeledAmount(text, /\btax\b/i),
      shipping: labeledAmount(text, /\bshipping\b/i),
      total: labeledAmount(text, /\btotal\b/i),
      currency,
      shippingLocationText: destination,
      lines,
      warnings: [],
    }
    if (!suggestion.orderNumber) suggestion.warnings.push('Order number was not recognized.')
    if (!suggestion.orderDate) suggestion.warnings.push('Order date was not recognized.')
    if (suggestion.total == null) suggestion.warnings.push('Order total was not recognized.')
    if (!suggestion.lines.length) suggestion.warnings.push('Product lines were not recognized.')
    if (!explicitCurrency && !siteCurrency && usDestination) {
      suggestion.warnings.push('USD was inferred from the shipping address. Verify the currency.')
    }
    return suggestion
  },
}
