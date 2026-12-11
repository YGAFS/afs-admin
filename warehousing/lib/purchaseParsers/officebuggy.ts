import type { ParsedPurchaseLine, ParsedPurchaseSuggestion, PurchaseParseInput, PurchaseParser } from './types'

const MONTHS: Record<string, string> = {
  jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03', apr: '04', april: '04',
  may: '05', jun: '06', june: '06', jul: '07', july: '07', aug: '08', august: '08',
  sep: '09', sept: '09', september: '09', oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12',
}

function htmlText(html: string | undefined) {
  if (!html) return ''
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    return doc.body.innerText || doc.body.textContent || ''
  }
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
}

function textFor(input: PurchaseParseInput) {
  return [htmlText(input.html), input.text, input.ocrText].filter(Boolean).join('\n').replace(/\u00a0/g, ' ')
}

function moneyIn(value: string) {
  const match = value.match(/[$S]\s*([0-9Oo,]+[.,][0-9Oo]{2})/)
  if (!match) return undefined
  const amount = Number(match[1].replace(/,/g, '').replace(/[Oo]/g, '0').replace(',', '.'))
  return Number.isFinite(amount) ? amount : undefined
}

function labeledMoney(text: string, label: RegExp) {
  const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean)
  for (let index = 0; index < rows.length; index += 1) {
    const match = rows[index].match(label)
    if (!match || match.index == null) continue
    const afterLabel = rows[index].slice(match.index + match[0].length)
    const sameRow = moneyIn(afterLabel)
    if (sameRow != null) return sameRow
    const nextRow = moneyIn(rows[index + 1] ?? '')
    if (nextRow != null) return nextRow
  }
  return undefined
}

function parseDate(text: string) {
  const placed = text.match(/\bplaced\s+on\s*:?[ \t]*(\d{1,2})[-/\s]+([A-Za-z]{3,9})[-/\s,]+(\d{4})/i)
  if (!placed) return undefined
  const month = MONTHS[placed[2].toLowerCase()]
  if (!month) return undefined
  return `${placed[3]}-${month}-${placed[1].padStart(2, '0')}`
}

function parseOrderNumber(text: string) {
  return text.match(/#\s*(\d{4,})/)?.[1]
    ?? text.match(/order\s*(?:number|no\.?|#)\s*:?\s*(\d{4,})/i)?.[1]
}

function parseLines(text: string): ParsedPurchaseLine[] {
  const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean)
  const found: ParsedPurchaseLine[] = []
  const summaryRow = /^(?:ship\s*to|subtotal|shipping|discount|tax|total|placed\s+on|download invoice|return or replace|partially fulfilled|payment\s*:)/i

  for (let index = 0; index < rows.length; index += 1) {
    const item = rows[index].match(/^(\d{1,4})\s*[x×]\s*(.+)$/i)
    if (!item) continue
    const quantity = Number(item[1])
    let name = item[2].replace(/\s+[$S]\s*[0-9Oo,]+[.,][0-9Oo]{2}.*$/, '').trim()
    let lineTotal = moneyIn(item[2])

    for (let next = index + 1; lineTotal == null && next < rows.length && next <= index + 3; next += 1) {
      if (summaryRow.test(rows[next]) || /^\d{1,4}\s*[x×]\s*/i.test(rows[next])) break
      lineTotal = moneyIn(rows[next])
    }
    name = name.replace(/\s+/g, ' ').trim()
    if (!name || name.length < 4) continue
    found.push({
      rawVendorProductName: name,
      quantity,
      lineTotal,
      unitPrice: lineTotal == null || !quantity ? undefined : Number((lineTotal / quantity).toFixed(2)),
    })
  }
  return found
}

function shippingAddress(text: string) {
  const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean)
  const start = rows.findIndex(row => /^ship\s*to\s*:?$/i.test(row) || /^ship\s*to\s*:/i.test(row))
  if (start < 0) return undefined
  const first = rows[start].replace(/^ship\s*to\s*:?/i, '').trim()
  const address = first ? [first] : []
  for (let index = start + 1; index < rows.length && index < start + 8; index += 1) {
    if (/^(?:subtotal|shipping|discount|tax|total)\b/i.test(rows[index])) break
    address.push(rows[index])
  }
  return address.join(', ') || undefined
}

export const officebuggyParser: PurchaseParser = {
  id: 'officebuggy',
  canParse(input) {
    const text = `${input.html ?? ''}\n${input.text ?? ''}\n${input.ocrText ?? ''}`
    return /office\s*buggy/i.test(text)
      || /return or replace items/i.test(text) && /download invoice/i.test(text) && /placed on/i.test(text)
  },
  parse(input): ParsedPurchaseSuggestion {
    const text = textFor(input)
    const lines = parseLines(text)
    const suggestion: ParsedPurchaseSuggestion = {
      parserId: 'officebuggy',
      vendorName: 'Officebuggy',
      orderDate: parseDate(text),
      orderNumber: parseOrderNumber(text),
      subtotal: labeledMoney(text, /^subtotal\b/i),
      tax: labeledMoney(text, /^tax\b/i),
      shipping: labeledMoney(text, /^shipping\b/i),
      total: labeledMoney(text, /^total\b/i),
      currency: /\bUSD\b|US\$/i.test(text) ? 'USD' : 'CAD',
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
