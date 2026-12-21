export const WAREHOUSING_ROLE_OPTIONS = [
  { value: 'requester', label: 'Warehouse Manager' },
  { value: 'purchasing', label: 'Office' },
  { value: 'operations', label: 'Accounting Manager' },
  { value: 'bookkeeping', label: 'Bookkeeping' },
  { value: 'admin', label: 'Admin' },
] as const

export type WarehousingRole = typeof WAREHOUSING_ROLE_OPTIONS[number]['value']

export function isWarehousingRole(value: unknown): value is WarehousingRole {
  return WAREHOUSING_ROLE_OPTIONS.some(option => option.value === value)
}
