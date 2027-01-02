// Current institutional terms. Never infer a historical contract from this rate.
export const STANDARD_SEAT_PRICE = {
  amountPaise: 400_000,
  currency: 'INR',
  unit: 'student',
  period: 'semester',
} as const

export function formatSeatPrice(price: typeof STANDARD_SEAT_PRICE): string {
  const amount = new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: price.currency, minimumFractionDigits: 0,
  }).format(price.amountPaise / 100)
  return `${amount} per ${price.unit} per ${price.period}`
}
