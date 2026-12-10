export const views = { admin: 'Admin', wm: 'W.M', bk: 'BK' } as const
export type View = keyof typeof views

const guide = { key: 'guide', title: 'How to use & updates' }
export const menu = {
  admin: [
    { key: 'overview', title: 'Overview' },
    { key: 'requests', title: 'Purchase requests' },
    { key: 'record', title: 'Record a purchase' },
    { key: 'history', title: 'Purchase history' },
    { key: 'access', title: 'Administration' },
    guide,
  ],
  wm: [
    { key: 'overview', title: 'My overview' },
    { key: 'new', title: 'New request' },
    { key: 'history', title: 'My purchase history' },
    guide,
  ],
  bk: [{ key: 'history', title: 'Purchase register' }, guide],
} as const

export function previewUrl(view: View, section?: string, direct = false) {
  const params = new URLSearchParams({ view })
  if (section) params.set('section', section)
  if (direct) params.set('source', 'direct')
  return `/workspace-preview?${params}`
}
