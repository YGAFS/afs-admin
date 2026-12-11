'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@supabase/supabase-js'
import { useAuth } from '@/app/providers'

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder')

type PurchaseRow = {
  id: string
  purchase_number: string
  title: string | null
  notes: string | null
  company_id: string
  vendor_name: string | null
  order_date: string | null
  expected_delivery_date: string | null
  order_number: string | null
  created_at: string
  created_by_email: string
  card_last4_snapshot: string | null
  total: number | null
  currency: string
  purchase_request_id: string | null
  item_names: string[]
  search_text: string
}

type SortKey = 'item-asc' | 'created-desc' | 'created-asc' | 'order-desc' | 'order-asc'
type CompanyFilter = 'all' | 'afs' | 'tnt' | 'zfs'

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: 'item-asc', label: 'Item name (A–Z)' },
  { value: 'created-desc', label: 'Recently registered' },
  { value: 'created-asc', label: 'Oldest registered' },
  { value: 'order-desc', label: 'Purchase date (newest)' },
  { value: 'order-asc', label: 'Purchase date (oldest)' },
]

const DEFAULT_SORT: SortKey = 'item-asc'

function isSortKey(value: string | null): value is SortKey {
  return SORT_OPTIONS.some(option => option.value === value)
}

function addSearchValue(values: string[], value: unknown) {
  if (typeof value === 'number') {
    values.push(String(value), value.toFixed(2))
  } else if (typeof value === 'string' && value.trim()) {
    values.push(value.trim())
  }
}

