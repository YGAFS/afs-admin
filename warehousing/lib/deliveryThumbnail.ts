import type { Bbox, Page } from 'tesseract.js'
import { amazonSellerLabel } from './purchaseParsers/amazon'

export function screenshotProductBounds(page: Page, vendor: string): Bbox | undefined {
  const rows = (page.blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)) ?? [])
    .sort((a, b) => a.bbox.y0 - b.bbox.y0)
  const amazon = /\bamazon\b/i.test(vendor)
  const costco = /\bcostco\b/i.test(vendor)
  const uline = /\buline\b/i.test(vendor)
  const marker = rows.find(row => amazon ? amazonSellerLabel.test(row.text)
    : costco ? /\bitem\s*#?\s*\d{4,8}\b/i.test(row.text)
    : uline && /^(?:[A-Z]\s*-\s*|\$)\d{3,8}\b/i.test(row.text.trim()))
  if (!marker) return undefined

  const label = marker.words.find(word => amazon ? /^sold(?:by)?(?=[:.]|$)/i.test(word.text)
    : costco ? /^item$/i.test(word.text) : /^(?:[A-Z]\s*-\s*|\$)\d{3,8}\b/i.test(word.text))
  if (!label) return undefined

  const fontHeight = label.bbox.y1 - label.bbox.y0
  const productLeft = label.bbox.x0
  const title = rows.find(row => label.bbox.y0 - row.bbox.y0 <= fontHeight * 8
    && row.bbox.y0 < label.bbox.y0
    && !/^\s*(?:arriving|arrives|delivered|quantity|order|delivery|tracking)\b/i.test(row.text)
    && row.words.some(word => Math.abs(word.bbox.x0 - productLeft) < fontHeight && /[a-z]{2}/i.test(word.text)))
  if (!fontHeight || !title) return undefined

  const pageMargin = rows.find(row => /^(?:ship to|placed by|tracking|costco\s*grocery|delivery currently|order date)\b/i.test(row.text.trim())
    && row.bbox.x0 <= productLeft - fontHeight * 5
    && row.bbox.x0 >= productLeft - fontHeight * 16)?.bbox.x0
  const x0 = Math.max(0, pageMargin ?? productLeft - fontHeight * (costco ? 11 : 9))
  const x1 = productLeft - Math.ceil(fontHeight * 0.7)
  const y0 = Math.max(0, title.bbox.y0 - Math.ceil(fontHeight * 0.65))
  const y1 = y0 + Math.ceil((x1 - x0) * 1.18)
  if (x1 <= x0) return undefined
  return { x0, x1, y0, y1 }
}
