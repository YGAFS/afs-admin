import type { SupabaseClient } from '@supabase/supabase-js'

const linkMimeType = 'text/uri-list'

export function safeOrderStatusUrl(value: string | null | undefined): string | null {
  const text = value?.trim()
  if (!text || !/^https?:\/\//i.test(text)) return null
  try {
    const url = new URL(text)
    if (url.username || url.password) return null
    return url.href
  } catch {
    return null
  }
}

function linkPath(purchaseId: string) {
  return `links/purchases/${purchaseId}/order-status`
}

export function isOrderStatusLink(file: { storage_path: string; mime_type: string | null }, purchaseId: string) {
  return file.mime_type === linkMimeType && file.storage_path === linkPath(purchaseId)
}

export function readOrderStatusUrl(file: { storage_path: string; mime_type: string | null; file_name: string }, purchaseId: string) {
  return isOrderStatusLink(file, purchaseId) ? safeOrderStatusUrl(file.file_name) : null
}

// URL attachments use a unique metadata key. There is no Storage object.
export async function saveOrderStatusLink(client: SupabaseClient, purchaseId: string, userId: string, url: string | null) {
  const storage_path = linkPath(purchaseId)
  const query = client.from('purchase_attachments')
  if (!url) return await query.delete().eq('purchase_id', purchaseId).eq('storage_path', storage_path).eq('mime_type', linkMimeType)
  return await query.upsert({
    purchase_id: purchaseId,
    storage_path,
    file_name: url,
    mime_type: linkMimeType,
    attachment_type: 'other',
    uploaded_by_user_id: userId,
  }, { onConflict: 'storage_path' })
}
