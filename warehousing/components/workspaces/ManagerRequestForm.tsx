'use client'

import { useRef, useState } from 'react'

type Item = { id: number; name: string; quantity: string; reference: string; notes: string }

function newItem(id: number): Item {
  return { id, name: '', quantity: '1', reference: '', notes: '' }
}

const fieldClass = 'block w-full mt-1 rounded-lg border border-line px-3 py-2 text-sm font-normal text-ink'
const labelClass = 'block text-xs font-semibold text-ink-muted'
const primary = 'rounded-lg bg-ink px-4 py-2 text-sm text-white hover:bg-ink/90'
const secondary = 'rounded-lg border border-line bg-white px-4 py-2 text-sm text-ink-muted hover:bg-pill'

export default function ManagerRequestForm({ facilities }: { facilities: readonly string[] }) {
  const [facility, setFacility] = useState(facilities.length === 1 ? facilities[0] : '')
  const [billing, setBilling] = useState<'' | 'yes' | 'no'>('')
  const [customer, setCustomer] = useState('')
  const [items, setItems] = useState<Item[]>(() => [newItem(1)])
  const nextId = useRef(2)
  const review = useRef<HTMLDialogElement>(null)
  const [confirmed, setConfirmed] = useState(false)

  function updateItem(id: number, patch: Partial<Omit<Item, 'id'>>) {
    setItems(current => current.map(item => item.id === id ? { ...item, ...patch } : item))
  }

  function addItem() {
    const item = newItem(nextId.current++)
    setItems(current => [...current, item])
  }

  function startNewRequest() {
    setFacility(facilities.length === 1 ? facilities[0] : '')
    setBilling('')
    setCustomer('')
    setItems([newItem(1)])
    nextId.current = 2
    setConfirmed(false)
  }

  if (confirmed) {
    return (
      <div className="space-y-4 rounded-2xl border border-line-soft bg-white p-6">
        <p role="status" className="text-sm font-semibold text-ink">Request confirmed in preview.</p>
        <button type="button" className={secondary} onClick={startNewRequest}>Start a new request</button>
      </div>
    )
  }

  return (
    <>
      <form className="space-y-6 rounded-2xl border border-line-soft bg-white p-6" onSubmit={event => {
        event.preventDefault()
        review.current?.showModal()
      }}>
        <label className={labelClass}>Delivery facility *
          <select required value={facility} onChange={e => setFacility(e.target.value)} className={fieldClass}>
            <option value="" disabled>Choose facility</option>
            {facilities.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>

        <fieldset>
          <legend className={labelClass}>Bill this purchase to a customer? *</legend>
          <div className="mt-2 flex gap-5">
            <label className="flex items-center gap-2"><input type="radio" name="billing" value="yes" required checked={billing === 'yes'} onChange={() => setBilling('yes')} />Yes</label>
            <label className="flex items-center gap-2"><input type="radio" name="billing" value="no" required checked={billing === 'no'} onChange={() => { setBilling('no'); setCustomer('') }} />No</label>
          </div>
          {billing === 'yes' && (
            <label className={`${labelClass} mt-4`}>Customer company name *
              <input required pattern=".*\S.*" value={customer} onChange={e => setCustomer(e.target.value)} className={fieldClass} />
            </label>
          )}
        </fieldset>

        {items.map((item, index) => (
          <fieldset key={item.id} className="min-w-0 border-t border-line-soft">
            <legend className="sr-only">Item {index + 1}</legend>
            <div className="flex items-center justify-between gap-3 pt-4 pb-3">
              <span aria-hidden="true" className="text-sm font-semibold text-ink">Item {index + 1}</span>
              {items.length > 1 && (
                <button type="button" className="text-xs text-ink-muted hover:text-signal-neg" aria-label={`Remove item ${index + 1}`}
                  onClick={() => setItems(current => current.filter(line => line.id !== item.id))}>Remove</button>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
              <label className={labelClass}>Item name *
                <input required pattern=".*\S.*" autoFocus={item.id > 1} value={item.name} onChange={e => updateItem(item.id, { name: e.target.value })} className={fieldClass} />
              </label>
              <label className={labelClass}>Quantity *
                <input required type="number" min="1" step="1" value={item.quantity} onChange={e => updateItem(item.id, { quantity: e.target.value })} className={fieldClass} />
              </label>
              <label className={`${labelClass} sm:col-span-2`}>Product link or SKU
                <input value={item.reference} onChange={e => updateItem(item.id, { reference: e.target.value })} className={fieldClass} />
              </label>
              <label className={`${labelClass} sm:col-span-2`}>Notes
                <textarea rows={2} value={item.notes} onChange={e => updateItem(item.id, { notes: e.target.value })} className={fieldClass} />
              </label>
            </div>
          </fieldset>
        ))}
        <button type="button" className={secondary} onClick={addItem}>+ Add item</button>
        <div className="flex justify-end border-t border-line-soft pt-4">
          <button type="submit" className={primary}>Submit request</button>
        </div>
      </form>

      <dialog ref={review} aria-labelledby="request-review-title"
        className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-2xl border border-line-soft bg-white p-6 text-sm text-ink shadow-xl backdrop:bg-black/40">
        <h2 id="request-review-title" className="text-lg font-bold">Is this order correct?</h2>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          <dt className="text-ink-muted">Delivery facility</dt><dd>{facility}</dd>
          <dt className="text-ink-muted">Bill to customer</dt><dd>{billing === 'yes' ? 'Yes' : 'No'}</dd>
          {billing === 'yes' && <><dt className="text-ink-muted">Customer company</dt><dd className="break-words">{customer.trim()}</dd></>}
        </dl>
        <h3 className="mt-5 font-semibold">Requested items ({items.length})</h3>
        <ol className="mb-5 divide-y divide-line-soft">
          {items.map(item => (
            <li key={item.id} className="py-3">
              <div className="flex justify-between gap-4"><strong className="min-w-0 break-words font-medium">{item.name.trim()}</strong><span className="shrink-0">Qty {item.quantity}</span></div>
              {item.reference.trim() && <div className="mt-1 break-all text-xs text-ink-muted">Product link or SKU · {item.reference.trim()}</div>}
              {item.notes.trim() && <p className="mt-1 whitespace-pre-wrap break-words text-sm">{item.notes.trim()}</p>}
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap justify-end gap-2 border-t border-line-soft pt-4">
          <button type="button" autoFocus className={secondary} onClick={() => review.current?.close()}>Edit request</button>
          <button type="button" className={primary} onClick={() => { review.current?.close(); setConfirmed(true) }}>Confirm request</button>
        </div>
      </dialog>
    </>
  )
}
