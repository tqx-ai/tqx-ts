export const numeric = (value: number, digits = 2) =>
  new Intl.NumberFormat('en-US', {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value)

export function formatReturnValue(value: number | null, digits: 2 | 4 = 2): string {
  if (value === null) return '\u2014'
  if (digits === 2 && Math.abs(value) >= 100) return value.toFixed(0)
  const formatted = value.toFixed(digits)
  return /^-0\.0+$/.test(formatted) ? formatted.slice(1) : formatted
}

export const identityKey = (id: { type: string; analysisId: string }) =>
  `${id.type}:${id.analysisId}`
