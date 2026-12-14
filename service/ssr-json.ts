import { cache } from 'react'

/** Share parsed public JSON only within the current React render. */
export const fetchSsrJson = cache(async <T>(url: string) => {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    cache: 'no-store',
    // Opt out of Next's fetch memoization, which tees the body and retains a second stream.
    signal: new AbortController().signal
  })
  if (!response.ok) {
    await response.body?.cancel()
    return { ok: false as const, status: response.status }
  }
  return { ok: true as const, data: (await response.json()) as T }
})
