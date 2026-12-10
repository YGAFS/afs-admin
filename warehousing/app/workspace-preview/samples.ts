import type { OrderRow, RequestRow } from '@/components/workspaces/PurchaseViews'

// Fixed design examples as of Dec 10, 2026. These labels are not database IDs or access grants.
export const facilities = {
  AFS: ['Surrey'],
  TNT: ['Biscayne', 'Pickering', 'Cambridge'],
  ZFS: ['Fontana'],
}

export const exampleManager = { id: 'sample-surrey-wm', name: 'Morgan Lee', facilities: ['AFS · Surrey'] }

export const requests: RequestRow[] = [
  { id: 'REQ-108', item: 'Stretch film', quantity: '8 rolls', facility: 'AFS · Surrey', requesterId: 'sample-surrey-wm', requestedBy: 'Morgan Lee', neededBy: 'Dec 15', status: 'Submitted' },
  { id: 'REQ-107', item: 'Carton sealing tape', quantity: '2 cases', facility: 'AFS · Surrey', requesterId: 'sample-surrey-wm', requestedBy: 'Morgan Lee', neededBy: 'Dec 15', status: 'Under review' },
  { id: 'REQ-106', item: 'Receiving labels', quantity: '4 cases', facility: 'TNT · Pickering', requesterId: 'sample-pickering-wm', requestedBy: 'Taylor Reed', neededBy: 'Dec 14', status: 'Submitted' },
  { id: 'REQ-105', item: 'Pallet corner boards', quantity: '3 packs', facility: 'TNT · Cambridge', requesterId: 'sample-cambridge-wm', requestedBy: 'Avery Kim', neededBy: 'Dec 9', status: 'Purchased' },
  { id: 'REQ-104', item: 'Thermal label rolls', quantity: '6 rolls', facility: 'AFS · Surrey', requesterId: 'sample-surrey-wm', requestedBy: 'Morgan Lee', neededBy: 'Dec 12', status: 'Purchased' },
  { id: 'REQ-103', item: 'Packing sleeves', quantity: '1 case', facility: 'AFS · Surrey', requesterId: 'sample-surrey-wm', requestedBy: 'Morgan Lee', neededBy: 'Dec 8', status: 'Purchased' },
]

export const orders: OrderRow[] = [
  { id: 'PUR-042', item: 'Safety vests', vendor: 'Fastenal', facility: 'ZFS · Fontana', requestIds: [], orderedOn: 'Dec 9', total: 'USD 144.00', delivery: 'In transit', deliveryDate: 'Dec 14', handoff: 'Awaiting email' },
  { id: 'PUR-041', item: 'Thermal label rolls', vendor: 'ULINE', facility: 'AFS · Surrey', requestIds: ['REQ-104'], orderedOn: 'Dec 8', total: 'CAD 126.00', delivery: 'In transit', deliveryDate: 'Dec 12', handoff: 'Sent' },
  { id: 'PUR-040', item: 'Pallet corner boards', vendor: 'ULINE', facility: 'TNT · Cambridge', requestIds: ['REQ-105'], orderedOn: 'Dec 4', total: 'CAD 92.40', delivery: 'Overdue', deliveryDate: 'Dec 9', handoff: 'Sent' },
  { id: 'PUR-039', item: 'Packing sleeves', vendor: 'Staples', facility: 'AFS · Surrey', requestIds: ['REQ-103'], orderedOn: 'Dec 3', total: 'CAD 68.00', delivery: 'Received', deliveryDate: 'Dec 7', handoff: 'Sent' },
]
