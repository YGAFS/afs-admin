'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { useAuth } from '@/app/providers'
import { useSearchParams } from 'next/navigation'
import { sendGraphMail, sendPendingMailAfterRedirect } from '@/lib/graphMail'
import { isPdf, readPdfLocally } from '@/lib/localPdf'
import { goDaddyParser } from '@/lib/purchaseParsers/godaddy'
import { recognizeImageLocally } from '@/lib/localOcr'
import { cambridgeWaterEmailParser } from '@/lib/purchaseParsers/cambridgeWaterEmail'
import { parsePurchaseInput, type ParsedPurchaseSuggestion, type PurchaseParseInput } from '@/lib/purchaseCapture'
import { safeOrderStatusUrl, saveOrderStatusLink } from '@/lib/orderStatusUrl'
import type { Category, CompanyId, Location, PaymentMethod, PurchaseRequest } from '@/lib/types'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder'
)

function cardMatchesLocation(method: PaymentMethod, locationName: string) {
  const target = locationName.trim().toLocaleLowerCase()
  const facilityNames = (method.notes ?? '').split(/[,;\n]+/).map(name => name.trim().toLocaleLowerCase()).filter(Boolean)
  return facilityNames.includes(target) || `${method.notes ?? ''} ${method.label}`.toLocaleLowerCase().includes(target)
}

function cardForLocation(methods: PaymentMethod[], locationName: string, preferredCompany: CompanyId) {
  const matchingMethods = methods.filter(method => cardMatchesLocation(method, locationName))
  return matchingMethods.find(method => method.company_id === preferredCompany) ?? matchingMethods[0]
}

type Currency = 'CAD' | 'USD'
type Classification = 'unclassified' | 'existing' | 'new'
type AttachmentType = 'invoice' | 'receipt' | 'screenshot' | 'other'

type ItemOption = {
  id: string
  name: string
  image_url: string | null
}

type VendorRef = {
  id: string
  item_id: string
  vendor_key: string
  vendor_sku_key: string | null
  product_url: string | null
}

type LineDraft = {
  key: string
  rawVendorProductName: string
  vendorSku: string
  productUrl: string
  quantity: string
  unitPrice: string
  lineTotal: string
  classification: Classification
  itemId: string
  newItemName: string
  newItemImageUrl: string
}

type AttachmentDraft = {
  key: string
  file: File
  attachmentType: AttachmentType
}

const COMPANIES: Array<{ id: CompanyId; label: string }> = [
  { id: 'afs', label: 'AFS' },
  { id: 'tnt', label: 'TNT' },
  { id: 'zfs', label: 'ZFS' },
]

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024

function emptyLine(): LineDraft {
  return {
    key: crypto.randomUUID(),
    rawVendorProductName: '',
    vendorSku: '',
    productUrl: '',
    quantity: '1',
    unitPrice: '',
    lineTotal: '',
    classification: 'unclassified',
    itemId: '',
    newItemName: '',
    newItemImageUrl: '',
  }
}

