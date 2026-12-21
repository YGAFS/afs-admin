'use client'

import { useEffect, useId, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadDeliveryThumbnail } from '@/lib/loadDeliveryThumbnail'

export default function PurchaseItemPreview({ children, client, paths, vendor, name }: {
  children: ReactNode
  client: SupabaseClient
  paths: string[]
  vendor: string
  name: string
}) {
  const id = useId()
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const [requested, setRequested] = useState(false)
  const [url, setUrl] = useState<string | null>()

  useEffect(() => {
    if (!requested) return
    const controller = new AbortController()
    let objectUrl: string | null = null
    void loadDeliveryThumbnail(client, paths, vendor, controller.signal).then(thumbnail => {
      if (controller.signal.aborted) return
      objectUrl = thumbnail ? URL.createObjectURL(thumbnail) : null
      setUrl(objectUrl)
    }).catch(() => { if (!controller.signal.aborted) setUrl(null) })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [client, paths, requested, vendor])

  useEffect(() => {
    if (!position) return
    const dismiss = () => setPosition(null)
    window.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', dismiss)
    return () => {
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [position])

  function show(anchor: HTMLDivElement) {
    const bounds = anchor.getBoundingClientRect()
    setPosition({
      x: Math.max(8, Math.min(bounds.right + 8, window.innerWidth - 184)),
      y: Math.max(8, Math.min(bounds.top, window.innerHeight - 184)),
    })
    setRequested(true)
  }

  return <div
    onMouseEnter={event => show(event.currentTarget)}
    onMouseLeave={() => setPosition(null)}
    onFocus={event => show(event.currentTarget)}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPosition(null) }}
    onKeyDown={event => { if (event.key === 'Escape') setPosition(null) }}
    aria-describedby={position && url !== null ? id : undefined}
  >
    {children}
    {position && url !== null && createPortal(
      <div
        id={id}
        role="tooltip"
        style={{ left: position.x, top: position.y }}
        className="pointer-events-none fixed z-40 grid size-44 place-items-center overflow-hidden rounded-xl border border-line-soft bg-white p-2 shadow-lg"
      >
        {url ? <img src={url} alt={name} className="size-full object-contain" />
          : <span className="text-xs text-ink-muted">Loading product image…</span>}
      </div>,
      document.body,
    )}
  </div>
}
