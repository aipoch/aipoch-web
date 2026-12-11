import 'server-only'
import { after } from 'next/server'
import { cache } from 'react'
import { API_URL, STATIC_ASSETS_ORIGIN } from '@/lib/config'
import { guidedLabRevision } from '@/lib/use-case-lab-url'
import {
  createUseCaseManifestCache,
  guidedLabEntryUrl,
  parseGuidedLab
} from '@/lib/use-case-manifest'
import type { GuidedLab, UseCaseDetail, UseCaseIndexEntry } from '@/lib/use-case-types'

// Manifest-relative resources share the configured public static asset origin.
const USE_CASE_MANIFEST_URL = `${STATIC_ASSETS_ORIGIN.replace(/\/+$/, '')}/open-science/usecases/manifest.json`
const LAB_PROBE_LIMIT = 128
const LAB_PROBE_TTL_MS = 60_000
const LAB_PROBE_RETRY_MS = 5_000

type LabProbeCache = {
  pending: Map<string, Promise<boolean>>
  completed: Map<string, { standalone: boolean; expiresAt: number }>
}
type LabPublication =
  | { status: 200; descriptorUrl: string; revision: string }
  | { status: 400 | 404 | 409 | 503 }

const manifestSource = (): string => {
  if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_API_MOCKING === 'enabled') {
    return `${new URL(API_URL).origin}/use-case-manifest/manifest.json`
  }
  return USE_CASE_MANIFEST_URL
}

// Next can load this module in separate route bundles within the same runtime.
const runtime = globalThis as typeof globalThis & {
  __aipochUseCaseManifest?: {
    url: string
    reader: ReturnType<typeof createUseCaseManifestCache>
  }
  __aipochGuidedLabProbes?: LabProbeCache
}

// React cache pins a single snapshot across metadata, details, and related cards
// within one render. The underlying manifest cache survives subsequent requests.
const readManifest = cache(async () => {
  const source = manifestSource()
  if (runtime.__aipochUseCaseManifest?.url !== source) {
    runtime.__aipochUseCaseManifest = {
      url: source,
      reader: createUseCaseManifestCache(source)
    }
  }
  return runtime.__aipochUseCaseManifest.reader.read((task) => after(task))
})

export const fetchUseCaseList = async (): Promise<UseCaseIndexEntry[] | null> => {
  try {
    return await readManifest()
  } catch {
    // A configured source failure is not an empty catalog or a live API fallback.
    return null
  }
}

export const fetchUseCaseLabPublication = async (
  slug: string,
  searchParams: URLSearchParams
): Promise<LabPublication> => {
  const [requestedRevision, duplicate] = searchParams.getAll('revision')
  if (
    duplicate !== undefined ||
    (requestedRevision !== undefined && !/^[0-9a-f]{40}$/.test(requestedRevision))
  ) {
    return { status: 400 }
  }

  const entries = await fetchUseCaseList()
  if (!entries) return { status: 503 }
  const descriptorUrl = entries.find((entry) => entry.slug === slug)?.labManifestUrl
  if (!descriptorUrl) return { status: 404 }
  const revision = guidedLabRevision(descriptorUrl)
  if (requestedRevision !== undefined && requestedRevision !== revision) return { status: 409 }
  return { status: 200, descriptorUrl, revision }
}

const labRequestOptions = (signal?: AbortSignal): RequestInit => {
  const timeout = AbortSignal.timeout(15000)
  return { cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout }
}

export const fetchGuidedLabDescriptor = async (descriptorUrl: string, signal?: AbortSignal) => {
  const response = await fetch(descriptorUrl, labRequestOptions(signal))
  return response.ok ? parseGuidedLab(await response.json(), descriptorUrl) : undefined
}

const probeLabEntry = async (entryUrl: string) => {
  const response = await fetch(entryUrl, { ...labRequestOptions(), method: 'HEAD' })
  if (!response.ok) return undefined
  const { headers } = response
  // Lab HTML is hosted on a separate origin. An explicit CSP frame-ancestors overrides XFO.
  return (
    !/(?:^|;)\s*frame-ancestors\s/i.test(headers.get('content-security-policy') ?? '') &&
    /^(?:SAMEORIGIN|DENY)$/i.test(headers.get('x-frame-options')?.trim() ?? '')
  )
}

export const fetchGuidedLabStandalone = (entryUrl: string): Promise<boolean> => {
  runtime.__aipochGuidedLabProbes ??= { pending: new Map(), completed: new Map() }
  const { pending, completed } = runtime.__aipochGuidedLabProbes
  const probing = pending.get(entryUrl)
  if (probing) return probing
  const previous = completed.get(entryUrl)
  if (previous && previous.expiresAt > Date.now()) return Promise.resolve(previous.standalone)

  // Launch and detail requests share this timeout-bound probe even if one caller disconnects.
  // Only settled results participate in eviction, so a full cache cannot duplicate an active HEAD.
  const result = probeLabEntry(entryUrl)
    .catch(() => undefined)
    .then((standalone) => {
      const ttl = standalone === undefined ? LAB_PROBE_RETRY_MS : LAB_PROBE_TTL_MS
      completed.delete(entryUrl)
      if (completed.size >= LAB_PROBE_LIMIT) {
        const oldest = completed.keys().next()
        if (!oldest.done) completed.delete(oldest.value)
      }
      completed.set(entryUrl, { standalone: standalone ?? false, expiresAt: Date.now() + ttl })
      return standalone ?? false
    })
    .finally(() => pending.delete(entryUrl))
  pending.set(entryUrl, result)
  return result
}

export const fetchGuidedLab = cache(async (descriptorUrl: string): Promise<GuidedLab> => {
  // The publisher always serves index.html. The descriptor adds an optional opening screenshot.
  const entryUrl = guidedLabEntryUrl(descriptorUrl)
  const [descriptor, standalone] = await Promise.all([
    fetchGuidedLabDescriptor(descriptorUrl).catch(() => undefined),
    fetchGuidedLabStandalone(entryUrl)
  ])
  return {
    entryUrl,
    previewUrl: descriptor?.previewUrl,
    screenshotUrl: descriptor?.screenshotUrl,
    standalone
  }
})

export const fetchUseCaseDetail = async (slug: string): Promise<UseCaseDetail | null> => {
  try {
    const entries = await readManifest()
    const entry = entries?.find((item) => item.slug === slug)
    if (!entry) return null
    return {
      slug: entry.slug,
      title: entry.title,
      coverImage: entry.preview?.image,
      video: entry.video,
      ...(entry.labManifestUrl && {
        labManifestUrl: entry.labManifestUrl,
        lab: await fetchGuidedLab(entry.labManifestUrl)
      }),
      package: entry.package,
      introductionUrl: entry.introductionUrl
    }
  } catch {
    // Same contract as fetchUseCaseList: a manifest outage degrades the detail
    // page to notFound instead of a 500.
    return null
  }
}

export const fetchUseCaseSitemapEntries = async (): Promise<UseCaseIndexEntry[]> =>
  (await fetchUseCaseList()) ?? []
