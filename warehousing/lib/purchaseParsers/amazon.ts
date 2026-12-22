import type { ParsedPurchaseLine, ParsedPurchaseSuggestion, PurchaseParseInput, PurchaseParser } from './types'

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
}

const amazonOrderPattern = /\border\s*(?:number|#|no\.?)\s*[:.]?\s*(\d{3})\s*[-\u2010-\u2014\u2212]\s*(\d{7})\s*[-\u2010-\u2014\u2212]\s*(\d{7})\b/i

export function isAmazonOrder(text: string) {
  return /\bamazon\b/i.test(text) || amazonOrderPattern.test(text)
    || (amazonSellerLabel.test(text) && /\b(?:buy it again|return or replace items|track package)\b/i.test(text))
    || (/\byour orders\b/i.test(text) && /\border details\b/i.test(text)
      && /\b(?:ask a product-related question|return or replace items)\b/i.test(text))
}

export const amazonSellerLabel = /\bsold\s*by(?=\s|[:.]|$)\s*[:.]?/i

const productButton = /\b(?:buy it again|cancel [fi]tems?|return (?:or replace )?items?|track package|ask a product.related question|write a product review|print packing slip)\b/i

function amount(value: string | undefined, ocrMode = false) {
  if (!value) return undefined
  const normalized = value.replace(/,/g, '').replace(/[Oo]/g, '0')
  let parsed = Number(normalized)
  if (ocrMode && !/[.,]/.test(value) && /^\d{3,4}$/.test(normalized)) parsed /= 100
  return Number.isFinite(parsed) ? parsed : undefined
}

function isoDate(value: string | undefined) {
  if (!value) return undefined
  const normalized = value.trim().replace(/,/g, '')
  const named = normalized.match(/([A-Za-z]+)\s+(\d{1,2})\s*,?\s*(\d{4})/)
  if (named) {
    const month = MONTHS[named[1].toLowerCase()]
    if (month) return `${named[3]}-${String(month).padStart(2, '0')}-${named[2].padStart(2, '0')}`
  }
  const numeric = normalized.match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/)
  if (numeric) return `${numeric[3]}-${numeric[1].padStart(2, '0')}-${numeric[2].padStart(2, '0')}`
  return normalized.match(/\d{4}-\d{2}-\d{2}/)?.[0]
}

function isoDateWithFallbackYear(value: string | undefined, fallbackYear: number) {
  const parsed = isoDate(value)
  if (parsed) return parsed
  if (!value) return undefined
  const normalized = value.trim().replace(/^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s*/i, '')
  const named = normalized.match(/([A-Za-z]+)\s+(\d{1,2})\b/)
  if (named) {
    const month = MONTHS[named[1].toLowerCase()]
    if (month) return `${fallbackYear}-${String(month).padStart(2, '0')}-${named[2].padStart(2, '0')}`
  }
  const dayFirst = normalized.match(/\b(\d{1,2})\s+([A-Za-z]+)\b/)
  if (dayFirst) {
    const month = MONTHS[dayFirst[2].toLowerCase()]
    if (month) return `${fallbackYear}-${String(month).padStart(2, '0')}-${dayFirst[1].padStart(2, '0')}`
  }
  const numeric = normalized.match(/^(\d{1,2})[\/-](\d{1,2})$/)
  if (numeric) return `${fallbackYear}-${numeric[1].padStart(2, '0')}-${numeric[2].padStart(2, '0')}`
  return undefined
}

const deliveryMarker = /\b(?:delivered|delivery date|arrived|received|arriving|arrives?|(?:estimated|expected) delivery(?: date)?)\b/i
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const relativeOffsets = new Map([['yesterday', -1], ['today', 0], ['tomorrow', 1], ['day after tomorrow', 2]])

