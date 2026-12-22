export type ParsedPurchaseLine = {
  rawVendorProductName: string
  vendorSku?: string
  productUrl?: string
  quantity?: number
  unitPrice?: number
  lineTotal?: number
}

export type ParsedPurchaseSuggestion = {
  parserId: string | null
  companyId?: 'afs' | 'tnt' | 'zfs'
  vendorName?: string
  orderDate?: string
  expectedDeliveryDate?: string
  orderNumber?: string
  subtotal?: number
  tax?: number
  shipping?: number
  total?: number
  currency?: 'CAD' | 'USD'
  cardLast4?: string
  shippingLocationText?: string
  notes?: string
  lines: ParsedPurchaseLine[]
  warnings: string[]
}

export type PurchaseParseInput = {
  html?: string
  text?: string
  ocrText?: string
  referenceDate?: Date
}

export interface PurchaseParser {
  id: string
  canParse(input: PurchaseParseInput): boolean
  parse(input: PurchaseParseInput): ParsedPurchaseSuggestion
}
