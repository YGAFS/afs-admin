import type { Page, Word } from 'tesseract.js'

function rowText(words: Word[]) {
  return [...words].sort((a, b) => a.bbox.x0 - b.bbox.x0).map(word => word.text).join(' ')
}

/** Sparse OCR finds the small labels, but reports separate table cells in reading order. */
export function reflowUlineScreenshot(page: Page) {
  const lines = page.blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)) ?? []
  const cells = lines.flatMap(line => line.words.map(word => ({ word, top: line.bbox.y0 })))
    .sort((a, b) => a.top - b.top)
  const words = cells.map(cell => cell.word)
  if (!words.length) return page.text.trim()

  const heights = words.map(word => word.bbox.y1 - word.bbox.y0).sort((a, b) => a - b)
  const tolerance = heights[Math.floor(heights.length / 2)] / 2
  const rows: Word[][] = []
  let rowTop = -Infinity
  for (const { word, top } of cells) {
    if (top - rowTop > tolerance) {
      rows.push([])
      rowTop = top
    }
    rows[rows.length - 1].push(word)
  }

  const fields: string[] = []
  const address = lines.find(line => /^shipping address$/i.test(line.text.trim()))
  const shipping = lines.find(line => /^shipping$/i.test(line.text.trim())
    && address && Math.abs(line.bbox.y0 - address.bbox.y0) <= tolerance)
  if (address && shipping) {
    const destination = rows
      .filter(row => row[0].bbox.y0 > address.bbox.y1 && row[0].bbox.y0 < address.bbox.y1 + tolerance * 16)
      .map(row => rowText(row.filter(word => word.bbox.x0 >= address.bbox.x0 - tolerance
        && word.bbox.x1 < shipping.bbox.x0)))
      .find(text => /\b(?:[A-Z]{2}\s+\d{5}(?:-\d{4})?|[A-Z]\d[A-Z]\s*\d[A-Z]\d)\s*$/i.test(text))
    if (destination) fields.push(`Shipping Address: ${destination}`)
  }

  const delivered = lines.find(line => /^delivered$/i.test(line.text.trim()))
  const date = delivered && words.find(word => /^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(word.text)
    && word.bbox.y0 >= delivered.bbox.y1 && word.bbox.y0 - delivered.bbox.y1 < tolerance * 5
    && word.bbox.x0 < delivered.bbox.x1 && word.bbox.x1 > delivered.bbox.x0)
  if (date) fields.push(`Delivered ${date.text}`)

  return [...fields, ...rows.map(rowText)].join('\n')
}