function relativeDeliveryDate(value: string, reference: Date) {
  const namedDay = value.match(/^(?:(?:the\s+)?(day after tomorrow)|([a-z]+))\b/i)
  const label = (namedDay?.[1] ?? namedDay?.[2])?.toLowerCase()
  if (!label) return undefined
  const weekday = weekdays.indexOf(label)
  const offset = weekday >= 0 ? (weekday - reference.getDay() + 7) % 7 : relativeOffsets.get(label)
  if (offset == null) return undefined

  const date = new Date(reference)
  date.setDate(date.getDate() + offset)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function extractAmazonDeliveryDate(text: string, reference: Date, fallbackYear = reference.getFullYear()) {
  const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean)
  const absoluteDate = /^(?:(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+)?(?:\d{4}-\d{2}-\d{2}|[A-Za-z]+\s+\d{1,2}(?:,?\s+\d{4})?|\d{1,2}\s+[A-Za-z]+(?:\s+\d{4})?|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)\b/i
  for (const [index, row] of rows.entries()) {
    const marker = row.match(deliveryMarker)
    if (marker?.index == null) continue
    const prefix = row.slice(0, marker.index)
    if (/\b(?:not|no longer|originally)\s*$/i.test(prefix)) continue
    const afterMarker = row.slice(marker.index + marker[0].length).replace(/^\s*[:–—-]?\s*/, '')
    const delivery = (afterMarker || rows[index + 1] || '')
      .replace(/^(?:on|by)\s+/i, '')
      .replace(/^\d{1,2}(?::\d{2})?\s*(?:am|pm)\s+/i, '')
    const explicit = isoDateWithFallbackYear(delivery.match(absoluteDate)?.[0], fallbackYear)
    const relative = relativeDeliveryDate(delivery, reference)
    if (explicit || relative) return explicit ?? relative
  }
  return undefined
}

function compactText(value: string) {
  return value.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\r/g, '').trim()
}

function cleanProductName(value: string) {
  return compactText(value)
    .replace(/^[a-z]{1,2}\s+(?=[A-Z0-9])/, '')
    .replace(/\s+[a-z]{1,2}$/, '')
    .trim()
}

function htmlData(html: string | undefined) {
  if (!html || typeof DOMParser === 'undefined') return { text: '', lines: [] as ParsedPurchaseLine[] }
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const productLinks = Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href*="/dp/"], a[href*="/gp/product/"]'))
  const seen = new Set<string>()
  const lines: ParsedPurchaseLine[] = []
  for (const link of productLinks) {
    const name = compactText(link.textContent ?? '')
    const asin = link.href.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1]?.toUpperCase()
    if (!name || name.length < 5 || seen.has(`${asin ?? ''}|${name}`)) continue
    seen.add(`${asin ?? ''}|${name}`)
    lines.push({ rawVendorProductName: name, vendorSku: asin, productUrl: link.href })
  }
  return { text: compactText(doc.body.innerText || doc.body.textContent || ''), lines }
}

function source(input: PurchaseParseInput) {
  const html = htmlData(input.html)
  return {
    text: html.text || compactText(input.text || input.ocrText || ''),
    htmlLines: html.lines,
  }
}

function labeledAmount(text: string, labels: RegExp[], ocrMode = false) {
  for (const label of labels) {
    const match = text.match(new RegExp(`${label.source}\\s*:?\\s*(?:CA|US)?[\\$S]?\\s*(-?[0-9Oo,]+(?:[.,][0-9Oo]{1,2})?)`, 'i'))
    const parsed = amount(match?.[1]?.replace(/,(?=\d{2}$)/, '.'), ocrMode)
    if (parsed !== undefined) return parsed
  }
  return undefined
}

function lastMoneyAmount(text: string, ocrMode = false) {
  const matches = [...text.matchAll(/(?:CA|US|CAD|USD)?\s*[\$S]\s*([0-9Oo,]+(?:[.,][0-9Oo]{1,2})?)/gi)]
  for (const match of matches.reverse()) {
    const parsed = amount(match[1]?.replace(/,(?=\d{2}$)/, '.'), ocrMode)
    if (parsed !== undefined) return parsed
  }
  return undefined
}

function summedTax(text: string, ocrMode = false) {
  const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean)
  const values: number[] = []
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    const taxLabel = row.match(/(?:gst\/?hst|pst\/?rst\/?qst|sales tax|^(?:estimated\s+)?tax)\s*:?/i)
    if (!taxLabel) continue
    const afterLabel = row.slice((taxLabel.index ?? 0) + taxLabel[0].length)
    let moneyMatch = afterLabel.match(/[\$S]\s*([0-9Oo,]+(?:[.,][0-9Oo]{1,2})?)/)
    if (!moneyMatch && ocrMode) moneyMatch = (rows[index - 1] ?? '').match(/[\$S]\s*([0-9Oo,]+(?:[.,][0-9Oo]{1,2})?)/)
    const parsed = amount(moneyMatch?.[1]?.replace(/,(?=\d{2}$)/, '.'), ocrMode)
    if (parsed !== undefined) values.push(parsed)
  }
  return values.length ? Number(values.reduce((sum, value) => sum + value, 0).toFixed(2)) : undefined
}

