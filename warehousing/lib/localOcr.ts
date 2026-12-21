import type { Bbox, LoggerMessage, Page, Worker } from 'tesseract.js'
import { extractAmazonDeliveryDate, isAmazonOrder } from './purchaseParsers/amazon'
import { cambridgeWaterEmailParser } from './purchaseParsers/cambridgeWaterEmail'
import { reflowUlineScreenshot } from './ulineOcr'

let workerPromise: Promise<Worker> | null = null
let progressListener: ((progress: number, status: string) => void) | undefined

function getWorker() {
  if (!workerPromise) {
    workerPromise = import('tesseract.js').then(({ createWorker }) => createWorker('eng', 1, {
      workerPath: '/tesseract/worker.min.js',
      corePath: '/tesseract/core',
      langPath: '/tesseract/lang',
      gzip: true,
      logger: (message: LoggerMessage) => {
        progressListener?.(message.progress ?? 0, message.status ?? 'working')
      },
    })).catch(error => {
      workerPromise = null
      throw error
    })
  }
  return workerPromise
}

async function readCambridgeEmailCard(file: File, worker: Worker, page: Page) {
  const lines = page.blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)) ?? []
  const label = lines.find(line => /^card number\b/i.test(line.text))
  const value = label?.words.at(-1)
  if (!value || !label || label.words.length < 3) return undefined

  // The receipt masks the card number. Isolate the tail so the repeated mask
  // characters do not obscure the four printed digits.
  const { x0, x1, y0, y1 } = value.bbox
  const textHeight = y1 - y0
  const left = Math.max(x0, x1 - Math.ceil(textHeight * 4.5))
  const top = Math.max(0, y0 - Math.ceil(textHeight / 2))
  const bitmap = await createImageBitmap(file)
  try {
    const width = Math.min(bitmap.width, x1 + textHeight) - left
    const height = Math.min(bitmap.height, y1 + Math.ceil(textHeight / 2)) - top
    const canvas = document.createElement('canvas')
    canvas.width = width * 4
    canvas.height = height * 4
    const context = canvas.getContext('2d')
    if (!context) return undefined
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, left, top, width, height, 0, 0, canvas.width, canvas.height)

    const { PSM } = await import('tesseract.js')
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: '*0123456789' })
    try {
      const result = await worker.recognize(canvas)
      // Require a visible mask as well as four digits before suggesting a card.
      return result.data.text.trim().match(/^\*+\s*(\d{4})$/)?.[1]
    } finally {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, tessedit_char_whitelist: '' })
    }
  } finally {
    bitmap.close()
  }
}

async function readUlineTable(file: File, worker: Worker) {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(2, 3000 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const context = canvas.getContext('2d')
    if (!context) return undefined
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

    const { PSM } = await import('tesseract.js')
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT })
    try {
      const result = await worker.recognize(canvas, {}, { blocks: true })
      return reflowUlineScreenshot(result.data)
    } finally {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO })
    }
  } finally {
    bitmap.close()
  }
}

async function readCostcoColumns(file: File, worker: Worker, page: Page) {
  const rows = page.blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)) ?? []
  const words = rows.flatMap(row => row.words)
  const subtotal = words.find(word => /^subtotal$/i.test(word.text))
  const orderTotal = words.find(word => /^total$/i.test(word.text) && subtotal
    && word.bbox.y0 > subtotal.bbox.y0 && Math.abs(word.bbox.x0 - subtotal.bbox.x0) < 20)
  const summary = subtotal && orderTotal && /order summary/i.test(page.text)

  // Product-only screenshots can start midway through a Costco shipment.
  const itemLabels = rows.flatMap(row => row.words.flatMap((word, index) => {
    const sku = row.words[index + 1]?.text.match(/^#?(\d{4,8})$/)?.[1]
    return /^item$/i.test(word.text) && sku ? [{ bbox: word.bbox, sku }] : []
  }))
  const actionLabels = rows.flatMap(row => row.words.filter((_, index) =>
    /^(?:buy again|return or replace item|write a review)\b/i.test(
      row.words.slice(index, index + 4).map(word => word.text).join(' '),
    )))
  const products = itemLabels.length > 0 && actionLabels.length > 0
    && /costco|return or replace item\b/i.test(page.text)
    && /\bquantity\s*:?\s*\d/i.test(page.text)
  if (!summary && !products) return undefined

  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) return undefined

    context.imageSmoothingQuality = 'high'
    const readColumns = async (bounds: Bbox) => {
      const x = Math.max(0, bounds.x0)
      const y = Math.max(0, bounds.y0)
      const width = Math.min(bitmap.width, bounds.x1) - x
      const height = Math.min(bitmap.height, bounds.y1) - y
      if (width <= 0 || height <= 0) return ''
      const scale = Math.min(2, 3000 / Math.max(width, height))
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      context.drawImage(bitmap, x, y, width, height, 0, 0, canvas.width, canvas.height)
      const result = await worker.recognize(canvas)
      return result.data.text.trim()
    }

    let summaryText = ''
    let pageText = page.text.trim()
    const { PSM } = await import('tesseract.js')
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK })
    try {
      if (summary) {
        const padding = Math.ceil((subtotal.bbox.y1 - subtotal.bbox.y0) / 2)
        summaryText = await readColumns({
          x0: subtotal.bbox.x0 - padding,
          y0: subtotal.bbox.y0 - padding,
          x1: bitmap.width,
          y1: orderTotal.bbox.y1 + padding,
        })
      }
      if (products) {
        const first = itemLabels[0].bbox
        const padding = first.y1 - first.y0
        const top = Math.min(...itemLabels.map(word => word.bbox.y0)) - 4 * padding
        const productText = await readColumns({
          x0: Math.min(...itemLabels.map(word => word.bbox.x0)) - padding,
          y0: top,
          x1: Math.min(...actionLabels.map(word => word.bbox.x0)) - padding,
          y1: bitmap.height,
        })
        if (itemLabels.every(({ sku }) => new RegExp(`\\bitem\\s*#?\\s*${sku}\\b`, 'i').test(productText))) {
          const header = rows.filter(row => row.bbox.y1 < top).map(row => row.text.trim())
          pageText = [...header, productText].join('\n')
        }
      }
    } finally {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO })
    }
    return summaryText ? `${summaryText}\n${pageText}` : pageText
  } finally {
    bitmap.close()
  }
}

