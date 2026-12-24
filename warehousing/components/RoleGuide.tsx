'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import type { Role } from '@/app/providers'

const guides = {
  admin: {
    name: 'Admin',
    steps: [
      ['Review requests', 'Check Overview for upcoming deliveries. Open Purchase Requests and select a request to see the items and quantities.'],
      ['Record an order', 'Use Record a Purchase for a direct order or start from a request to keep it linked. Paste a confirmation or add a PDF. Verify the vendor, company, amounts and card before saving.'],
      ['Follow up', 'In Purchase History, open the item to check its invoice. Use Report on your own purchases to notify the bookkeeper. Right-click to update the ledger check after posting.'],
      ['Manage access', 'Open Administration to review user roles, payment cards and the bookkeeping email address.'],
    ],
    updates: [
      ['2026-12-24', 'Purchase History shares ledger checks with Bookkeepers. Purchase details now include a collapsible accounting breakdown.'],
      ['2026-12-23', 'Cropped Uline order tables can be recognized without the logo.'],
      ['2026-12-22', 'Purchase entry reads PDFs and links duplicate orders to the existing record.'],
    ],
  },
  requester: {
    name: 'Warehouse Manager',
    steps: [
      ['Create a request', 'Open New Request. Choose the company and location, describe each item and quantity, and attach any supporting files before submitting.'],
      ['Track progress', 'Find the request in Purchase Requests. Use its request number when following up with the purchasing team.'],
      ['Confirm delivery', 'Open My Deliveries and match the items to the shipment. Choose Mark delivered when they arrive, or right-click the row to enter the actual delivery date.'],
    ],
    updates: [
      ['2026-12-24', 'The new welcome screen and role guides are available from your workspace.'],
      ['2026-12-21', 'Supported orders have image previews and an order status link in the right-click menu.'],
      ['2026-12-11', 'You can enter a delivery completion date from purchase history.'],
    ],
  },
  bookkeeping: {
    name: 'Bookkeeper',
    steps: [
      ['Find the purchase', 'Open Recorded Purchases. Select the company, then search by item, vendor or purchase number. Open the item name to review the order.'],
      ['Match the invoice', 'Below Items, compare quantities, unit prices, tax, shipping and the total with the attachment. Check the currency and card ending. A dash means no value was saved. Select Hide details to collapse the breakdown.'],
      ['Check off the entry', 'After posting in your accounting system, right-click the purchase row and choose Mark as recorded in ledger. The green check is shared with Admin. Choose Remove ledger check to undo it.'],
      ['Read the status', 'Reported tracks the bookkeeping notification. The ledger check confirms manual posting and does not send an email or create a journal entry.'],
    ],
    updates: [
      ['2026-12-24', 'Right-click to add or remove a ledger check. The accounting breakdown opens automatically below Items.'],
      ['2026-12-21', 'Purchase history shows shared reporting status and previews for supported orders.'],
      ['2026-12-11', 'Advanced filters help narrow the purchase list.'],
    ],
  },
} as const

type GuideRole = keyof typeof guides
function guideFor(role: Role): GuideRole {
  if (role === 'operations') return 'bookkeeping'
  if (role === 'purchasing') return 'admin'
  return role
}

function Steps({ selected, intro = false }: { selected: GuideRole; intro?: boolean }) {
  return <ol className="divide-y divide-line-soft">
    {guides[selected].steps.slice(0, intro ? 3 : undefined).map(([title, text], index) =>
      <li key={title} className="flex gap-3 py-4 text-sm">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-pill text-xs font-semibold">{index + 1}</span>
        <div><h3 className="font-semibold">{title}</h3><p className="mt-1 leading-relaxed text-ink-muted">{text}</p></div>
      </li>)}
  </ol>
}

export function RoleGuide({ role }: { role: Role }) {
  const [selected, select] = useState(guideFor(role))
  const guide = guides[selected]
  return <div className="space-y-5">
    <div className="flex flex-wrap gap-2 border-b border-line-soft" role="group" aria-label="Role guides">
      {(Object.keys(guides) as GuideRole[]).map(key =>
        <button key={key} aria-pressed={key === selected} onClick={() => select(key)}
          className="border-b-2 border-transparent px-4 py-3 text-sm font-semibold text-ink-muted hover:bg-pill aria-pressed:border-ink aria-pressed:text-ink">{guides[key].name}</button>)}
    </div>
    <section className="rounded-xl border border-line-soft bg-white px-6 pb-2 pt-5">
      <h2 className="text-lg font-semibold">{guide.name} guide</h2>
      <Steps selected={selected} />
    </section>
    <section className="rounded-xl border border-line-soft bg-white px-6 pb-2 pt-5">
      <h2 className="mb-2 text-lg font-semibold">Updates &amp; patch notes · {guide.name}</h2>
      <ul className="divide-y divide-line-soft">{guide.updates.map(([date, note]) =>
        <li key={date} className="flex flex-wrap gap-x-6 gap-y-1 py-4 text-sm"><time className="text-ink-muted">{date}</time><span className="min-w-52 flex-1">{note}</span></li>)}</ul>
    </section>
  </div>
}

export function Welcome({ role, userId }: { role: Role; userId: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const key = 'warehousing:welcome:v1:' + userId + ':' + role
  useEffect(() => {
    if (role === 'operations' || role === 'purchasing') return
    try { if (localStorage.getItem(key)) return } catch {}
    dialog.current?.showModal()
  }, [key, role])
  const selected = guideFor(role)
  function dismiss() {
    try { localStorage.setItem(key, 'seen') } catch {}
    dialog.current?.close()
  }
  return <dialog ref={dialog} onCancel={dismiss} aria-labelledby="welcome-title"
    className="m-auto max-h-[90vh] w-[min(92vw,560px)] overflow-auto rounded-2xl bg-white p-6 text-ink shadow-xl backdrop:bg-black/40">
    <p className="text-xs font-semibold uppercase tracking-widest text-ink-muted">AFS Warehousing</p>
    <h2 id="welcome-title" className="my-2 text-xl font-bold">Getting started as {role === 'admin' ? 'an' : 'a'} {guides[selected].name}</h2>
    <Steps selected={selected} intro />
    <div className="flex items-center justify-between gap-3 border-t border-line-soft pt-4 text-sm font-semibold">
      <Link href={role === 'admin' ? '/admin?section=guide' : '/guide'} onClick={dismiss}>How to Use &amp; Updates →</Link>
      <button autoFocus onClick={dismiss} className="rounded-lg bg-ink px-4 py-2 text-white">Get started</button>
    </div>
  </dialog>
}
