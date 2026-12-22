export function isPdf(file: File) {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
}

export async function readPdfLocally(file: File, progress: (value: number, label: string) => void) {
  progress(0, 'Opening PDF')
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() })
  try {
    const pdf = await task.promise
    const pages: string[] = []
    for (let i = 1; i <= pdf.numPages; i++) {
      progress((i - 1) / pdf.numPages, 'Reading PDF page ' + i + ' of ' + pdf.numPages)
      const page = await pdf.getPage(i)
      const content = await page.getTextContent()
      const text = content.items.flatMap(item => 'str' in item ? [item.str.trim()] : []).filter(Boolean).join('\n')
      if (text) pages.push(text)
      else {
        const { recognizeImageLocally } = await import('./localOcr')
        const canvas = document.createElement('canvas')
        const size = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: Math.min(2, 3000 / Math.max(size.width, size.height)) })
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        await page.render({ canvas, viewport }).promise
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve))
        if (!blob) throw new Error('Could not read scanned PDF page ' + i)
        pages.push(await recognizeImageLocally(new File([blob], 'page.png', { type: 'image/png' })))
      }
      page.cleanup()
    }
    return pages.join('\n').trim()
  } finally {
    await task.destroy()
  }
}
