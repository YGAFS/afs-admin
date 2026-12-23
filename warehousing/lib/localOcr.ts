import type { Bbox, LoggerMessage, Page, Worker } from 'tesseract.js'
import { amazonSellerLabel, extractAmazonDeliveryDate, isAmazonOrder } from './purchaseParsers/amazon'
import { cambridgeWaterEmailParser } from './purchaseParsers/cambridgeWaterEmail'
import { screenshotProductBounds } from './deliveryThumbnail'
import { isUlineOrder } from './purchaseParsers/uline'
import { reflowUlineScreenshot } from './ulineOcr'

let workerPromise: Promise<Worker> | null = null
let ocrQueue = Promise.resolve()
let progressListener: ((progress: number, status: string) => void) | undefined

function enqueueOcr<T>(run: () => Promise<T>) {
  const result = ocrQueue.then(run)
  ocrQueue = result.then(() => {}, () => {})
  return result
}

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

function amazonDeliveryBanner(text: string, reference: Date) {
  const rows = text.split(/\n+/).map(row => row.trim()).filter(Boolean)
  for (const [index, row] of rows.entries()) {
    if (extractAmazonDeliveryDate(row, reference)) return row
    const next = rows[index + 1]
    if (next && !extractAmazonDeliveryDate(next, reference)) {
      const pair = `${row}\n${next}`
      if (extractAmazonDeliveryDate(pair, reference)) return pair
    }
  }
  return undefined
}

async function readAmazonOrderColumns(file: File, worker: Worker, page: Page) {
  const lines = page.blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)) ?? []
  const grandTotal = lines.find(line => /^grand total\b/i.test(line.text.trim()))
  const summaryEnd = lines.find(line => /^placed by\b/i.test(line.text.trim())) ?? grandTotal
  const summaryLabel = lines.flatMap(line => line.words.filter((word, index) =>
    /^order$/i.test(word.text) && /^summary$/i.test(line.words[index + 1]?.text ?? '')))[0]

  const sellers = lines.filter(line => amazonSellerLabel.test(line.text) && (!summaryEnd || line.bbox.y0 > summaryEnd.bbox.y1))
  const firstSeller = sellers[0]
  const sellerLabel = firstSeller?.words.find(word => /^sold(?:by)?(?=[:.]|$)/i.test(word.text))
  const columnStart = sellerLabel?.bbox.x0
  const titleStart = columnStart == null ? undefined : lines.find(line =>
    line.bbox.y0 > (summaryEnd?.bbox.y1 ?? 0) && line.bbox.y1 <= firstSeller.bbox.y0
    && line.words.some(word => Math.abs(word.bbox.x0 - columnStart) <= 8 && /[a-z]{2}/i.test(word.text)))

  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) return page.text.trim()
    const readRegion = async (bounds: Bbox) => {
      const left = Math.max(0, bounds.x0)
      const top = Math.max(0, bounds.y0)
      const width = Math.min(bitmap.width, bounds.x1) - left
      const height = Math.min(bitmap.height, bounds.y1) - top
      if (width <= 0 || height <= 0) return ''
      const scale = Math.min(2, 3000 / Math.max(width, height))
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, left, top, width, height, 0, 0, canvas.width, canvas.height)
      return (await worker.recognize(canvas)).data.text.trim()
    }

    let summaryText = ''
    let productText = ''
    const { PSM } = await import('tesseract.js')
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK })
    try {
      if (summaryLabel && grandTotal) {
        const summary = await readRegion({
          x0: summaryLabel.bbox.x0 - 8,
          x1: bitmap.width,
          y0: summaryLabel.bbox.y0 - 8,
          y1: grandTotal.bbox.y1 + 7,
        })
        if (/subtotal\s*:\s*\$/i.test(summary) && /grand total\s*:\s*\$/i.test(summary)) summaryText = summary
      }
      if (titleStart && columnStart != null) {
        const right = Math.round(bitmap.width * 0.68)
        const product = await readRegion({
          x0: columnStart - 8,
          x1: right,
          y0: titleStart.bbox.y0 - 4,
          y1: bitmap.height,
        })
        const rows = product.split(/\n+/)
        const sellerCount = rows.filter(row => amazonSellerLabel.test(row)).length
        const priceCount = rows.filter(row => /^\s*\$\s*[\d,]+\.\d{2}\b/.test(row)).length
        if (sellerCount === sellers.length && priceCount >= sellerCount) productText = product
      }
    } finally {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO })
    }

    const retained = lines.flatMap(line => {
      if (productText && titleStart && line.bbox.y0 >= titleStart.bbox.y0) return []
      if (summaryText && summaryLabel && grandTotal
        && line.bbox.y1 >= summaryLabel.bbox.y0 && line.bbox.y0 <= grandTotal.bbox.y1) {
        return [line.words.filter(word => word.bbox.x0 < summaryLabel.bbox.x0 - 8).map(word => word.text).join(' ')]
      }
      return [line.text.trim()]
    })
    const text = summaryText || productText ? [...retained, summaryText, productText].filter(Boolean).join('\n') : page.text.trim()
    const reference = new Date()
    if (extractAmazonDeliveryDate(text, reference)) return text

    // Recover the delivery banner when full-page OCR dropped it or a crop replaced it.
    const originalBanner = amazonDeliveryBanner(page.text, reference)
    if (originalBanner) return `${text}\n${originalBanner}`
    const top = summaryEnd?.bbox.y1
      ?? Math.max(0, (firstSeller?.bbox.y0 ?? bitmap.height * 0.65) - Math.round(bitmap.height * 0.25))
    const banner = amazonDeliveryBanner(await readRegion({
      x0: 0,
      x1: Math.round(bitmap.width * 0.7),
      y0: top,
      y1: firstSeller?.bbox.y0 ?? top + Math.round(bitmap.height * 0.28),
    }), reference)
    return banner ? `${text}\n${banner}` : text
  } finally {
    bitmap.close()
  }
}

