const CACHE_TTL_MS = 6 * 60 * 60 * 1000
const cache = new Map()
// Concurrent lookups of the same song (a background warm-up and a game start) share one request.
const inflight = new Map()

// Only Apple-hosted HTTPS audio is ever forwarded to clients.
function isTrustedPreview(url) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && /(^|\.)(apple\.com|mzstatic\.com)$/.test(u.hostname)
  } catch {
    return false
  }
}

/** Looks up a 30s preview via the free iTunes Search API (no key). Results are cached. */
export async function resolvePreview(query) {
  const hit = cache.get(query)
  if (hit && hit.expires > Date.now()) return hit.url

  let pending = inflight.get(query)
  if (!pending) {
    pending = lookup(query).finally(() => inflight.delete(query))
    inflight.set(query, pending)
  }
  return pending
}

async function lookup(query) {
  const url = `https://itunes.apple.com/search?${new URLSearchParams({ term: query, entity: 'song', media: 'music', limit: '5' })}`
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`iTunes responded ${res.status}`)
  const data = await res.json()
  const previewUrl = data.results?.map((r) => r.previewUrl).find((p) => p && isTrustedPreview(p))
  if (!previewUrl) throw new Error('No preview found')

  cache.set(query, { url: previewUrl, expires: Date.now() + CACHE_TTL_MS })
  return previewUrl
}
