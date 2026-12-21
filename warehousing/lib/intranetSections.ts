export const INTRANET_SECTIONS = [
  { key: 'hr', label: 'AFS HR' },
  { key: 'utilities', label: 'AFS Utility' },
  { key: 'licenses', label: 'Licenses' },
  { key: 'assets', label: 'Assets' },
  { key: 'supplies', label: 'Supplies' },
  { key: 'admin', label: 'Administration' },
] as const

export const INTRANET_ORIGIN = 'https://hr.afstransco.com'

export function intranetLinks(sections: readonly string[] | null) {
  return INTRANET_SECTIONS.filter(({ key }) => sections === null || sections.includes(key))
}
