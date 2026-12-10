// Local grouped fiat (100.000,50) or ungrouped decimal (100000.50).
// Keep USDT decimals unambiguous: a single period always means decimal.
export function amount(raw: string, digits: number): string | null {
  let value = raw.trim()
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(value) &&
    (digits === 2 || value.includes(',') || value.split('.').length > 2)) {
    value = value.replace(/\./g, '')
  }
  value = value.replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  if (fraction.length > digits || whole.length > 20 - digits) return null
  return value
}