/** Runs entirely in the browser. The image is never uploaded to an OCR API. */
export function recognizeImageLocally(file: File, onProgress?: (progress: number, status: string) => void) {
  return enqueueOcr(() => readImageLocally(file, onProgress))
}

async function readImageLocally(file: File, onProgress?: (progress: number, status: string) => void) {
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
      if (isUlineOrder(text)) {
        const table = await readUlineTable(file, worker)
        if (table && isUlineOrder(table) && /unit price|ext\.?\s*price/i.test(table)) return table
        return text
      }
      const costcoText = await readCostcoColumns(file, worker, result.data)
      if (costcoText) return costcoText
    } catch {
      // Keep the original OCR text if the optional column pass fails.
    }

    if (isAmazonOrder(text)) {
      try {
        return await readAmazonOrderColumns(file, worker, result.data)
      } catch {
        // Keep the full-page OCR result when a targeted pass fails.
      }
    }
    return text
  } finally {
    progressListener = undefined
  }
}

/** Crops the product column from an existing screenshot without uploading a new file. */
export function cropDeliveryThumbnail(image: Blob, vendor: string, signal: AbortSignal) {
  return enqueueOcr(async () => {
    if (signal.aborted) return null
    const worker = await getWorker()
    const { data } = await worker.recognize(image, {}, { blocks: true })
    const bounds = screenshotProductBounds(data, vendor)
    if (!bounds || signal.aborted) return null

    const bitmap = await createImageBitmap(image)
    try {
      const width = Math.min(bitmap.width, bounds.x1) - bounds.x0
      const height = Math.min(bitmap.height, bounds.y1) - bounds.y0
      if (width <= 0 || height <= 0) return null

      const canvas = document.createElement('canvas')
      const scale = 128 / Math.max(width, height)
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) return null
      context.fillStyle = 'white'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, bounds.x0, bounds.y0, width, height, 0, 0, canvas.width, canvas.height)

      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      const rows = Array<number>(canvas.height).fill(0)
      const columns = Array<number>(canvas.width).fill(0)
      let darkPixels = 0
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          const index = (y * canvas.width + x) * 4
          if (Math.min(pixels[index], pixels[index + 1], pixels[index + 2]) >= 210) continue
          rows[y] += 1
          columns[x] += 1
          darkPixels += 1
        }
      }
      if (darkPixels < canvas.width * canvas.height * 0.025) return null

      const occupied = (count: number) => count >= 4
      const padding = 5
      const left = Math.max(0, columns.findIndex(occupied) - padding)
      const top = Math.max(0, rows.findIndex(occupied) - padding)
      const right = Math.min(canvas.width, columns.findLastIndex(occupied) + padding + 1)
      const bottom = Math.min(canvas.height, rows.findLastIndex(occupied) + padding + 1)
      if (right <= left || bottom <= top) return null
      const product = context.getImageData(left, top, right - left, bottom - top)
      canvas.width = product.width
      canvas.height = product.height
      context.putImageData(product, 0, 0)
      return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    } finally {
      bitmap.close()
    }
  })
}
