'use client'

import { useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import type { Role } from '@/app/providers'
import { useAuth } from '@/app/providers'
import { isBlocked } from '@/lib/purchaseRequestStatus'
import { visibleSections, canEditPurchasing, canEditPo, canEditAccounting } from '@/lib/purchaseRequestAccess'
import { logActivity } from '@/lib/activity'
import type { Category, Customer, PaymentMethod, PurchaseRequest, PurchaseStatus } from '@/lib/types'
import { useEffect } from 'react'
import SendToBookkeepingButton from './SendToBookkeepingButton'
import AttachmentUploader from './AttachmentUploader'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder'
)

const inputClass = 'w-full border border-line rounded-lg px-3 py-2 text-sm disabled:bg-pill disabled:text-ink-faint'
const labelClass = 'block text-xs font-semibold text-ink-muted mb-1'

interface Props {
  req: PurchaseRequest
  category: Category | null
  role: Role
  onChanged: () => void
}

export default function RequestDetailSections({ req, category, role, onChanged }: Props) {
  const { user } = useAuth()
  const sections = visibleSections(role, req)
  const [error, setError] = useState<string | null>(null)

  async function update(payload: Partial<PurchaseRequest>) {
    await supabase.from('purchase_requests').update(payload).eq('id', req.id)
  }

  async function transition(target: PurchaseStatus, payload: Partial<PurchaseRequest>, actionLabel: string) {
    const merged = { ...req, ...payload } as PurchaseRequest
    const reason = isBlocked(merged, target, category)
    if (reason) { setError(reason); return }
    setError(null)
    await update({ ...payload, status: target })
    await logActivity(req.id, user?.email ?? '', target, `${user?.email}: ${actionLabel}`)
    onChanged()
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-50 border border-red-200 text-signal-neg text-sm rounded-lg px-3 py-2">{error}</div>
      )}

      {sections.purchasing && (
        <PurchasingSection
          req={req}
          userEmail={user?.email ?? ''}
          editable={canEditPurchasing(role) && !['closed', 'rejected'].includes(req.status)}
          canApprove={canEditPurchasing(role) && ['submitted', 'under_review'].includes(req.status)}
          onApprove={() => transition('approved', { reviewed_by: user?.email ?? null, reviewed_at: new Date().toISOString() }, 'Approved the request')}
          onReject={reason => transition('rejected', { reviewed_by: user?.email ?? null, reviewed_at: new Date().toISOString(), rejection_reason: reason }, `Rejected the request (${reason})`)}
          onRequestInfo={() => transition('more_info_requested', {}, 'Requested additional information')}
          onSaveOrder={payload => {
            const nextStatus: PurchaseStatus = req.is_customer_chargeback && req.po_required === 'yes' ? 'awaiting_po' : 'awaiting_bookkeeping'
            transition(nextStatus, { ...payload, purchased_by: user?.email ?? null }, 'Entered purchase order details')
          }}
          onUpdate={update}
        />
      )}

      {sections.poBilling && (
        <PoBillingSection
          req={req}
          editablePo={canEditPo(role) && !['closed', 'rejected'].includes(req.status)}
          onSavePo={(poNumber, notes) => {
            const detail = req.po_number ? `Updated PO number from ${req.po_number} → ${poNumber}` : `Entered PO number ${poNumber}`
            const payload: Partial<PurchaseRequest> = {
              po_number: poNumber,
              billing_notes: notes,
              po_entered_by: user?.email ?? null,
              po_entered_at: new Date().toISOString(),
            }
            if (req.status === 'awaiting_po') {
              transition('po_received', payload, detail)
            } else {
              update(payload).then(() => { logActivity(req.id, user?.email ?? '', 'po_updated', detail); onChanged() })
            }
          }}
        />
      )}

      {sections.accounting && (
        <AccountingSection
          req={req}
          editable={canEditAccounting(role)}
          onSendToBookkeeping={() => update({ ready_for_bookkeeping: true, ready_for_bookkeeping_at: new Date().toISOString(), sent_to_bookkeeping_at: new Date().toISOString(), sent_to_bookkeeping_by: user?.email ?? null }).then(() => { logActivity(req.id, user?.email ?? '', 'sent_to_bookkeeping', `${user?.email} sent the request to bookkeeping`); onChanged() })}
          onMarkRecorded={() => transition('accounting_recorded', { accounting_recorded: true, accounting_recorded_by: user?.email ?? null, accounting_recorded_at: new Date().toISOString() }, 'Recorded the accounting entry')}
          onMarkBilled={() => transition('customer_billed', { customer_billing_status: 'billed', customer_billed_by: user?.email ?? null, customer_billed_at: new Date().toISOString() }, 'Completed customer billing')}
          onClose={() => transition('closed', {}, 'Closed the request')}
        />
      )}
    </div>
  )
}

