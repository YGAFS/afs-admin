import type { Category, PurchaseRequest, PurchaseStatus } from './types'
import type { Role } from '@/app/providers'

export const STATUS_BADGE: Record<PurchaseStatus, { label: string; className: string }> = {
  draft:                 { label: 'Draft',                className: 'text-ink-faint font-medium' },
  submitted:             { label: 'Submitted',            className: 'text-ink-muted font-medium' },
  under_review:          { label: 'Under Review',         className: 'text-amber-600 font-semibold' },
  more_info_requested:   { label: 'More Info Requested',  className: 'text-signal-neg font-semibold' },
  approved:              { label: 'Approved',              className: 'text-signal-pos font-semibold' },
  rejected:              { label: 'Rejected',              className: 'text-signal-neg font-semibold' },
  ordered:               { label: 'Ordered',               className: 'text-ink-muted font-medium' },
  awaiting_po:           { label: 'Awaiting PO',           className: 'text-amber-600 font-semibold' },
  po_received:           { label: 'PO Received',           className: 'text-ink-muted font-medium' },
  awaiting_bookkeeping:  { label: 'Awaiting Bookkeeping', className: 'text-amber-600 font-semibold' },
  accounting_recorded:   { label: 'Accounting Recorded',   className: 'text-ink-muted font-medium' },
  customer_billed:       { label: 'Customer Billed',       className: 'text-signal-pos font-semibold' },
  closed:                { label: 'Closed',                 className: 'text-ink-faint font-medium' },
}

/** Which statuses this request will pass through, given its chargeback/PO flags. Used to render progress steps. */
export function applicableStatusSequence(req: Pick<PurchaseRequest, 'is_customer_chargeback' | 'po_required'>): PurchaseStatus[] {
  const seq: PurchaseStatus[] = ['draft', 'submitted', 'under_review', 'approved', 'ordered']
  if (req.is_customer_chargeback && req.po_required === 'yes') {
    seq.push('awaiting_po', 'po_received')
  }
  seq.push('awaiting_bookkeeping', 'accounting_recorded')
  if (req.is_customer_chargeback) {
    seq.push('customer_billed')
  }
  seq.push('closed')
  return seq
}

/** What needs to happen next, and who owns it — powers the detail page's "next step" prompt and dashboard counts. */
export function computeNextAction(req: PurchaseRequest): { role: Role; label: string } | null {
  switch (req.status) {
    case 'draft':               return { role: 'requester', label: 'Submit the request' }
    case 'submitted':
    case 'under_review':        return { role: 'purchasing', label: 'Review is required' }
    case 'more_info_requested': return { role: 'requester', label: 'Provide additional information' }
    case 'approved':            return { role: 'purchasing', label: 'Place the order' }
    case 'ordered':              return { role: 'purchasing', label: 'Continue to the next step' }
    case 'awaiting_po':          return { role: 'operations', label: 'Enter the PO number' }
    case 'po_received':          return { role: 'purchasing', label: 'Prepare for bookkeeping' }
    case 'awaiting_bookkeeping': return { role: 'bookkeeping', label: 'Accounting is required' }
    case 'accounting_recorded':
      return req.is_customer_chargeback
        ? { role: 'bookkeeping', label: 'Process customer billing' }
        : { role: 'purchasing', label: 'The request can be closed' }
    case 'customer_billed':      return { role: 'purchasing', label: 'The request can be closed' }
    case 'rejected':
    case 'closed':
    default:
      return null
  }
}

/** Submit-time validation: `errors` block submission, `warnings` are shown but don't block it. */
export function missingRequiredFields(
  req: Pick<PurchaseRequest, 'item_name' | 'quantity' | 'sku' | 'product_url' | 'specifications' | 'is_customer_chargeback' | 'customer_id' | 'po_required'>,
  category: Category | null
): { errors: string[]; warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []

  if (!req.item_name?.trim()) errors.push('Enter an item name.')
  if (!req.quantity || req.quantity <= 0) errors.push('Enter a quantity.')

  if (category?.requires_identifier) {
    if (!req.sku?.trim() && !req.product_url?.trim()) {
      errors.push(`The "${category.name}" category requires either an SKU or a product URL.`)
    }
    if (!req.specifications?.trim()) {
      warnings.push('Adding specifications can help the team process this faster.')
    }
  }

  if (req.is_customer_chargeback) {
    if (!req.customer_id) errors.push('Select a customer for a chargeback request.')
    if (req.po_required === 'unknown') warnings.push('Confirm whether a PO is required if you are unsure.')
  }

  return { errors, warnings }
}

/**
 * Whether a status transition is currently allowed given the request's own
 * data — returns a reason string if blocked, or null if OK. Called by every
 * transition button, not just at submit time.
 */
export function isBlocked(req: PurchaseRequest, targetStatus: PurchaseStatus, category: Category | null): string | null {
  if (targetStatus === 'submitted') {
    const { errors } = missingRequiredFields(req, category)
    if (errors.length) return errors[0]
  }

  if (targetStatus === 'accounting_recorded' && req.is_customer_chargeback && req.po_required === 'yes' && !req.po_number?.trim()) {
    return 'Enter a PO number before marking accounting as recorded.'
  }

  if (targetStatus === 'customer_billed' && !req.accounting_recorded) {
    return 'Accounting must be recorded first.'
  }

  if (targetStatus === 'closed') {
    if (req.is_customer_chargeback && req.customer_billing_status !== 'billed') {
      return 'Customer billing must be completed before closing the request.'
    }
    if (!req.is_customer_chargeback && !req.accounting_recorded) {
      return 'Accounting must be recorded before closing the request.'
    }
  }

  return null
}
