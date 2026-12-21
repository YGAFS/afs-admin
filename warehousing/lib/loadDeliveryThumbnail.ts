import type { SupabaseClient } from '@supabase/supabase-js'

export function supportsDeliveryThumbnail(vendor: string | null) {
  return /\b(?:amazon|costco|uline)\b/i.test(vendor ?? '')
}

export function isScreenshot(file: { mime_type: string | null; file_name: string }) {
  return !!file.mime_type?.startsWith('image/') || /\.(?:png|jpe?g|webp|bmp)$/i.test(file.file_name)
}

export async function loadDeliveryThumbnail(client: SupabaseClient, paths: string[], vendor: string, signal: AbortSignal) {
  const { cropDeliveryThumbnail } = await import('./localOcr')
  for (const path of paths) {
    if (signal.aborted) return null
    const { data } = await client.storage.from('purchase-attachments').download(path, {}, { signal })
    if (!data || signal.aborted) continue
    const thumbnail = await cropDeliveryThumbnail(data, vendor, signal).catch(() => null)
    if (thumbnail && !signal.aborted) return thumbnail
  }
  return null
}