async function readAmazonDeliveryBanner(file: File, worker: Worker, page: Page, reference: Date) {
  const lines = page.blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)) ?? []
  const summaryEnd = lines.find(line => /^placed by\b/i.test(line.text.trim()))
    ?? lines.find(line => /^grand total\b/i.test(line.text.trim()))
  const seller = lines.find(line => /\bsold by\s*:/i.test(line.text)
    && (!summaryEnd || line.bbox.y0 > summaryEnd.bbox.y1))
  const bitmap = await createImageBitmap(file)
  try {
    // The delivery banner sits after the summary and before the first product.
    const top = summaryEnd?.bbox.y1
      ?? Math.max(0, (seller?.bbox.y0 ?? bitmap.height * 0.65) - Math.round(bitmap.height * 0.25))
    const bottom = Math.min(bitmap.height, seller?.bbox.y0 ?? top + Math.round(bitmap.height * 0.28))
    const height = bottom - top
    const width = Math.round(bitmap.width * 0.7)
    if (height <= 0 || width <= 0) return undefined

    const canvas = document.createElement('canvas')
    canvas.width = width * 2
    canvas.height = height * 2
    const context = canvas.getContext('2d')
    if (!context) return undefined
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, top, width, height, 0, 0, canvas.width, canvas.height)
    const result = await worker.recognize(canvas)
    const rows = result.data.text.split(/\n+/).map(row => row.trim()).filter(Boolean)
    for (const [index, row] of rows.entries()) {
      if (extractAmazonDeliveryDate(row, reference)) return row
      const pair = [row, rows[index + 1]].filter(Boolean).join('\n')
      if (extractAmazonDeliveryDate(pair, reference) && !extractAmazonDeliveryDate(rows[index + 1] ?? '', reference)) return pair
    }
    return undefined
  } finally {
    bitmap.close()
  }
}

/** Runs entirely in the browser. The image is never uploaded to an OCR API. */
export async function recognizeImageLocally(file: File, onProgress?: (progress: number, status: string) => void) {
  progressListener = onProgress
  try {
    const worker = await getWorker()
    const result = await worker.recognize(file, {}, { blocks: true })
    const text = result.data.text.trim()

    const receipt = { ocrText: text }
    if (cambridgeWaterEmailParser.canParse(receipt)) {
      try {
        if (!cambridgeWaterEmailParser.parse(receipt).cardLast4) {
          const card = await readCambridgeEmailCard(file, worker, result.data)
          if (card) return `${text}\nCard number: ****${card}`
        }
      } catch {
        // The receipt fields remain usable when the masked card is unreadable.
      }
      return text
    }

    try {
      if (/\buline\b/i.test(text) && /order\s+(?:details|date)|order\s*#/i.test(text)) {
        const table = await readUlineTable(file, worker)
        if (table && /unit price|ext\.?\s*price/i.test(table)) return table
        return text
      }
      const costcoText = await readCostcoColumns(file, worker, result.data)
      if (costcoText) return costcoText
    } catch {
      // Keep the original OCR text if the optional column pass fails.
    }

    const reference = new Date()
    if (isAmazonOrder(text) && !extractAmazonDeliveryDate(text, reference)) {
      try {
        const banner = await readAmazonDeliveryBanner(file, worker, result.data, reference)
        if (banner) return `${text}\n${banner}`
      } catch {
        // Keep the order text if the optional delivery banner pass fails.
      }
    }
    return text
  } finally {
    progressListener = undefined
  }
}
