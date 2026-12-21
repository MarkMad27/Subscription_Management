import type { Rates } from '../shared/types'

// Rounded, approximate values, used only until the first successful download.
const FALLBACK: Rates = {
  base: 'EUR', date: '', live: false,
  rates: {
    USD: 1.15, GBP: 0.87, CAD: 1.6, AUD: 1.75, NZD: 1.98, CHF: 0.94, JPY: 172, SEK: 11, NOK: 11.7, DKK: 7.46,
    PLN: 4.25, CZK: 24.4, INR: 101, SGD: 1.49, HKD: 8.95, ZAR: 20.3, BRL: 6.25, MXN: 21.4, TRY: 47,
  },
}

let current = FALLBACK

export const getRates = () => current

/** Daily reference rates published by central banks, through the free Frankfurter service. No user data is sent. */
export async function refreshRates() {
  try {
    const res = await fetch('https://api.frankfurter.dev/v1/latest?base=EUR', { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) throw new Error(`status ${res.status}`)
    const body = (await res.json()) as { date?: unknown; rates?: Record<string, unknown> }
    const rates = Object.fromEntries(Object.entries(body.rates ?? {}).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0))
    if (typeof body.date !== 'string' || !rates.USD) throw new Error('unexpected answer')
    current = { base: 'EUR', date: body.date, live: true, rates: { ...FALLBACK.rates, ...rates } }
  } catch (err) {
    console.warn('Could not refresh exchange rates, keeping the last ones:', (err as Error).message)
  }
}