export default function PurchaseHistory() {
  const { user } = useAuth()
  const [rows, setRows] = useState<PurchaseRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortKey>(DEFAULT_SORT)
  const [companyFilter, setCompanyFilter] = useState<CompanyFilter>('all')
  const [preferenceLoaded, setPreferenceLoaded] = useState(false)

  useEffect(() => {
    if (!user?.id) return
    const key = `warehousing:purchase-history-sort:${user.id}`
    const saved = localStorage.getItem(key)
    if (saved && isSortKey(saved)) setSort(saved)
    const savedCompany = localStorage.getItem(`warehousing:purchase-history-company:${user.id}`)
    if (savedCompany === 'all' || savedCompany === 'afs' || savedCompany === 'tnt' || savedCompany === 'zfs') setCompanyFilter(savedCompany)
    setPreferenceLoaded(true)
  }, [user?.id])

  useEffect(() => {
    if (!user?.id || !preferenceLoaded) return
    localStorage.setItem(`warehousing:purchase-history-sort:${user.id}`, sort)
  }, [preferenceLoaded, sort, user?.id])

  useEffect(() => {
    if (!user?.id || !preferenceLoaded) return
    localStorage.setItem(`warehousing:purchase-history-company:${user.id}`, companyFilter)
  }, [companyFilter, preferenceLoaded, user?.id])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setLoadError(null)
      const { data: purchases, error: purchaseError } = await supabase
        .from('purchases')
        .select('id,purchase_number,title,notes,company_id,vendor_name,order_date,expected_delivery_date,order_number,created_at,created_by_email,card_last4_snapshot,total,currency,purchase_request_id,shipping_location_text,description,subtotal,tax,shipping,status,category_id,location_id,payment_method_id')
        .order('created_at', { ascending: false })

      if (!active) return
      if (purchaseError) {
        setLoadError(purchaseError.message)
        setRows([])
        setLoading(false)
        return
      }

      const purchaseRows = purchases ?? []
      const ids = purchaseRows.map(row => row.id)
      const [linesResult, attachmentsResult, methodsResult, categoriesResult, locationsResult, itemsResult] = await Promise.all([
        ids.length ? supabase.from('purchase_lines').select('purchase_id,raw_vendor_product_name,vendor_sku,product_url,quantity,unit_price,line_subtotal,item_id').in('purchase_id', ids) : Promise.resolve({ data: [], error: null }),
        ids.length ? supabase.from('purchase_attachments').select('purchase_id,file_name,attachment_type').in('purchase_id', ids) : Promise.resolve({ data: [], error: null }),
        supabase.from('payment_methods').select('id,label,notes'),
        supabase.from('purchase_categories').select('id,name'),
        supabase.from('utility_locations').select('id,name,region,city,address'),
        supabase.from('items').select('id,name,description'),
      ])

      if (!active) return
      const relatedDataError = linesResult.error || attachmentsResult.error
      if (relatedDataError) {
        setLoadError(relatedDataError.message)
        setRows([])
        setLoading(false)
        return
      }

      const namesByPurchase = new Map<string, string[]>()
      const searchByPurchase = new Map<string, string[]>()
      const itemNamesById = new Map((itemsResult.data ?? []).map(item => [item.id, [item.name, item.description].filter(Boolean).join(' ')]))
      for (const line of linesResult.data ?? []) {
        const name = line.raw_vendor_product_name?.trim()
        if (name) {
          const names = namesByPurchase.get(line.purchase_id) ?? []
          names.push(name)
          namesByPurchase.set(line.purchase_id, names)
        }
        const values = searchByPurchase.get(line.purchase_id) ?? []
        for (const value of [line.raw_vendor_product_name, line.vendor_sku, line.product_url, line.quantity, line.unit_price, line.line_subtotal, line.item_id, line.item_id ? itemNamesById.get(line.item_id) : null]) addSearchValue(values, value)
        searchByPurchase.set(line.purchase_id, values)
      }

      const attachmentsByPurchase = new Map<string, string[]>()
      for (const file of attachmentsResult.data ?? []) {
        const values = attachmentsByPurchase.get(file.purchase_id) ?? []
        addSearchValue(values, file.file_name)
        addSearchValue(values, file.attachment_type)
        attachmentsByPurchase.set(file.purchase_id, values)
      }
      const labelsById = new Map<string, string>()
      for (const method of methodsResult.data ?? []) labelsById.set(method.id, [method.label, method.notes].filter(Boolean).join(' '))
      for (const category of categoriesResult.data ?? []) labelsById.set(category.id, category.name || '')
      for (const location of locationsResult.data ?? []) labelsById.set(location.id, [location.name, location.region, location.city, location.address].filter(Boolean).join(' '))

      setRows(purchaseRows.map(row => {
        const values: string[] = []
        for (const value of [row.id, row.purchase_number, row.title, row.notes, row.company_id, row.vendor_name, row.order_date, row.expected_delivery_date, row.order_number, row.created_at, row.created_by_email, row.card_last4_snapshot, row.total, row.currency, row.purchase_request_id, row.shipping_location_text, row.description, row.subtotal, row.tax, row.shipping, row.status, row.category_id, row.location_id, row.payment_method_id]) addSearchValue(values, value)
        for (const id of [row.category_id, row.location_id, row.payment_method_id]) if (id) addSearchValue(values, labelsById.get(id))
        values.push(...(searchByPurchase.get(row.id) ?? []), ...(attachmentsByPurchase.get(row.id) ?? []))
        return { ...row, item_names: namesByPurchase.get(row.id) ?? [], search_text: values.join(' ').toLocaleLowerCase() }
      }) as PurchaseRow[])
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [])

  const visibleRows = useMemo(() => {
    const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
    const filtered = rows.filter(row => (companyFilter === 'all' || row.company_id === companyFilter) && terms.every(term => row.search_text.includes(term)))

    return filtered.sort((a, b) => {
      if (sort === 'item-asc') {
        const itemCompare = (a.title || a.item_names[0] || '').localeCompare(b.title || b.item_names[0] || '', undefined, { sensitivity: 'base' })
        return itemCompare || b.created_at.localeCompare(a.created_at)
      }
      if (sort === 'created-desc') return b.created_at.localeCompare(a.created_at)
      if (sort === 'created-asc') return a.created_at.localeCompare(b.created_at)
      const purchaseDateCompare = (a.order_date ?? '').localeCompare(b.order_date ?? '')
      if (sort === 'order-desc') return purchaseDateCompare ? -purchaseDateCompare : b.created_at.localeCompare(a.created_at)
      return purchaseDateCompare || b.created_at.localeCompare(a.created_at)
    })
  }, [companyFilter, rows, search, sort])

  return <div className="space-y-3">
    <div className="flex gap-2 border-b border-line-soft" role="tablist" aria-label="Filter purchases by company">
      {([['all', 'All'], ['afs', 'AFS'], ['tnt', 'TNT'], ['zfs', 'ZFS']] as Array<[CompanyFilter, string]>).map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={companyFilter === value} onClick={() => setCompanyFilter(value)} className={`rounded-t-lg border-b-2 px-4 py-2 text-sm font-semibold ${companyFilter === value ? 'border-ink text-ink' : 'border-transparent text-ink-muted hover:text-ink'}`}>{label}</button>)}
    </div>
    <div className="flex flex-col gap-3 rounded-xl border border-line-soft bg-white p-4 sm:flex-row">
      <label className="min-w-0 flex-1">
        <span className="sr-only">Search purchases</span>
        <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search purchases, items, prices, requester..." className="w-full rounded-lg border border-line px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ink/20" />
      </label>
      <label className="flex items-center gap-2 text-sm text-ink-muted">
        <span className="shrink-0">Sort by</span>
        <select value={sort} onChange={event => setSort(event.target.value as SortKey)} className="rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ink/20">
          {SORT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
    </div>

    {loadError ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">Could not load purchases: {loadError}</p>
      : loading ? <p className="rounded-xl border border-line-soft bg-white p-6 text-sm text-ink-faint">Loading purchases...</p>
        : !rows.length ? <p className="rounded-xl border border-line-soft bg-white p-6 text-sm text-ink-faint">No recorded purchases yet.</p>
          : !visibleRows.length ? <p className="rounded-xl border border-line-soft bg-white p-6 text-sm text-ink-faint">No purchases match your current filters.</p>
            : <div className="overflow-x-auto rounded-xl border border-line-soft bg-white"><table className="w-full min-w-[1000px] table-fixed text-left text-sm">
              <colgroup><col className="w-[7%]" /><col className="w-[23%]" /><col className="w-[11%]" /><col className="w-[11%]" /><col className="w-[13%]" /><col className="w-[17%]" /><col className="w-[7%]" /><col className="w-[11%]" /></colgroup>
              <thead className="bg-pill/50 text-xs text-ink-muted"><tr>{['Company', 'Purchase item', 'Vendor', 'Order date', 'Expected delivery', 'Requester', 'Card last 4', 'Total'].map(label => <th key={label} className="px-2 py-3">{label}</th>)}</tr></thead>
              <tbody>{visibleRows.map(row => <tr key={row.id} title={row.notes || undefined} className="border-t border-line-soft">
                <td className="whitespace-nowrap px-2 py-3">{row.company_id.toUpperCase()}</td>
                <td className="px-2 py-3"><Link href={`/purchases/${row.id}`} title={row.notes || undefined} className="block truncate font-semibold text-ink hover:underline">{row.title || row.purchase_number}</Link>
                  {row.item_names.length > 0 && <div className="mt-1 truncate text-xs text-ink-muted" title={row.item_names.join(', ')}>{row.item_names.join(', ')}</div>}
                </td>
                <td className="break-words px-2 py-3">{row.vendor_name || '—'}</td>
                <td className="whitespace-nowrap px-2 py-3">{row.order_date || '—'}</td><td className="whitespace-nowrap px-2 py-3">{row.expected_delivery_date || '—'}</td>
                <td className="px-2 py-3"><span className="block truncate" title={row.created_by_email}>{row.created_by_email || '—'}</span></td><td className="whitespace-nowrap px-2 py-3">{row.card_last4_snapshot || '—'}</td>
                <td className="whitespace-nowrap px-2 py-3 tabular-nums">{row.total == null ? '—' : `${row.currency} ${Number(row.total).toFixed(2)}`}</td>
              </tr>)}</tbody>
            </table></div>}
  </div>
}