function extractShippingLocation(text: string) {
  const lines = text.split(/\n+/).map(line => line.trim()).filter(Boolean)
  const start = lines.findIndex(line => /^(ship\s*to|shipping (?:address|info))\b/i.test(line))
  if (start < 0) {
    return text.match(/\(from\s+[^)]+\)\s*\/\s*([^/\n]+?)\s*\/\s*[A-Z]{2,4}\s*\//i)?.[1]?.trim()
  }
  const captured: string[] = []
  for (let index = start + 1; index < Math.min(lines.length, start + 7); index += 1) {
    if (/^(change shipping|payment method|shipping method|grand total)\b/i.test(lines[index])) break
    const leftColumn = lines[index]
      .split(/payment method|order summary|(?:rec\s+)?business visa|items?\s*\)?\s*subtotal|shipping\s*&\s*handling|buy\s+\d+|total before tax|estimated\s+(?:gst|pst)/i)[0]
      .replace(/[|—~]+/g, ' ')
      .trim()
    if (leftColumn) captured.push(leftColumn)
    if (/\b(?:Canada|USA|United States)\b/i.test(leftColumn)) break
  }
  return captured.join(', ') || undefined
}

function textLines(text: string, ocrMode = false): ParsedPurchaseLine[] {
  const rows = text.split(/\n+/).map(line => line.trim()).filter(Boolean)
  const found: ParsedPurchaseLine[] = []
  const invoiceLike = /your invoice[\s\S]*?for order/i.test(text) || /\bSKU\s*:/i.test(text)

  const skuRows = rows.map((row, index) => ({ row, index })).filter(({ row }) => /\bSKU\s*:/i.test(row))
  for (const { row, index } of skuRows) {
    const sku = row.match(/\bSKU\s*:\s*([A-Z0-9-]+)/i)?.[1]
    const contextRows = rows.slice(Math.max(0, index - 2), index)
    const pricedRow = contextRows.find(value => /\$\s*[\d,]+\.\d{2}/.test(value)) ?? ''
    const totalMatch = pricedRow.match(/\$\s*([\d,]+\.\d{2})/)
    if (!totalMatch) continue
    const quantity = pricedRow.match(/(?:^|\s)(\d{1,4})\s+\$\s*[\d,]+\.\d{2}/)?.[1]
      ?? pricedRow.match(/\bpc\s*(\d{1,4})\s+\$\s*[\d,]+\.\d{2}/i)?.[1]
    const name = pricedRow
      .replace(/\b\d{1,4}\s+\$\s*[\d,]+\.\d{2}/g, ' ')
      .replace(/\$\s*[\d,]+\.\d{2}/g, ' ')
      .replace(/\b\d+\s*(?:pc|pcs)\s*\d+\b/gi, ' ')
      .replace(/\b\d+\s*(?:pc|pcs|pack|packs|case|cases|roll|rolls)\b/gi, ' ')
      .replace(/\b(?:pc|pcs)\s*\d+\b/gi, ' ')
      .replace(/\bdetails\b/gi, ' ')
      .replace(/\s+/g, ' ').trim()
    if (!name) continue
    const lineTotal = amount(totalMatch[1])
    const quantityValue = quantity ? Number(quantity) : undefined
    found.push({ rawVendorProductName: cleanProductName(name), vendorSku: sku, quantity: quantityValue, unitPrice: quantityValue && lineTotal != null ? Number((lineTotal / quantityValue).toFixed(2)) : undefined, lineTotal })
  }
  if (found.length) return found

  if (invoiceLike) {
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index]
      if (/\b(?:subtotal|tax|grand total|shipping)\b/i.test(row)) continue
      const priceMatch = row.match(/\$\s*([\d,]+\.\d{2})/)
      if (!priceMatch) continue
      const beforePrice = row.slice(0, priceMatch.index).trim()
      const quantityMatch = beforePrice.match(/(?:^|\s)(\d{1,4})\s*$/)
      const inlineName = beforePrice.replace(/(?:^|\s)\d{1,4}\s*$/, '').trim()
      const context = [...rows.slice(Math.max(0, index - 2), index), inlineName].filter(Boolean).join(' ')
      const name = context
        .replace(/\bSKU\s*:\s*[A-Z0-9-]+/gi, ' ')
        .replace(/\b\d+\s*(?:pc|pcs|pack|packs|case|cases|roll|rolls)\b/gi, ' ')
        .replace(/\b(?:pc|pcs)\s*\d+\b/gi, ' ')
        .replace(/\s+/g, ' ').trim()
      if (!name || name.length < 4) continue
      const lineTotal = amount(priceMatch[1])
      const quantity = quantityMatch ? Number(quantityMatch[1]) : undefined
      found.push({ rawVendorProductName: cleanProductName(name), quantity, lineTotal, unitPrice: quantity && lineTotal != null ? Number((lineTotal / quantity).toFixed(2)) : undefined })
    }
    if (found.length) return found
  }

  for (let index = 0; index < rows.length; index += 1) {
    if (!amazonSellerLabel.test(rows[index])) continue
    const nextSeller = rows.findIndex((row, rowIndex) => rowIndex > index && amazonSellerLabel.test(row))
    const blockEnd = nextSeller < 0 ? rows.length : nextSeller
    const detailRows = rows.slice(index + 1, blockEnd)
    const nearby = detailRows.join(' ')
    const nameParts: string[] = []
    for (let before = index - 1; before >= Math.max(0, index - 6); before -= 1) {
      const row = rows[before]
      if (/\b(?:front desk|receptionist|handed directly|your package was left)\b/i.test(row)
        || /^\W*(?:retu(?:rn|m)\s*or\s*replace\s*items|®)/i.test(row)) break
      const title = row.split(productButton)[0].replace(/[()|~—]+\s*$/, '').trim()
      if (!title || title.search(deliveryMarker) === 0 || amazonSellerLabel.test(title)
        || /^(?:placed by|order details|order summary|grand total|payment method|ship to|(?:qty|quantity)\b|["“']?\s*[$S]\s*\d)/i.test(title)) break
      nameParts.unshift(title)
    }
    const name = cleanProductName(nameParts.join(' '))
    if (!name || name.length < 4) continue
    const priceMatch = detailRows.map(row => row.match(/^["“'|~=_]*\s*[$S]\s*([0-9Oo,]+(?:[.,][0-9Oo]{1,2})?)(?!\w)/)).find(Boolean)
    const quantityMatch = nearby.match(/(?:qty|quantity)\s*:?\s*(\d+(?:\.\d+)?)/i)
    const unitPrice = amount(priceMatch?.[1]?.replace(/,(?=\d{2}$)/, '.'), ocrMode)
    let quantity = quantityMatch ? Number(quantityMatch[1]) : undefined
    if (!quantity && ocrMode) {
      const circledQuantity = nearby.match(/(?:^|\s)(\d{1,3})\)\s/)
      if (circledQuantity) quantity = Number(circledQuantity[1])
    }
    if (!quantity) quantity = 1
    found.push({
      rawVendorProductName: name,
      quantity,
      unitPrice,
      lineTotal: quantity != null && unitPrice != null ? Number((quantity * unitPrice).toFixed(2)) : undefined,
    })
  }
  return found
}

function reconcileQuantities(found: ParsedPurchaseLine[], subtotal?: number) {
  if (subtotal != null && found.length > 1) {
    const inferred: Array<{ index: number; quantity: number }> = []
    found.forEach((line, index) => {
      if (!line.unitPrice || line.unitPrice <= 0 || line.quantity !== 1) return
      const otherTotals = found.reduce((sum, other, otherIndex) => otherIndex === index ? sum : sum + (other.unitPrice ?? 0) * (other.quantity ?? 1), 0)
      const derived = (subtotal - otherTotals) / line.unitPrice
      if (derived > 1 && Math.abs(derived - Math.round(derived)) < 0.02) inferred.push({ index, quantity: Math.round(derived) })
    })
    if (inferred.length === 1) found[inferred[0].index].quantity = inferred[0].quantity
  }
  for (const line of found) {
    if (line.quantity != null && line.unitPrice != null) line.lineTotal = Number((line.quantity * line.unitPrice).toFixed(2))
  }
}

function mergeLines(htmlLines: ParsedPurchaseLine[], parsedLines: ParsedPurchaseLine[], subtotal?: number) {
  const base = htmlLines.length ? htmlLines : parsedLines
  return base.map((line, index) => {
    const detail = parsedLines[index]
    const merged = { ...detail, ...line }
    if (merged.lineTotal == null && merged.quantity != null && merged.unitPrice != null) merged.lineTotal = Number((merged.quantity * merged.unitPrice).toFixed(2))
    if (base.length === 1 && merged.lineTotal == null && subtotal != null) merged.lineTotal = subtotal
    return merged
  })
}

export const amazonParser: PurchaseParser = {
  id: 'amazon',
  canParse(input) {
    const value = `${input.html ?? ''}\n${input.text ?? ''}\n${input.ocrText ?? ''}`.toLowerCase()
    const hasOrderNumber = /order\s*(?:number|#)\s*[:#-]?\s*[a-z0-9-]{6,}/i.test(value)
    const hasInvoiceLines = /\bsku\s*:/i.test(value) || /grand\s*total/i.test(value)
    return isAmazonOrder(value) || /your invoice[\s\S]*?for order/i.test(value) || /invoice\s*#.*order\s*#/i.test(value) || hasOrderNumber && hasInvoiceLines
  },
  parse(input): ParsedPurchaseSuggestion {
    const { text, htmlLines } = source(input)
    const genericInvoice = !isAmazonOrder(text) && !/\bamazon\.[a-z]{2,3}\b/i.test(input.html ?? '')
    const ocrMode = !!input.ocrText && !input.text && !input.html
    const subtotal = labeledAmount(text, [/item\(s\) subtotal/, /items? subtotal/, /subtotal/], ocrMode)
    // Bound title and price searches to one screenshot, then reconcile the entire order.
    const parsedLines = text.split('\f').flatMap(page => textLines(page, ocrMode))
    if (!genericInvoice) reconcileQuantities(parsedLines, subtotal)
    const dateMatch = text.match(/(?:order placed|order date|purchased on|invoice date)\s*:?[ \t]*([A-Za-z]+\s+\d{1,2}\s*,?\s*\d{4}|\d{1,2}[\/-]\d{1,2}[\/-]\d{4}|\d{4}-\d{2}-\d{2})/i)
    const orderDate = isoDate(dateMatch?.[1])
    const reference = input.referenceDate ?? new Date()
    const expectedDeliveryDate = extractAmazonDeliveryDate(text, reference, Number(orderDate?.slice(0, 4)) || reference.getFullYear())
    const amazonOrder = text.match(amazonOrderPattern)
    const genericOrder = text.match(/(?:order number|order #|order no\.?|confirmation #)\s*:?[ \t#]*([A-Z0-9-]{5,})/i)
    const cardSection = text.match(/payment method([\s\S]{0,160})/i)?.[1] ?? text
    const cardMatch = cardSection.match(/(?:card|visa|mastercard|master card|amex|ending in|\*{4}|•{4}|\.{4})[^\d]{0,28}(\d{4})(?!\d)/i)
      ?? cardSection.match(/(?:visa|mastercard|amex)[\s\S]{0,30}?(\d{4})(?!\d)/i)
    const orderNumber = amazonOrder ? `${amazonOrder[1]}-${amazonOrder[2]}-${amazonOrder[3]}` : genericOrder?.[1]
    const lines = mergeLines(htmlLines, parsedLines, subtotal)
    const handling = labeledAmount(text, [/shipping\s*&\s*handling/, /shipping/], ocrMode)
    const freeShipping = text.match(/free shipping\s*:?\s*[-−]\s*(?:CA|US)?\$\s*([\d,]+\.\d{2})/i)
    const discount = amount(freeShipping?.[1]) ?? 0
    const total = labeledAmount(text, [/grand total\s*\(\s*incl\.?\s*tax\s*\)/, /grand total/, /order total/, /(?:^|\n)total\b/], ocrMode)
    const usOrder = /\bUSD\b|US\$/i.test(text)
      || (!genericInvoice && !/\bCAD\b|CA\$|GST\/HST/i.test(text) && /\bUnited States\b|\b[A-Z]{2}\s+\d{5}-\d{4}\b/i.test(text))
    const suggestion: ParsedPurchaseSuggestion = {
      parserId: genericInvoice ? 'invoice' : 'amazon',
      vendorName: genericInvoice ? undefined : 'Amazon',
      orderDate,
      expectedDeliveryDate,
      orderNumber,
      subtotal,
      tax: summedTax(text, ocrMode),
      shipping: handling == null ? undefined : Number((handling - discount).toFixed(2)),
      total: total ?? (genericInvoice ? lastMoneyAmount(text, ocrMode) : undefined),
      currency: usOrder ? 'USD' : 'CAD',
      cardLast4: cardMatch?.[1],
      shippingLocationText: extractShippingLocation(text),
      lines,
      warnings: [],
    }
    if (!suggestion.orderNumber) suggestion.warnings.push('Order number was not recognized.')
    if (suggestion.total == null) suggestion.warnings.push('Order total was not recognized.')
    if (!suggestion.lines.length) suggestion.warnings.push('Product lines were not recognized.')
    else if (suggestion.lines.some(line => line.lineTotal == null)) suggestion.warnings.push('Verify the missing product amounts.')
    return suggestion
  },
}
