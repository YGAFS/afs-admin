import type { ParsedPurchaseLine, ParsedPurchaseSuggestion, PurchaseParseInput, PurchaseParser } from './types'

function textFor(input: PurchaseParseInput) {
  const html = input.html
    ? typeof DOMParser !== 'undefined'
      ? (() => { const doc = new DOMParser().parseFromString(input.html!, 'text/html'); return doc.body.innerText || doc.body.textContent || '' })()
      : input.html.replace(/<\/(?:p|div|tr|li|h[1-6])\s*>/gi, '\n').replace(/<br\s*\/?\s*>/gi, '\n').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    : ''
  return [html, input.text, input.ocrText].filter(Boolean).join('\n').replace(/\u00a0/g, ' ')
}

function amount(value?: string) {
  if (!value) return undefined
  const parsed = Number(value.replace(/,/g, '').replace(/[Oo]/g, '0'))
  return Number.isFinite(parsed) ? parsed : undefined
}

function amountAfterLabel(rows: string[], label: RegExp) {
  for (let index = 0; index < rows.length; index += 1) {
    if (!label.test(rows[index])) continue
    const sameLine = rows[index].match(/-?\s*\$\s*([0-9Oo,]+\.\d{2})/)
    if (sameLine) return amount(sameLine[1])
    const nextLine = rows[index + 1]?.match(/-?\s*\$\s*([0-9Oo,]+\.\d{2})/)
    if (nextLine) return amount(nextLine[1])
  }
  return undefined
}

function moneyValues(value: string) {
  return [...value.matchAll(/\$\s*([0-9Oo,]+\.\d{2})/g)].map(match => ({ amount: amount(match[1]), index: match.index ?? 0 }))
    .filter((match): match is { amount: number; index: number } => match.amount != null)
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
  const itemRows = rows.map((row, index) => ({ row, index, match: row.match(/\bitem\s*#?\s*(\d{4,8})\b/i) }))
    .filter((entry): entry is { row: string; index: number; match: RegExpMatchArray } => !!entry.match)
  const lines: ParsedPurchaseLine[] = []

  for (let itemIndex = 0; itemIndex < itemRows.length; itemIndex += 1) {
    const entry = itemRows[itemIndex]
    const nextIndex = itemRows[itemIndex + 1]?.index ?? Math.min(rows.length, entry.index + 12)
    const beforeItem = entry.row.slice(0, entry.match.index ?? 0).replace(/\s+/g, ' ').trim()
    const name = beforeItem || rows.slice(Math.max(0, entry.index - 3), entry.index)
      .reverse()
      .find(row => row.length > 4 && !/^(?:order placed|costco\s*grocer|estimated delivery|item\s*#?\d*|buy again|total|quantity)\b/i.test(row))
    if (!name) continue

    const segment = rows.slice(entry.index, nextIndex).join(' ')
    const values = moneyValues(segment)
    const quantity = Number(segment.match(/\b(?:quantity|qty)\s*:?\s*(\d{1,4})\b/i)?.[1] ?? 1)
    const totalRow = rows.slice(entry.index, nextIndex).find(row => /^total\b/i.test(row))
    const totalValue = totalRow ? moneyValues(totalRow)[0]?.amount : undefined
    lines.push({
      rawVendorProductName: name.replace(/\s+/g, ' ').trim(),
      vendorSku: entry.match[1],
      quantity,
      unitPrice: values[0]?.amount,
      lineTotal: totalValue ?? values.at(-1)?.amount ?? (values[0]?.amount == null ? undefined : Number((values[0].amount * quantity).toFixed(2))),
    })
  }

  // Costco may display container deposits as extra lines without an item number.
  for (let index = 0; index < rows.length; index += 1) {
    if (!/\bdeposit\b/i.test(rows[index])) continue
    const segment = rows.slice(index, Math.min(rows.length, index + 4)).join(' ')
    const values = moneyValues(segment)
    if (!values.length) continue
    const quantity = Number(segment.match(/\b(?:quantity|qty)\s*:?\s*(\d{1,4})\b/i)?.[1] ?? 1)
    lines.push({ rawVendorProductName: rows[index].replace(/\s+/g, ' ').trim(), quantity, unitPrice: values[0].amount, lineTotal: values.at(-1)?.amount })
  }

  const unique = new Map<string, ParsedPurchaseLine>()
  for (const line of lines) unique.set(`${line.vendorSku ?? ''}:${line.rawVendorProductName.toLocaleLowerCase()}`, line)
  return [...unique.values()]
}

export const costcoParser: PurchaseParser = {
  id: 'costco',
  canParse(input) {
    const value = `${input.html ?? ''}\n${input.text ?? ''}\n${input.ocrText ?? ''}`
    return /costco(?:\s*grocer(?:y)?|\.ca)?/i.test(value) && /order\s*(?:details|number|#|placed)/i.test(value)
  },
  parse(input): ParsedPurchaseSuggestion {
    const text = textFor(input)
    const rows = text.split(/\n+/).map(row => row.replace(/\s+/g, ' ').trim()).filter(Boolean)
    const orderDateMatch = text.match(/order\s*date\s*:?\s*(\d{1,2}[/-]\d{1,2}[/-]\d{4})/i)
    const orderDate = isoDate(orderDateMatch?.[1])
    const year = Number(orderDate?.slice(0, 4))
    const deliveryDate = text.match(/estimated\s+delivery\s*:?[ \t]*(?:[A-Za-z]+,?\s+)?(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:,?\s+\d{4})?/i)?.[0]
    const summaryRows = rows.slice(Math.max(0, rows.findIndex(row => /order summary/i.test(row))))
    const total = amountAfterLabel(summaryRows, /^total\b/i)
    const subtotal = amountAfterLabel(summaryRows, /^subtotal\b/i)
    const shipping = amountAfterLabel(summaryRows, /^shipping\b/i)
    const tax = rows.filter(row => /^estimated\s+(?:gst|hst|pst|qst)\b/i.test(row))
      .reduce((sum, row) => sum + (moneyValues(row)[0]?.amount ?? 0), 0)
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
      tax: tax || undefined,
      shipping,
      total,
      currency: 'CAD',
      cardLast4,
      shippingLocationText,
      lines: parseLines(rows),
      warnings: [],
    }
    if (!suggestion.orderNumber) suggestion.warnings.push('Order number was not recognized.')
    if (!suggestion.orderDate) suggestion.warnings.push('Order date was not recognized.')
    if (suggestion.total == null) suggestion.warnings.push('Order total was not recognized.')
    if (!suggestion.lines.length) suggestion.warnings.push('Product lines were not recognized.')
    return suggestion
  },
}