function numberOrNull(value: string) {
  if (!value.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function vendorKey(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function skuKey(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, '')
}

function safeFileName(value: string) {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_') || 'attachment'
}

function htmlToText(html: string) {
  return new DOMParser().parseFromString(html, 'text/html').body.innerText
}

async function embeddedImageFiles(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const files: File[] = []
  for (const [index, image] of Array.from(doc.querySelectorAll<HTMLImageElement>('img[src]')).entries()) {
    const src = image.getAttribute('src') ?? ''
    if (!src.startsWith('data:image/')) continue
    try {
      const response = await fetch(src)
      const blob = await response.blob()
      if (blob.type.startsWith('image/')) files.push(new File([blob], `clipboard-image-${index + 1}.png`, { type: blob.type }))
    } catch {
      // Ignore inaccessible embedded images; the HTML/text parser remains available.
    }
  }
  return files
}

export default function NewPurchasePage() {
  const { user, role } = useAuth()
  const searchParams = useSearchParams()
  const requestId = searchParams.get('request')
  const fileInput = useRef<HTMLInputElement>(null)
  const ocrPages = useRef(new Map<File, string>())
  const ocrQueue = useRef(Promise.resolve())

  const [companyId, setCompanyId] = useState<CompanyId>('afs')
  const [vendorName, setVendorName] = useState('')
  const [orderDate, setOrderDate] = useState('')
  const [orderNumber, setOrderNumber] = useState('')
  const [orderStatusUrl, setOrderStatusUrl] = useState('')
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('')
  const [locationId, setLocationId] = useState('')
  const [shippingLocationText, setShippingLocationText] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [description, setDescription] = useState('Office Supplies')
  const [purchaseTitle, setPurchaseTitle] = useState('')
  const [purchaseNotes, setPurchaseNotes] = useState('')
  const [subtotal, setSubtotal] = useState('')
  const [tax, setTax] = useState('')
  const [shipping, setShipping] = useState('')
  const [total, setTotal] = useState('')
  const [currency, setCurrency] = useState<Currency>('CAD')
  const [paymentMethodId, setPaymentMethodId] = useState('')
  const [cardLinked, setCardLinked] = useState(true)
  const [cardLast4, setCardLast4] = useState('')
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()])
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([])

  const [locations, setLocations] = useState<Location[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([])
  const [items, setItems] = useState<ItemOption[]>([])
  const [vendorRefs, setVendorRefs] = useState<VendorRef[]>([])

  const [parseMessage, setParseMessage] = useState<string | null>(null)
  const [showMissingFields, setShowMissingFields] = useState(false)
  const [recognizedText, setRecognizedText] = useState('')
  const [ocrProgress, setOcrProgress] = useState<{ fileName: string; progress: number; status: string } | null>(null)
  const [clipboardBusy, setClipboardBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [sendingEmail, setSendingEmail] = useState(false)
  const [bookkeepingEmail, setBookkeepingEmail] = useState('')
  const [emailMessage, setEmailMessage] = useState<string | null>(null)
  const [error, setError] = useState<React.ReactNode>(null)
  const [saved, setSaved] = useState<{ id: string; purchaseNumber: string; warnings: string[] } | null>(null)

  useEffect(() => {
    if (!requestId) return
    supabase.from('purchase_requests').select('*').eq('id', requestId).maybeSingle().then(({ data }) => {
      if (!data) return
      const request = data as PurchaseRequest
      setCompanyId(request.company_id)
      setVendorName(request.vendor ?? request.preferred_vendor ?? '')
      setOrderDate(request.order_date ?? '')
      setOrderNumber(request.order_number ?? '')
      setExpectedDeliveryDate(request.expected_delivery_date ?? '')
      setDescription(request.item_name)
      setPurchaseTitle(request.item_name)
      setSubtotal(request.subtotal == null ? '' : String(request.subtotal))
      setTax(request.tax == null ? '' : String(request.tax))
      setShipping(request.shipping == null ? '' : String(request.shipping))
      setTotal(request.total == null ? '' : String(request.total))
      setCurrency(request.currency)
      setPaymentMethodId(request.payment_method_id ?? '')
      if (request.delivery_location_id) setTimeout(() => setLocationId(request.delivery_location_id!), 0)
      setLines([{ ...emptyLine(), rawVendorProductName: request.item_name, vendorSku: request.sku ?? '', productUrl: request.product_url ?? '', quantity: String(request.actual_quantity ?? request.quantity ?? 1) }])
    })
  }, [requestId])

  useEffect(() => {
    supabase.from('purchase_categories').select('*').eq('is_active', true).order('sort_order')
      .then(({ data }) => setCategories((data as Category[]) ?? []))
    supabase.from('items').select('id,name,image_url').order('name')
      .then(({ data }) => setItems((data as ItemOption[]) ?? []))
    supabase.from('item_vendor_refs').select('id,item_id,vendor_key,vendor_sku_key,product_url')
      .then(({ data }) => setVendorRefs((data as VendorRef[]) ?? []))
    supabase.from('warehousing_settings').select('value').eq('key', 'bookkeeping_email').maybeSingle()
      .then(({ data }) => setBookkeepingEmail(data?.value?.trim() ?? ''))
  }, [])

  useEffect(() => {
    void sendPendingMailAfterRedirect().then(result => {
      if (result.sent) setEmailMessage('Email sent to bookkeeping.')
      else if (result.error) setEmailMessage(`Email was not sent: ${result.error}`)
    })
  }, [])

  useEffect(() => {
    supabase.from('utility_locations').select('id,company_id,name,region,city,address').eq('company_id', companyId).order('sort_order')
      .then(({ data }) => setLocations((data as Location[]) ?? []))
    supabase.from('payment_methods').select('id,company_id,label,notes').order('company_id').order('label')
      .then(({ data }) => setPaymentMethods((data as PaymentMethod[]) ?? []))
  }, [companyId])

  const itemById = useMemo(() => Object.fromEntries(items.map(item => [item.id, item])), [items])
  const selectedLocation = locations.find(location => location.id === locationId)

  useEffect(() => {
    if (!cardLinked || !selectedLocation) return
    const matchedCard = cardForLocation(paymentMethods, selectedLocation.name, companyId)
    if (!matchedCard) return
    setPaymentMethodId(matchedCard.id)
    setCardLast4(matchedCard.label.match(/(\d{4})(?!.*\d)/)?.[1] ?? '')
  }, [cardLinked, selectedLocation, paymentMethods, companyId])

  useEffect(() => {
    if (!cardLinked || !/^\d{4}$/.test(cardLast4)) return
    const matchingMethods = paymentMethods.filter(method => method.label.match(/(\d{4})(?!.*\d)/)?.[1] === cardLast4)
    const facilityMatch = selectedLocation && cardForLocation(matchingMethods, selectedLocation.name, companyId)
    const matchedCard = facilityMatch ?? matchingMethods.find(method => method.company_id === companyId) ?? matchingMethods[0]
    if (matchedCard && paymentMethodId !== matchedCard.id) setPaymentMethodId(matchedCard.id)
  }, [cardLast4, cardLinked, paymentMethods, paymentMethodId, selectedLocation, companyId])
  const companyLabel = companyId.toUpperCase()
  const money = total ? `${currency === 'USD' ? 'US$' : '$'}${Number(total).toFixed(2)}` : '$0.00'
  const emailSubject = `${orderDate || 'YYYY-MM-DD'} / ${money} / card ${cardLast4 || '0000'} / ${companyLabel} ${purchaseTitle.trim() || description.trim() || 'Purchase'} (from ${vendorName.trim() || 'Vendor'}) / ${selectedLocation?.city || selectedLocation?.name || 'Location'} / ${companyLabel}/`
  const emailBody = `Hi Timothy,\n\nPlease find the invoice below.\n\nPurchase title: ${purchaseTitle.trim() || '-'}\nPurchase date: ${orderDate || '-'}\nVendor: ${vendorName || '-'}\nOrder number: ${orderNumber || '-'}\nTotal: ${money}\nCompany: ${companyLabel}\nLocation: ${selectedLocation?.name || '-'}${purchaseNotes.trim() ? `\n\nNotes: ${purchaseNotes.trim()}` : ''}\n\nThank you.`

  function patchLine(key: string, patch: Partial<LineDraft>) {
    setLines(current => current.map(line => line.key === key ? { ...line, ...patch } : line))
  }

  async function sendEmail() {
    setEmailMessage(null)
    if (!bookkeepingEmail) {
      setEmailMessage('Bookkeeping email is not configured. Set it on the Admin page.')
      return
    }
    setSendingEmail(true)
    try {
      await sendGraphMail({ to: bookkeepingEmail, subject: emailSubject, body: emailBody })
      setEmailMessage('Email sent to bookkeeping.')
    } catch (caught) {
      setEmailMessage(caught instanceof Error ? caught.message : 'Could not send the email.')
    } finally {
      setSendingEmail(false)
    }
  }

  function appendFiles(files: File[], attachmentType?: AttachmentType) {
    const accepted: AttachmentDraft[] = []
    const rejected: string[] = []
    for (const file of files) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        rejected.push(`${file.name}: maximum size is 25 MB`)
        continue
      }
      accepted.push({
        key: crypto.randomUUID(),
        file,
        attachmentType: attachmentType ?? (file.type.startsWith('image/') ? 'screenshot' : isPdf(file) ? 'invoice' : 'other'),
      })
    }
    setAttachments(current => [...current, ...accepted])
    if (rejected.length) setError(rejected.join('\n'))
    return accepted.map(value => value.file)
  }

  function applySuggestion(suggestion: ParsedPurchaseSuggestion, sourceText: string) {
    if (!requestId && suggestion.companyId && suggestion.companyId !== companyId) {
      setCompanyId(suggestion.companyId)
      setLocationId('')
      setPaymentMethodId('')
    }
    if (suggestion.parserId === 'godaddy' && !requestId) {
      const product = suggestion.lines[0]?.rawVendorProductName
      setPurchaseTitle(current => current || product || 'GoDaddy')
      setDescription(current => current === 'Office Supplies' ? product || 'GoDaddy' : current)
    }
    if (suggestion.notes) setPurchaseNotes(current => current || suggestion.notes || '')
    if (suggestion.vendorName) setVendorName(suggestion.vendorName)
    if (suggestion.orderDate) setOrderDate(suggestion.orderDate)
    if (suggestion.expectedDeliveryDate) setExpectedDeliveryDate(suggestion.expectedDeliveryDate)
    if (suggestion.orderNumber) setOrderNumber(suggestion.orderNumber)
    if (suggestion.subtotal !== undefined) setSubtotal(String(suggestion.subtotal))
    if (suggestion.tax !== undefined) setTax(String(suggestion.tax))
    if (suggestion.shipping !== undefined) setShipping(String(suggestion.shipping))
    if (suggestion.total !== undefined) setTotal(String(suggestion.total))
    if (suggestion.currency) setCurrency(suggestion.currency)
    if (suggestion.cardLast4) {
      setCardLast4(suggestion.cardLast4)
      setCardLinked(true)
    }
    if (suggestion.shippingLocationText) setShippingLocationText(suggestion.shippingLocationText)

    if (suggestion.lines.length) {
      setLines(suggestion.lines.map(line => ({
        ...emptyLine(),
        rawVendorProductName: line.rawVendorProductName,
        vendorSku: line.vendorSku ?? '',
        productUrl: line.productUrl ?? '',
        quantity: line.quantity == null ? '1' : String(line.quantity),
        unitPrice: line.unitPrice == null ? '' : String(line.unitPrice),
        lineTotal: line.lineTotal == null ? '' : String(line.lineTotal),
      })))
    }

    const locationSource = suggestion.parserId === 'uline' && suggestion.shippingLocationText
      ? suggestion.shippingLocationText : sourceText
    const possibleLocation = suggestion.parserId !== 'godaddy' && locations.find(location => {
      const haystack = locationSource.toLowerCase()
      return haystack.includes(location.name.toLowerCase()) || !!location.city && haystack.includes(location.city.toLowerCase())
    })
    if (possibleLocation) setLocationId(current => current || possibleLocation.id)

    const extracted = [suggestion.vendorName, suggestion.orderDate, suggestion.expectedDeliveryDate, suggestion.orderNumber, suggestion.total, suggestion.cardLast4, suggestion.shippingLocationText]
      .filter(value => value !== undefined).length
    const warning = suggestion.warnings.length ? ` ${suggestion.warnings.join(' ')}` : ''
    const parserLabel = suggestion.parserId === cambridgeWaterEmailParser.id
      ? 'Cambridge Water email receipt' : suggestion.parserId?.toUpperCase()
    setParseMessage(parserLabel
      ? `${parserLabel} parser suggested ${extracted} key fields locally.${warning}`
      : `No supported vendor parser matched. Manual entry remains available.${warning}`)
  }

  function parseInput(input: PurchaseParseInput) {
    const sourceText = input.text || input.ocrText || (input.html ? htmlToText(input.html) : '')
    if (!sourceText.trim() && !input.html?.trim()) return
    setShowMissingFields(true)
    applySuggestion(parsePurchaseInput(input), sourceText)
  }

  useEffect(() => {
    if (!shippingLocationText || locationId || !locations.length) return
    const normalized = shippingLocationText.toLowerCase()
    const match = locations.find(location => normalized.includes(location.name.toLowerCase()) || !!location.city && normalized.includes(location.city.toLowerCase()))
    if (match) setLocationId(match.id)
  }, [shippingLocationText, locations, locationId])

  async function readAttachments(files: File[]) {
    const documents = files.filter(file => file.type.startsWith('image/') || isPdf(file))
    if (!documents.length) return
    const referenceDate = new Date()
    for (const file of documents) ocrPages.current.set(file, '')

    const batch = ocrQueue.current.then(async () => {
      const parts: string[] = []
      for (const file of documents) {
        if (!ocrPages.current.has(file)) continue
        try {
          const report = (progress: number, status: string) => setOcrProgress({ fileName: file.name, progress, status })
          const text = isPdf(file) ? await readPdfLocally(file, report) : await recognizeImageLocally(file, report)
          if (text && ocrPages.current.has(file)) {
            ocrPages.current.set(file, text)
            parts.push(text)
            if (cambridgeWaterEmailParser.canParse({ ocrText: text }) || goDaddyParser.canParse({ text })) {
              setAttachments(current => current.map(attachment =>
                attachment.file === file && ['screenshot', 'invoice'].includes(attachment.attachmentType)
                  ? { ...attachment, attachmentType: 'receipt' }
                  : attachment))
            }
          }
        } catch (caught) {
          setError(caught instanceof Error
            ? `Local reading failed: ${caught.message}`
            : 'Local reading failed. Manual entry remains available.')
        }
      }
      setOcrProgress(null)
      if (!parts.length) {
        setParseMessage('No text could be extracted from the attachment. Manual entry remains available.')
        return
      }

      // Costco and Amazon orders can span several screenshots pasted in separate batches.
      const combinedText = [...ocrPages.current.values()].filter(Boolean).join('\n\f\n')
      const combined = parsePurchaseInput({ ocrText: combinedText, referenceDate })
      if (combined.parserId === 'costco' || combined.parserId === 'amazon') {
        setRecognizedText(combinedText)
        setShowMissingFields(true)
        applySuggestion(combined, combinedText)
      } else {
        const text = parts.join('\n\f\n')
        setRecognizedText(text)
        parseInput({ ocrText: text, referenceDate })
      }
    })
    ocrQueue.current = batch.catch(() => {})
    await batch
  }

  async function handlePaste(event: React.ClipboardEvent<HTMLDivElement>) {
    event.preventDefault()
    setError(null)
    const files = Array.from(event.clipboardData.items)
      .filter(item => item.kind === 'file')
      .map(item => item.getAsFile())
      .filter((file): file is File => !!file)
    const acceptedFiles = files.length ? appendFiles(files) : []

    const plain = event.clipboardData.getData('text/plain')
    const html = event.clipboardData.getData('text/html')
    if (acceptedFiles.length) await readAttachments(acceptedFiles)
    else if (html?.trim()) {
      const parsed = parsePurchaseInput({ html })
      if (parsed.parserId) parseInput({ html })
      else {
        const plainParsed = plain.trim() ? parsePurchaseInput({ text: plain }) : null
        if (plainParsed?.parserId) parseInput({ text: plain })
        else {
          const imageFiles = await embeddedImageFiles(html)
          const acceptedImages = imageFiles.length ? appendFiles(imageFiles, 'screenshot') : []
          if (acceptedImages.length) await readAttachments(acceptedImages)
          else parseInput({ html })
        }
      }
    }
    else if (plain.trim()) parseInput({ text: plain })
    if (!files.length && !plain && !html) setError('No supported image or text was found on the clipboard.')
  }

  async function readClipboard() {
    setClipboardBusy(true)
    setError(null)
    try {
      if (!navigator.clipboard?.read) throw new Error('Direct clipboard reading is not supported. Use Ctrl+V instead.')
      const clipboardItems = await navigator.clipboard.read()
      const files: File[] = []
      const htmlParts: string[] = []
      const textParts: string[] = []
      for (const clipboardItem of clipboardItems) {
        for (const type of clipboardItem.types) {
          const blob = await clipboardItem.getType(type)
          if (type.startsWith('image/') || type === 'application/pdf') {
            const extension = type.split('/')[1] || 'png'
            files.push(new File([blob], `clipboard-${Date.now()}.${extension}`, { type }))
          } else if (type === 'text/html') {
            htmlParts.push(await blob.text())
          } else if (type === 'text/plain') {
            textParts.push(await blob.text())
          }
        }
      }
      const acceptedFiles = files.length ? appendFiles(files) : []
      if (acceptedFiles.length) await readAttachments(acceptedFiles)
      else if (htmlParts.length) {
        const html = htmlParts.join('\n')
        const parsed = parsePurchaseInput({ html })
        if (parsed.parserId) parseInput({ html })
        else {
          const plain = textParts.join('\n')
          const plainParsed = plain.trim() ? parsePurchaseInput({ text: plain }) : null
          if (plainParsed?.parserId) parseInput({ text: plain })
          else {
            const imageFiles = await embeddedImageFiles(html)
            const acceptedImages = imageFiles.length ? appendFiles(imageFiles, 'screenshot') : []
            if (acceptedImages.length) await readAttachments(acceptedImages)
            else parseInput({ html })
          }
        }
      }
      else if (textParts.length) parseInput({ text: textParts.join('\n') })
      if (!acceptedFiles.length && !textParts.length && !htmlParts.length) throw new Error('No supported clipboard content was found.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not read the clipboard.')
    } finally {
      setClipboardBusy(false)
    }
  }

  function suggestedItem(line: LineDraft) {
    if (!vendorName.trim() || !line.vendorSku.trim()) return null
    const known = vendorRefs.find(ref => ref.vendor_key === vendorKey(vendorName) && ref.vendor_sku_key === skuKey(line.vendorSku))
    return known ? itemById[known.item_id] ?? null : null
  }

  async function addVendorRef(itemId: string, line: LineDraft) {
    if (!vendorName.trim() || (!line.vendorSku.trim() && !line.productUrl.trim())) return null
    const key = vendorKey(vendorName)
    const sku = line.vendorSku.trim() ? skuKey(line.vendorSku) : null
    const existing = vendorRefs.find(ref => ref.vendor_key === key && (
      sku ? ref.vendor_sku_key === sku : !!line.productUrl.trim() && ref.product_url === line.productUrl.trim()
    ))
    if (existing) return existing.item_id === itemId ? null : `Vendor reference for ${line.vendorSku || line.productUrl} already belongs to another Item.`

    const { error: refError } = await supabase.from('item_vendor_refs').insert({
      item_id: itemId,
      vendor_name: vendorName.trim(),
      vendor_key: key,
      vendor_sku: line.vendorSku.trim() || null,
      vendor_sku_key: sku,
      product_url: line.productUrl.trim() || null,
    })
    return refError?.message ?? null
  }

  async function saveDraft() {
    if (!user?.id || !user.email) return
    setSaving(true)
    setError(null)
    setSaved(null)

    const statusUrl = safeOrderStatusUrl(orderStatusUrl)
    if (orderStatusUrl.trim() && !statusUrl) {
      setError('Enter an order status URL starting with https:// or http://.')
      setSaving(false)
      return
    }
    const card = cardLast4.trim()
    if (card && !/^\d{4}$/.test(card)) {
      setError('Card last 4 must contain exactly four digits.')
      setSaving(false)
      return
    }

    for (const line of lines) {
      const suggestion = suggestedItem(line)
      if (suggestion && line.classification !== 'unclassified') {
        const selectedId = line.classification === 'existing' ? line.itemId : null
        if (!selectedId || selectedId !== suggestion.id) {
          setError(`${line.vendorSku} is already linked to “${suggestion.name}”. Use the suggested Item or leave the line unclassified.`)
          setSaving(false)
          return
        }
      }
      if (line.classification === 'existing' && !line.itemId) {
        setError('Choose an Item for every line marked “Link existing”.')
        setSaving(false)
        return
      }
      if (line.classification === 'new' && !line.newItemName.trim()) {
        setError('Enter a name for every new Item.')
        setSaving(false)
        return
      }
    }

    const { data: purchase, error: purchaseError } = await supabase.from('purchases').insert({
      // Avoid the database counter default: production has RLS enabled on
      // purchase_counters, so the authenticated user's insert is rejected.
      purchase_number: `PUR-${new Date().getFullYear()}-${crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`,
      title: purchaseTitle.trim() || null,
      notes: purchaseNotes.trim() || null,
      company_id: companyId,
      location_id: locationId || null,
      shipping_location_text: selectedLocation?.name ?? null,
      vendor_name: vendorName.trim() || null,
      order_date: orderDate || null,
      order_number: orderNumber.trim() || null,
      description: description.trim() || null,
      category_id: categoryId || null,
      subtotal: numberOrNull(subtotal),
      tax: numberOrNull(tax),
      shipping: numberOrNull(shipping),
      total: numberOrNull(total),
      currency,
      payment_method_id: paymentMethodId || null,
      card_last4_snapshot: card || null,
      expected_delivery_date: expectedDeliveryDate || null,
      status: 'draft',
      created_by_user_id: user.id,
      created_by_email: user.email,
    }).select('id,purchase_number').single()

    if (purchaseError || !purchase) {
      if (purchaseError?.code === '23505' && purchaseError.message.includes('purchases_vendor_order_uidx')) {
        // Match the unique index without treating vendor names as LIKE patterns.
        const { data: matches } = await supabase.from('purchases')
          .select('id,vendor_name,created_by_user_id')
          .eq('company_id', companyId).eq('order_number', orderNumber.trim())
        const existing = matches?.find(row => row.vendor_name?.toLowerCase() === vendorName.trim().toLowerCase())
        setError(<>
          {companyId.toUpperCase()} already has a purchase for {vendorName.trim()} order {orderNumber.trim()}. No changes were saved.{' '}
          {existing ? <>
            <a className="font-semibold underline" href={`/purchases/${existing.id}`} target="_blank" rel="noopener noreferrer">Open existing purchase</a>
            {existing.created_by_user_id === user.id
              ? ' and choose Edit Purchase to update items or add a missing item.'
              : ' and ask the creator to update the items.'}
          </> : 'Check the order number or ask an administrator to locate the purchase.'}
        </>)
      } else {
        setError(purchaseError?.message ?? 'Could not create the purchase draft.')
      }
      setSaving(false)
      return
    }

    const warnings: string[] = []
    if (statusUrl) {
      const { error: linkError } = await saveOrderStatusLink(supabase, purchase.id, user.id, statusUrl)
      if (linkError) warnings.push(`Order status link: ${linkError.message}`)
    }
    if (requestId) {
      const { error: requestError } = await supabase.from('purchase_requests').update({
        status: 'awaiting_bookkeeping',
        vendor: vendorName.trim() || null,
        actual_quantity: numberOrNull(lines[0]?.quantity ?? ''),
        order_date: orderDate || null,
        order_number: orderNumber.trim() || null,
        expected_delivery_date: expectedDeliveryDate || null,
        subtotal: numberOrNull(subtotal), tax: numberOrNull(tax), shipping: numberOrNull(shipping), total: numberOrNull(total),
        currency, payment_method_id: paymentMethodId || null, purchased_by: user.email,
      }).eq('id', requestId)
      if (requestError) warnings.push(`Request status: ${requestError.message}`)
      const { error: linkError } = await supabase.from('purchases').update({ purchase_request_id: requestId }).eq('id', purchase.id)
      if (linkError) warnings.push(`Request link: ${linkError.message}`)
    }

    const persistedLines = lines.filter(line => line.rawVendorProductName.trim())
    let insertedLineIds: string[] = []
    if (persistedLines.length) {
      const { data: inserted, error: lineError } = await supabase.from('purchase_lines').insert(persistedLines.map(line => ({
        purchase_id: purchase.id,
        item_id: line.classification === 'existing' ? line.itemId : null,
        raw_vendor_product_name: line.rawVendorProductName.trim(),
        vendor_sku: line.vendorSku.trim() || null,
        product_url: line.productUrl.trim() || null,
        quantity: numberOrNull(line.quantity),
        unit_price: numberOrNull(line.unitPrice),
        line_subtotal: numberOrNull(line.lineTotal) ?? (
          numberOrNull(line.quantity) != null && numberOrNull(line.unitPrice) != null
            ? Number((Number(numberOrNull(line.quantity)) * Number(numberOrNull(line.unitPrice))).toFixed(2))
            : null
        ),
      }))).select('id')
      if (lineError) warnings.push(`Line items: ${lineError.message}`)
      insertedLineIds = inserted?.map(row => row.id) ?? []
    }

    for (let index = 0; index < persistedLines.length; index += 1) {
      const line = persistedLines[index]
      const lineId = insertedLineIds[index]
      if (!lineId) continue

      if (line.classification === 'existing' && line.itemId) {
        const refWarning = await addVendorRef(line.itemId, line)
        if (refWarning) warnings.push(refWarning)
      }

      if (line.classification === 'new') {
        const { data: newItem, error: itemError } = await supabase.from('items').insert({
          name: line.newItemName.trim(),
          category_id: categoryId || null,
          image_url: line.newItemImageUrl.trim() || null,
          created_by: user.id,
        }).select('id').single()
        if (itemError || !newItem) {
          warnings.push(`Item “${line.newItemName}”: ${itemError?.message ?? 'not created'}`)
          continue
        }
        const { error: linkError } = await supabase.from('purchase_lines').update({ item_id: newItem.id }).eq('id', lineId)
        if (linkError) warnings.push(`Item link “${line.newItemName}”: ${linkError.message}`)
        const refWarning = await addVendorRef(newItem.id, line)
        if (refWarning) warnings.push(refWarning)
      }
    }

    for (const attachment of attachments) {
      const path = `purchases/${purchase.id}/${crypto.randomUUID()}-${safeFileName(attachment.file.name)}`
      const { error: uploadError } = await supabase.storage.from('purchase-attachments').upload(path, attachment.file, { contentType: attachment.file.type || undefined })
      if (uploadError) {
        warnings.push(`${attachment.file.name}: ${uploadError.message}`)
        continue
      }
      const { error: metadataError } = await supabase.from('purchase_attachments').insert({
        purchase_id: purchase.id,
        storage_path: path,
        file_name: attachment.file.name,
        mime_type: attachment.file.type || null,
        size_bytes: attachment.file.size,
        attachment_type: attachment.attachmentType,
        uploaded_by_user_id: user.id,
      })
      if (metadataError) warnings.push(`${attachment.file.name}: ${metadataError.message}`)
    }

    setSaved({ id: purchase.id, purchaseNumber: purchase.purchase_number, warnings })
    setSaving(false)
  }

  if (!role || role === 'none') return null
  if (role !== 'purchasing' && role !== 'admin') {
    return <div className="p-8 text-sm text-ink-muted">Purchasing access is required.</div>
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-bold text-ink">New Purchase</h1>
        <p className="text-sm text-ink-faint mt-1">
          Paste order information or a screenshot, review the suggestions, and save a draft.
        </p>
      </div>

      <section className="bg-white rounded-2xl border border-line-soft p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">1. Clipboard / Attachments</h2>
            <p className="text-xs text-ink-faint mt-1">Pasted HTML and text are parsed transiently and are not stored.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={readClipboard} disabled={clipboardBusy} className="px-3 py-1.5 text-xs text-white bg-ink rounded-lg hover:bg-ink/90 disabled:bg-ink-faint">
              {clipboardBusy ? 'Reading...' : 'Paste from Clipboard'}
            </button>
            <button type="button" onClick={() => fileInput.current?.click()} className="px-3 py-1.5 text-xs text-ink-muted border border-line rounded-lg hover:bg-pill">
              Choose Files
            </button>
            <input ref={fileInput} type="file" multiple accept="image/*,application/pdf" className="hidden" onChange={async event => {
              const accepted = appendFiles(Array.from(event.target.files ?? []))
              await readAttachments(accepted)
              event.target.value = ''
            }} />
          </div>
        </div>

        <div onPaste={handlePaste} tabIndex={0} className="min-h-32 border-2 border-dashed border-line rounded-xl flex flex-col items-center justify-center text-center p-6 outline-none focus:border-ink cursor-text">
          <div className="text-2xl mb-2">📋</div>
          <div className="text-sm font-medium text-ink">Click here and press Ctrl+V</div>
          <div className="text-xs text-ink-faint mt-1">Order text, HTML, PDF, image, or screenshot</div>
        </div>

        {parseMessage && <div className="text-xs text-signal-pos bg-blue-50 border border-blue-100 rounded-lg px-3 py-2">{parseMessage}</div>}

        {ocrProgress && (
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-ink-muted">
              <span>Reading locally · {ocrProgress.fileName} · {ocrProgress.status}</span>
              <span>{Math.round(ocrProgress.progress * 100)}%</span>
            </div>
            <div className="h-2 bg-pill rounded-full overflow-hidden"><div className="h-full bg-signal-pos transition-all" style={{ width: `${Math.max(2, ocrProgress.progress * 100)}%` }} /></div>
          </div>
        )}

        {recognizedText && (
          <details className="border border-line-soft rounded-lg px-3 py-2">
            <summary className="text-xs font-semibold text-ink-muted cursor-pointer">Review extracted text</summary>
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-xs text-ink-muted">{recognizedText}</pre>
          </details>
        )}

        {attachments.length > 0 && (
          <div className="space-y-2">
            {attachments.map(attachment => (
              <div key={attachment.key} className="flex items-center gap-3 border border-line-soft rounded-lg px-3 py-2">
                <span className="text-sm">📎</span>
                <span className="text-sm text-ink flex-1 truncate">{attachment.file.name}</span>
                <span className="text-xs text-ink-faint">{(attachment.file.size / 1024 / 1024).toFixed(2)} MB</span>
                <select value={attachment.attachmentType} onChange={event => setAttachments(current => current.map(value => value.key === attachment.key ? { ...value, attachmentType: event.target.value as AttachmentType } : value))} className="border border-line rounded-lg px-2 py-1 text-xs">
                  <option value="invoice">Invoice</option>
                  <option value="receipt">Receipt</option>
                  <option value="screenshot">Screenshot</option>
                  <option value="other">Other</option>
                </select>
                <button type="button" onClick={() => {
                  ocrPages.current.delete(attachment.file)
                  setAttachments(current => current.filter(value => value.key !== attachment.key))
                }} className="text-xs text-ink-faint hover:text-signal-neg">Remove</button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="bg-white rounded-2xl border border-line-soft p-6 space-y-5">
        <h2 className="text-sm font-semibold text-ink">2. Review Purchase Details</h2>
        <div className="grid md:grid-cols-3 gap-4">
          <Field label="Company">
            <select value={companyId} onChange={event => { setCompanyId(event.target.value as CompanyId); setLocationId(''); setPaymentMethodId(''); setCardLast4('') }} className={inputClass}>{COMPANIES.map(company => <option key={company.id} value={company.id}>{company.label}</option>)}</select>
          </Field>
          <Field label="Vendor">
            <input value={vendorName} onChange={event => setVendorName(event.target.value)} className={fieldClass(showMissingFields && !vendorName.trim())} placeholder="Amazon" />
          </Field>
          <Field label="Order Date">
            <input type="date" value={orderDate} onChange={event => setOrderDate(event.target.value)} className={fieldClass(showMissingFields && !orderDate)} />
          </Field>
          <Field label="Expected Delivery"><input type="date" value={expectedDeliveryDate} onChange={event => setExpectedDeliveryDate(event.target.value)} className={inputClass} /></Field>
          <Field label="Order Number">
            <input value={orderNumber} onChange={event => setOrderNumber(event.target.value)} className={fieldClass(showMissingFields && !orderNumber.trim())} />
          </Field>
          <Field label="Location">
            <select value={locationId} onChange={event => setLocationId(event.target.value)} className={fieldClass(showMissingFields && !locationId)}><option value="">Select</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}</select>
          </Field>
          <Field label="Category">
            <select value={categoryId} onChange={event => {
              const nextCategoryId = event.target.value
              setCategoryId(nextCategoryId)
              const nextCategory = categories.find(category => category.id === nextCategoryId)
              if (nextCategory) setDescription(nextCategory.name)
            }} className={inputClass}><option value="">Select</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
          </Field>
          <Field label="Email Description" className="md:col-span-2">
            <input value={description} onChange={event => setDescription(event.target.value)} className={inputClass} placeholder="Office Supplies" />
          </Field>
          <Field label="Order status URL">
            <input type="url" value={orderStatusUrl} onChange={event => setOrderStatusUrl(event.target.value)} placeholder="https://" className={inputClass} />
          </Field>
          <Field label="Purchase Title" className="md:col-span-2">
            <input value={purchaseTitle} onChange={event => setPurchaseTitle(event.target.value)} className={inputClass} placeholder="What should this purchase be called?" />
          </Field>
          <Field label="Notes" className="md:col-span-2">
            <textarea value={purchaseNotes} onChange={event => setPurchaseNotes(event.target.value)} className={`${inputClass} min-h-20 resize-y`} placeholder="Optional notes for this purchase" />
          </Field>
          <Field label="Payment Method">
            <select value={paymentMethodId} disabled={cardLinked} onChange={event => {
              const nextId = event.target.value
              setPaymentMethodId(nextId)
              const method = paymentMethods.find(value => value.id === nextId)
              const last4 = method?.label.match(/(\d{4})(?!.*\d)/)?.[1]
              if (last4) setCardLast4(last4)
            }} className={`${inputClass} disabled:cursor-not-allowed disabled:bg-pill disabled:text-ink-muted`}><option value="">Select</option>{paymentMethods.map(method => <option key={method.id} value={method.id}>{method.company_id.toUpperCase()} · {method.label}</option>)}</select>
            <button type="button" className="mt-1 text-xs text-signal-pos underline" onClick={() => {
              const next = !cardLinked
              setCardLinked(next)
              const location = locations.find(value => value.id === locationId)
              const matchedCard = location && cardForLocation(paymentMethods, location.name, companyId)
              if (next) {
                setPaymentMethodId(matchedCard?.id ?? '')
                setCardLast4(matchedCard?.label.match(/(\d{4})(?!.*\d)/)?.[1] ?? '')
              }
            }}>{cardLinked ? (paymentMethodId ? 'Unlink facility card' : 'Choose a card manually') : 'Link facility card'}</button>
            {cardLinked && !paymentMethodId && selectedLocation && <span className="mt-1 block text-xs text-ink-faint">No card is linked to {selectedLocation.name}. Choose a card manually to continue.</span>}
          </Field>
          <Field label="Subtotal"><MoneyInput value={subtotal} onChange={setSubtotal} /></Field>
          <Field label="Tax"><MoneyInput value={tax} onChange={setTax} /></Field>
          <Field label="Shipping"><MoneyInput value={shipping} onChange={setShipping} /></Field>
          <Field label="Total"><MoneyInput value={total} onChange={setTotal} className={fieldClass(showMissingFields && !total.trim())} /></Field>
          <Field label="Currency">
            <select value={currency} onChange={event => setCurrency(event.target.value as Currency)} className={inputClass}><option value="CAD">CAD</option><option value="USD">USD</option></select>
          </Field>
          <Field label="Card Last 4">
            <input inputMode="numeric" maxLength={4} value={cardLast4} onChange={event => setCardLast4(event.target.value.replace(/\D/g, '').slice(0, 4))} className={inputClass} placeholder="9862" />
          </Field>
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-line-soft p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-ink">3. Purchase Lines</h2>
            <p className="text-xs text-ink-faint mt-1">Item classification is optional and never merged automatically.</p>
          </div>
          <button type="button" onClick={() => setLines(current => [...current, emptyLine()])} className="px-3 py-1.5 text-xs text-ink-muted border border-line rounded-lg hover:bg-pill">+ Add Line</button>
        </div>

        <div className="space-y-4">
          {lines.map((line, index) => {
            const suggestion = suggestedItem(line)
            return (
              <div key={line.key} className="border border-line-soft rounded-xl p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-muted">Line {index + 1}</span>
                  {lines.length > 1 && <button type="button" onClick={() => setLines(current => current.filter(value => value.key !== line.key))} className="text-xs text-ink-faint hover:text-signal-neg">Remove</button>}
                </div>
                <div className="grid md:grid-cols-4 gap-3">
                  <Field label="Raw Vendor Product Name" className="md:col-span-2"><input value={line.rawVendorProductName} onChange={event => patchLine(line.key, { rawVendorProductName: event.target.value })} className={fieldClass(showMissingFields && !line.rawVendorProductName.trim())} /></Field>
                  <Field label="SKU / ASIN"><input value={line.vendorSku} onChange={event => patchLine(line.key, { vendorSku: event.target.value })} className={inputClass} /></Field>
                  <Field label="Product URL"><input type="url" value={line.productUrl} onChange={event => patchLine(line.key, { productUrl: event.target.value })} className={inputClass} /></Field>
                  <Field label="Quantity"><input type="number" min="0" step="0.001" value={line.quantity} onChange={event => patchLine(line.key, { quantity: event.target.value })} className={fieldClass(showMissingFields && !line.quantity.trim())} /></Field>
                  <Field label="Historical Unit Price"><input type="number" min="0" step="0.01" value={line.unitPrice} onChange={event => patchLine(line.key, { unitPrice: event.target.value })} className={inputClass} /></Field>
                  <Field label="Line Total"><input type="number" min="0" step="0.01" value={line.lineTotal} onChange={event => patchLine(line.key, { lineTotal: event.target.value })} className={fieldClass(showMissingFields && !line.lineTotal.trim())} /></Field>
                </div>

                {suggestion && (
                  <div className="flex items-center justify-between bg-blue-50 border border-blue-100 rounded-lg px-3 py-2">
                    <span className="text-xs text-ink">Exact vendor SKU match: <strong>{suggestion.name}</strong></span>
                    <button type="button" onClick={() => patchLine(line.key, { classification: 'existing', itemId: suggestion.id })} className="text-xs font-semibold text-signal-pos hover:underline">Link this Item</button>
                  </div>
                )}

                <div className="grid md:grid-cols-3 gap-3">
                  <Field label="Catalog Classification">
                    <select value={line.classification} onChange={event => patchLine(line.key, { classification: event.target.value as Classification, itemId: '', newItemName: '' })} className={inputClass}>
                      <option value="unclassified">Leave unclassified</option>
                      <option value="existing">Link existing Item</option>
                      <option value="new">Create new Item</option>
                    </select>
                  </Field>
                  {line.classification === 'existing' && (
                    <Field label="Existing Item" className="md:col-span-2">
                      <select value={line.itemId} onChange={event => patchLine(line.key, { itemId: event.target.value })} className={inputClass}><option value="">Select</option>{items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
                    </Field>
                  )}
                  {line.classification === 'new' && (
                    <>
                      <Field label="New Item Name"><input value={line.newItemName} onChange={event => patchLine(line.key, { newItemName: event.target.value })} className={inputClass} /></Field>
                      <Field label="Image URL (optional)"><input type="url" value={line.newItemImageUrl} onChange={event => patchLine(line.key, { newItemImageUrl: event.target.value })} className={inputClass} /></Field>
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-line-soft p-6 space-y-3">
        <h2 className="text-sm font-semibold text-ink">4. Email Preview</h2>
        <div className="border border-line-soft rounded-xl overflow-hidden">
          <div className="bg-pill px-4 py-2 text-xs text-ink-muted">To: {bookkeepingEmail || 'Bookkeeping email not configured'}</div>
          <div className="bg-pill px-4 py-3 text-sm font-semibold text-ink break-words">{emailSubject}</div>
          <pre className="p-4 text-sm text-ink whitespace-pre-wrap font-sans">{emailBody}</pre>
          {attachments.length > 0 && <div className="px-4 py-3 border-t border-line-soft text-xs text-ink-muted">{attachments.length} attachment(s) ready</div>}
        </div>
      </section>

      {error && <div className="bg-red-50 border border-red-200 text-signal-neg text-sm rounded-lg px-4 py-3 whitespace-pre-wrap">{error}</div>}
      {saved && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-3 text-sm text-ink">
          <div className="font-semibold">Draft saved: <a className="underline" href={`/purchases/${saved.id}`} target="_blank" rel="noopener noreferrer">{saved.purchaseNumber}</a></div>
          <p className="text-sm">Open the saved draft and choose Edit Purchase to make changes.</p>
          <div className="text-xs text-ink-muted mt-1">ID: {saved.id}</div>
          {saved.warnings.length > 0 && <ul className="list-disc ml-5 mt-2 text-xs text-amber-700">{saved.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
        </div>
      )}

      {requestId && <p className="text-sm text-ink-muted">This purchase will be linked to request {requestId} and update its delivery details.</p>}
      <div className="flex flex-col items-end gap-2">
        {emailMessage && <p role="status" className="text-sm text-ink-muted">{emailMessage}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={sendEmail} disabled={sendingEmail || !bookkeepingEmail} className="px-5 py-2.5 text-sm text-ink border border-line rounded-lg hover:bg-pill disabled:opacity-50">
            {sendingEmail ? 'Sending Email...' : 'Send Email'}
          </button>
          <button type="button" onClick={saveDraft} disabled={saving} className="px-5 py-2.5 text-sm text-white bg-ink rounded-lg hover:bg-ink/90 disabled:bg-ink-faint">
          {saving ? 'Saving Draft...' : 'Save Purchase Draft'}
          </button>
        </div>
      </div>
    </div>
  )
}

const inputClass = 'w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ink/20'
const fieldClass = (missing: boolean) => `${inputClass}${missing ? ' border-red-500 ring-1 ring-red-500' : ''}`

function Field({ label, className = '', children }: { label: string; className?: string; children: React.ReactNode }) {
  return <label className={className}><span className="block text-xs font-semibold text-ink-muted mb-1">{label}</span>{children}</label>
}

function MoneyInput({ value, onChange, className = inputClass }: { value: string; onChange: (value: string) => void; className?: string }) {
  return <input type="number" min="0" step="0.01" value={value} onChange={event => onChange(event.target.value)} className={className} />
}