// ── Purchasing ───────────────────────────────────────────────────────────

function PurchasingSection({ req, userEmail, editable, canApprove, onApprove, onReject, onRequestInfo, onSaveOrder, onUpdate }: {
  req: PurchaseRequest
  userEmail: string
  editable: boolean
  canApprove: boolean
  onApprove: () => void
  onReject: (reason: string) => void
  onRequestInfo: () => void
  onSaveOrder: (payload: Partial<PurchaseRequest>) => void
  onUpdate: (payload: Partial<PurchaseRequest>) => Promise<void>
}) {
  const [form, setForm] = useState<Partial<PurchaseRequest>>(req)
  const [methods, setMethods] = useState<PaymentMethod[]>([])
  const [rejectReason, setRejectReason] = useState('')
  const [showReject, setShowReject] = useState(false)

  useEffect(() => {
    supabase.from('payment_methods').select('id, company_id, label').eq('company_id', req.company_id).order('label')
      .then(({ data }) => setMethods((data as PaymentMethod[]) ?? []))
  }, [req.company_id])

  function set<K extends keyof PurchaseRequest>(key: K, val: PurchaseRequest[K]) {
    setForm(f => ({ ...f, [key]: val }))
  }

  const canOrder = editable && (req.status === 'approved' || req.status === 'ordered')

  return (
    <div className="bg-white rounded-2xl border border-line-soft p-6 space-y-4">
      <h2 className="text-sm font-semibold text-ink">Purchase Processing</h2>

      {canApprove && (
        <div className="flex gap-2">
          <button onClick={onApprove} className="px-3 py-1.5 text-xs text-white bg-ink rounded-lg hover:bg-ink/90">Approve</button>
          <button onClick={() => setShowReject(s => !s)} className="px-3 py-1.5 text-xs text-ink-muted border border-line bg-white rounded-lg hover:bg-pill">Reject</button>
          <button onClick={onRequestInfo} className="px-3 py-1.5 text-xs text-ink-muted border border-line bg-white rounded-lg hover:bg-pill">Request More Info</button>
        </div>
      )}
      {showReject && (
        <div className="flex gap-2">
          <input value={rejectReason} onChange={e => setRejectReason(e.target.value)} placeholder="Reason for rejection" className={inputClass} />
          <button onClick={() => { onReject(rejectReason); setShowReject(false) }} className="px-3 py-1.5 text-xs text-white bg-signal-neg rounded-lg shrink-0">Confirm Rejection</button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={labelClass}>Vendor</label>
          <input disabled={!editable} value={form.vendor ?? ''} onChange={e => set('vendor', e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Actual Quantity</label>
          <input disabled={!editable} type="number" value={form.actual_quantity ?? ''} onChange={e => set('actual_quantity', e.target.value === '' ? null : parseFloat(e.target.value))} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Subtotal</label>
          <input disabled={!editable} type="number" step="0.01" value={form.subtotal ?? ''} onChange={e => set('subtotal', e.target.value === '' ? null : parseFloat(e.target.value))} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Tax</label>
          <input disabled={!editable} type="number" step="0.01" value={form.tax ?? ''} onChange={e => set('tax', e.target.value === '' ? null : parseFloat(e.target.value))} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Shipping</label>
          <input disabled={!editable} type="number" step="0.01" value={form.shipping ?? ''} onChange={e => set('shipping', e.target.value === '' ? null : parseFloat(e.target.value))} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Total</label>
          <input disabled={!editable} type="number" step="0.01" value={form.total ?? ''} onChange={e => set('total', e.target.value === '' ? null : parseFloat(e.target.value))} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Currency</label>
          <select disabled={!editable} value={form.currency ?? 'CAD'} onChange={e => set('currency', e.target.value as PurchaseRequest['currency'])} className={inputClass}>
            <option value="CAD">CAD</option>
            <option value="USD">USD</option>
          </select>
        </div>
        <div>
          <label className={labelClass}>Payment Card</label>
          <select disabled={!editable} value={form.payment_method_id ?? ''} onChange={e => set('payment_method_id', e.target.value)} className={inputClass}>
            <option value="">Select</option>
            {methods.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass}>Order Date</label>
          <input disabled={!editable} type="date" value={form.order_date ?? ''} onChange={e => set('order_date', e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Order Number</label>
          <input disabled={!editable} value={form.order_number ?? ''} onChange={e => set('order_number', e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Expected Arrival</label>
          <input disabled={!editable} type="date" value={form.expected_delivery_date ?? ''} onChange={e => set('expected_delivery_date', e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Actual Arrival</label>
          <input disabled={!editable} type="date" value={form.actual_delivery_date ?? ''} onChange={e => set('actual_delivery_date', e.target.value)} className={inputClass} />
        </div>
        <div className="col-span-2">
          <label className={labelClass}>Purchase Notes</label>
          <textarea disabled={!editable} value={form.purchase_notes ?? ''} onChange={e => set('purchase_notes', e.target.value)} className={inputClass} rows={2} />
        </div>
      </div>

      <AttachmentUploader
        purchaseRequestId={req.id}
        fileType="receipt"
        label="Receipt / Invoice"
        editable={editable}
        uploadedBy={userEmail}
      />

      {editable && (
        <div className="flex justify-end gap-2 border-t border-line-soft pt-4">
          <button onClick={() => onUpdate(form)} className="px-3 py-1.5 text-sm text-ink-muted border border-line bg-white rounded-lg hover:bg-pill">Save</button>
          {canOrder && (
            <button onClick={() => onSaveOrder(form)} className="px-3 py-1.5 text-sm text-white bg-ink rounded-lg hover:bg-ink/90">
              Mark as Ordered
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ── PO / Billing ─────────────────────────────────────────────────────────

function PoBillingSection({ req, editablePo, onSavePo }: {
  req: PurchaseRequest
  editablePo: boolean
  onSavePo: (poNumber: string, notes: string) => void
}) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [poNumber, setPoNumber] = useState(req.po_number ?? '')
  const [notes, setNotes] = useState(req.billing_notes ?? '')

  useEffect(() => {
    if (!req.customer_id) return
    supabase.from('customers').select('*').eq('id', req.customer_id).maybeSingle()
      .then(({ data }) => setCustomer((data as Customer) ?? null))
  }, [req.customer_id])

  return (
    <div className="bg-white rounded-2xl border border-line-soft p-6 space-y-4">
      <h2 className="text-sm font-semibold text-ink">Customer Billing / PO</h2>
      <div className="grid grid-cols-2 gap-4 text-sm">
        <div>
          <div className={labelClass}>Customer</div>
          <div className="text-ink">{customer?.name ?? '-'}</div>
        </div>
        <div>
          <div className={labelClass}>PO Required</div>
          <div className="text-ink">{req.po_required === 'yes' ? 'Yes' : req.po_required === 'no' ? 'No' : 'Unknown'}</div>
        </div>
      </div>

      {req.po_required === 'yes' && (
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelClass}>PO Number</label>
            <input disabled={!editablePo} value={poNumber} onChange={e => setPoNumber(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Notes</label>
            <input disabled={!editablePo} value={notes} onChange={e => setNotes(e.target.value)} className={inputClass} />
          </div>
          {req.po_entered_by && (
            <p className="col-span-2 text-xs text-ink-faint">
              Entered by {req.po_entered_by} ({req.po_entered_at ? new Date(req.po_entered_at).toLocaleString('en-US') : ''})
            </p>
          )}
          {editablePo && (
            <div className="col-span-2 flex justify-end">
              <button
                onClick={() => onSavePo(poNumber, notes)}
                disabled={!poNumber.trim()}
                className="px-3 py-1.5 text-sm text-white bg-ink rounded-lg hover:bg-ink/90 disabled:bg-ink-faint"
              >
                Save PO
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Accounting ───────────────────────────────────────────────────────────

function AccountingSection({ req, editable, onSendToBookkeeping, onMarkRecorded, onMarkBilled, onClose }: {
  req: PurchaseRequest
  editable: boolean
  onSendToBookkeeping: () => void
  onMarkRecorded: () => void
  onMarkBilled: () => void
  onClose: () => void
}) {
  return (
    <div className="bg-white rounded-2xl border border-line-soft p-6 space-y-4">
      <h2 className="text-sm font-semibold text-ink">Bookkeeping / Accounting</h2>

      <div className="grid grid-cols-2 gap-4 text-sm">
        <StatusRow label="Sent to Bookkeeping" done={!!req.sent_to_bookkeeping_at} detail={req.sent_to_bookkeeping_by} at={req.sent_to_bookkeeping_at} />
        <StatusRow label="Accounting Recorded" done={req.accounting_recorded} detail={req.accounting_recorded_by} at={req.accounting_recorded_at} />
        {req.is_customer_chargeback && (
          <StatusRow label="Customer Billed" done={req.customer_billing_status === 'billed'} detail={req.customer_billed_by} at={req.customer_billed_at} />
        )}
      </div>

      {editable && (
        <div className="flex flex-wrap gap-2 border-t border-line-soft pt-4">
          {req.status === 'po_received' || req.status === 'ordered' ? (
            <SendToBookkeepingButton req={req} onSent={onSendToBookkeeping} />
          ) : null}
          {req.status === 'awaiting_bookkeeping' && (
            <button onClick={onMarkRecorded} className="px-3 py-1.5 text-sm text-white bg-ink rounded-lg hover:bg-ink/90">
              Mark Accounting as Recorded
            </button>
          )}
          {req.status === 'accounting_recorded' && req.is_customer_chargeback && (
            <button onClick={onMarkBilled} className="px-3 py-1.5 text-sm text-white bg-ink rounded-lg hover:bg-ink/90">
              Mark Customer Billing as Complete
            </button>
          )}
          {(req.status === 'accounting_recorded' && !req.is_customer_chargeback) || req.status === 'customer_billed' ? (
            <button onClick={onClose} className="px-3 py-1.5 text-sm text-ink-muted border border-line bg-white rounded-lg hover:bg-pill">
              Close Request
            </button>
          ) : null}
        </div>
      )}
    </div>
  )
}

function StatusRow({ label, done, detail, at }: { label: string; done: boolean; detail: string | null; at: string | null }) {
  return (
    <div>
      <div className={labelClass}>{label}</div>
      <div className={done ? 'text-signal-pos font-medium' : 'text-ink-faint'}>
        {done ? 'Complete' : 'Pending'}
      </div>
      {done && detail && (
        <p className="text-xs text-ink-faint">{detail} · {at ? new Date(at).toLocaleString('en-US') : ''}</p>
      )}
    </div>
  )
}
