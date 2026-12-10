import 'server-only'
import { after } from 'next/server'
import { cache } from 'react'
import { API_URL, STATIC_ASSETS_ORIGIN } from '@/lib/config'
import {
  createUseCaseManifestCache,
  guidedLabEntryUrl,
  parseGuidedLab
} from '@/lib/use-case-manifest'
import type { GuidedLab, UseCaseDetail, UseCaseIndexEntry } from '@/lib/use-case-types'

// Manifest-relative resources share the configured public static asset origin.
const USE_CASE_MANIFEST_URL = `${STATIC_ASSETS_ORIGIN.replace(/\/+$/, '')}/open-science/usecases/manifest.json`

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

export const fetchUseCaseLabManifestUrl = async (slug: string) =>
  (await fetchUseCaseList())?.find((entry) => entry.slug === slug)?.labManifestUrl

const labRequestOptions = (signal?: AbortSignal): RequestInit => {
  const timeout = AbortSignal.timeout(15000)
  return { cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout }
}

export const fetchGuidedLabDescriptor = async (descriptorUrl: string, signal?: AbortSignal) => {
  const response = await fetch(descriptorUrl, labRequestOptions(signal))
  return response.ok ? parseGuidedLab(await response.json(), descriptorUrl) : undefined
}

export const fetchGuidedLabStandalone = async (entryUrl: string, signal?: AbortSignal) => {
  const { headers } = await fetch(entryUrl, { ...labRequestOptions(signal), method: 'HEAD' })
  // Lab HTML is hosted on a separate origin. An explicit CSP frame-ancestors overrides XFO.
  return (
    !/(?:^|;)\s*frame-ancestors\s/i.test(headers.get('content-security-policy') ?? '') &&
    /^(?:SAMEORIGIN|DENY)$/i.test(headers.get('x-frame-options')?.trim() ?? '')
  )
}

export const fetchGuidedLab = cache(async (descriptorUrl: string): Promise<GuidedLab> => {
  // The publisher always serves index.html. The descriptor adds an optional opening screenshot.
  const entryUrl = guidedLabEntryUrl(descriptorUrl)
  const [descriptor, standalone] = await Promise.allSettled([
    fetchGuidedLabDescriptor(descriptorUrl),
    fetchGuidedLabStandalone(entryUrl)
  ])
  return {
    entryUrl,
    previewUrl: descriptor.status === 'fulfilled' ? descriptor.value?.previewUrl : undefined,
    screenshotUrl: descriptor.status === 'fulfilled' ? descriptor.value?.screenshotUrl : undefined,
    standalone: standalone.status === 'fulfilled' && standalone.value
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
