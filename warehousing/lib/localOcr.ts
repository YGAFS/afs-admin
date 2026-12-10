import type { LoggerMessage, Worker } from 'tesseract.js'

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

/** Runs entirely in the browser. The image is never uploaded to an OCR API. */
export async function recognizeImageLocally(file: File, onProgress?: (progress: number, status: string) => void) {
  progressListener = onProgress
  try {
    const worker = await getWorker()
    const result = await worker.recognize(file)
    const text = result.data.text.trim()

    // Amazon's order page often has a small delivery banner between the order
    // summary and product list. A full-page OCR pass can skip that banner, so
    // retry that band at higher resolution when no delivery status was found.
    if (/amazon|order details/i.test(text) && !/\b(?:delivered|delivery date|arrived|received)\b/i.test(text)) {
      try {
        const bitmap = await createImageBitmap(file)
        const canvas = document.createElement('canvas')
        const cropWidth = Math.max(1, Math.floor(bitmap.width * 0.8))
        const cropHeight = Math.max(1, Math.floor(bitmap.height * 0.2))
        canvas.width = Math.round(cropWidth * 1.6)
        canvas.height = Math.round(cropHeight * 1.6)
        const context = canvas.getContext('2d')
        if (context) {
          context.drawImage(bitmap, 0, Math.floor(bitmap.height * 0.4), cropWidth, cropHeight, 0, 0, canvas.width, canvas.height)
          const cropResult = await worker.recognize(canvas)
          const cropRows = cropResult.data.text.split(/\n+/).map(row => row.trim()).filter(Boolean)
          const markerIndex = cropRows.findIndex(row => /\b(?:delivered|delivery date|arrived|received)\b/i.test(row))
          if (markerIndex >= 0) {
            const statusRows = cropRows.slice(markerIndex, markerIndex + 2)
            return `${text}\n${statusRows.join('\n')}`.trim()
          }
        }
      } catch {
        // Keep the full-page OCR result if the optional crop pass is unavailable.
      }
    }
    return text
  } finally {
    progressListener = undefined
  }
}
