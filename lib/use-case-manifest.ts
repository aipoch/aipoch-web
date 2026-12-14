import type { UseCaseManifestEntry, UseCaseManifestResource } from './use-case-types'
import { parseUseCaseVideo } from './use-case-video'

type ScheduleAfterResponse = (task: () => Promise<void>) => unknown
type Snapshot = { entries: UseCaseManifestEntry[]; etag: string | null }
type ManifestState = {
  snapshot?: Snapshot
  initialLoad?: Promise<Snapshot>
  queuedRefresh?: { expiresAt: number }
}
const LOG_PREFIX = '[use-case-manifest]'
const QUEUED_REFRESH_MAX_AGE_MS = 30_000

// Route bundles and replacement readers can share the same active source.
const runtime = globalThis as typeof globalThis & {
  __aipochActiveUseCaseManifests?: Map<string, ManifestState>
}

// Only schema paths, expectations and value types are safe to include in diagnostics.
class ManifestValidationError extends Error {
  readonly actualType: string

  constructor(
    readonly fieldPath: string,
    readonly expected: string,
    value: unknown
  ) {
    super(`Invalid manifest field ${fieldPath}: expected ${expected}`)
    this.name = 'ManifestValidationError'
    this.actualType = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  }
}

const record = (value: unknown, path: string): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ManifestValidationError(path, 'object', value)
  }
  return value as Record<string, unknown>
}

const resource = (value: unknown, path: string): UseCaseManifestResource => {
  const item = record(value, path)
  if (
    typeof item.file_name !== 'string' ||
    !item.file_name.trim() ||
    item.file_name === '.' ||
    item.file_name === '..' ||
    /[/\\]/.test(item.file_name) ||
    Array.from(item.file_name).some((character) => character.charCodeAt(0) < 32)
  )
    throw new ManifestValidationError(
      `${path}.file_name`,
      'safe non-empty file name',
      item.file_name
    )
  if (!Number.isSafeInteger(item.bytes) || (item.bytes as number) < 0)
    throw new ManifestValidationError(`${path}.bytes`, 'non-negative safe integer', item.bytes)
  if (typeof item.sha256 !== 'string' || !/^[a-f\d]{64}$/i.test(item.sha256))
    throw new ManifestValidationError(`${path}.sha256`, '64 hexadecimal characters', item.sha256)
  return item as unknown as UseCaseManifestResource
}

const httpUrl = (value: string, path = 'manifestUrl'): URL => {
  // URL parser exceptions can echo signed URLs; replace them with value-free diagnostics.
  try {
    const url = new URL(value)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url
  } catch {
    // Report the same safe validation error for malformed and disallowed URLs.
  }
  throw new ManifestValidationError(path, 'HTTP(S) URL without credentials', value)
}

/** Published objects use the case slug and raw file name; path is source metadata. */
export const parseUseCaseManifest = (
  value: unknown,
  manifestUrl: string
): UseCaseManifestEntry[] => {
  if (!Array.isArray(value)) throw new ManifestValidationError('$', 'array', value)
  const base = new URL('.', httpUrl(manifestUrl))
  const names = new Set<string>()
  return value.map((value, index) => {
    const path = `$[${index}]`
    const item = record(value, path)
    if (typeof item.title !== 'string' || !item.title.trim())
      throw new ManifestValidationError(`${path}.title`, 'non-empty string', item.title)
    if (typeof item.name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.name))
      throw new ManifestValidationError(`${path}.name`, 'lowercase kebab-case slug', item.name)
    if (names.has(item.name))
      throw new ManifestValidationError(`${path}.name`, 'unique slug', item.name)
    names.add(item.name)
    const resourceUrl = (resource: UseCaseManifestResource) =>
      new URL(`${item.name}/${encodeURIComponent(resource.file_name)}`, base).href
    const cover = item.cover === undefined ? undefined : resource(item.cover, `${path}.cover`)
    const archive = resource(item.case, `${path}.case`)
    const releaseUrl = record(item.case, `${path}.case`).release_url
    if (typeof releaseUrl !== 'string')
      throw new ManifestValidationError(`${path}.case.release_url`, 'string', releaseUrl)
    // Taxonomy: catalog is the display label, catalog_name the kebab-case key.
    // Empty strings are placeholders for "uncategorized", not invalid values.
    if (item.catalog !== undefined && typeof item.catalog !== 'string')
      throw new ManifestValidationError(`${path}.catalog`, 'string', item.catalog)
    if (item.catalog_name !== undefined && typeof item.catalog_name !== 'string')
      throw new ManifestValidationError(`${path}.catalog_name`, 'string', item.catalog_name)
    const catalogLabel =
      typeof item.catalog === 'string' && item.catalog.trim() ? item.catalog.trim() : undefined
    const catalogName =
      typeof item.catalog_name === 'string' && item.catalog_name.trim()
        ? item.catalog_name
        : undefined
    if (catalogName && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(catalogName))
      throw new ManifestValidationError(
        `${path}.catalog_name`,
        'lowercase kebab-case key',
        item.catalog_name
      )
    const catalogKey =
      catalogName ??
      catalogLabel
        ?.toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')

    const experience = item.experience
    const revision =
      experience && typeof experience === 'object' && 'revision' in experience
        ? experience.revision
        : undefined
    const video = parseUseCaseVideo(item.video)
    return {
      slug: item.name,
      title: item.title,
      ...(catalogLabel === undefined && catalogKey === undefined
        ? {}
        : {
            ...(catalogLabel ? { catalog: catalogLabel } : {}),
            ...(catalogKey ? { catalogKey } : {})
          }),
      ...(cover && { preview: { image: resourceUrl(cover) } }),
      ...(typeof revision === 'string' &&
        /^[0-9a-f]{40}$/.test(revision) && {
          labManifestUrl: new URL(`${item.name}/experience/${revision}/lab.json`, base).href
        }),
      ...(video ? { video } : {}),
      package: {
        extractedBaseUrl: new URL(`${item.name}/extracted/`, base).href,
        url: releaseUrl
          ? httpUrl(releaseUrl, `${path}.case.release_url`).href
          : resourceUrl(archive),
        importUrl: resourceUrl(archive),
        filename: archive.file_name,
        sizeBytes: archive.bytes,
        sha256: archive.sha256
      },
      ...(item.introduction === undefined
        ? {}
        : {
            introductionUrl: resourceUrl(resource(item.introduction, `${path}.introduction`))
          })
    }
  })
}

// Each published experience has a fixed entry beside its versioned descriptor.
export const guidedLabEntryUrl = (descriptorUrl: string) =>
  new URL('index.html', descriptorUrl).href

/** Resolve the published lab entry and its optional carousel screenshot. */
export const parseGuidedLab = (value: unknown, manifestUrl: string) => {
  const item = record(value, 'lab')
  const urlFor = (key: 'entry' | 'screenshot') =>
    new URL(encodeURIComponent(resource(item[key], `lab.${key}`).file_name), httpUrl(manifestUrl))
      .href
  return {
    entryUrl: urlFor('entry'),
    ...(Array.isArray(item.assets) &&
      item.assets.some((asset) => asset?.file_name === 'introduction-preview.mp4') && {
        previewUrl: new URL('introduction-preview.mp4', manifestUrl).href
      }),
    ...(item.screenshot !== undefined && { screenshotUrl: urlFor('screenshot') })
  }
}

// Manifest entries and resource contents stay out of cache diagnostics.
const snapshotSummary = (snapshot: Snapshot | undefined) => ({
  etag: snapshot?.etag ?? null,
  count: snapshot?.entries.length ?? 0
})

// Fetch/JSON error messages and stacks may contain URLs or body fragments. Use safe
// summaries and allowlisted transport codes, including Node's nested fetch cause.
const errorSummary = (error: unknown) => {
  const name = error instanceof Error ? error.name : 'UnknownError'
  const errorType = [
    'Error',
    'TypeError',
    'SyntaxError',
    'TimeoutError',
    'AbortError',
    'ManifestValidationError'
  ].includes(name)
    ? name
    : 'UnknownError'
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : undefined
  const code = [error, cause]
    .map((value) =>
      value && typeof value === 'object' && 'code' in value ? value.code : undefined
    )
    .find(
      (value) =>
        typeof value === 'string' &&
        [
          'ECONNRESET',
          'ECONNREFUSED',
          'ENOTFOUND',
          'EAI_AGAIN',
          'ETIMEDOUT',
          'ENETUNREACH',
          'EHOSTUNREACH',
          'CERT_HAS_EXPIRED',
          'DEPTH_ZERO_SELF_SIGNED_CERT',
          'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
          'ERR_TLS_CERT_ALTNAME_INVALID',
          'UND_ERR_CONNECT_TIMEOUT',
          'UND_ERR_HEADERS_TIMEOUT',
          'UND_ERR_BODY_TIMEOUT',
          'UND_ERR_SOCKET'
        ].includes(value)
    )
  return { errorType, ...(code ? { errorCode: code } : {}) }
}

/** One cache per manifest source in a server runtime; snapshots have no TTL or eviction timer. */
export const createUseCaseManifestCache = (url: string) => {
  const source = httpUrl(url).href
  runtime.__aipochActiveUseCaseManifests ??= new Map()
  const activeSources = runtime.__aipochActiveUseCaseManifests
  let state: ManifestState = {}

  const download = async (cache: ManifestState): Promise<Snapshot> => {
    const startedAt = Date.now()
    let httpStatus: number | undefined
    let failureStage: 'request' | 'http' | 'json' | 'validation' = 'request'
    const previous = cache.snapshot
    const headers: Record<string, string> = previous?.etag ? { 'If-None-Match': previous.etag } : {}
    // biome-ignore lint/suspicious/noConsole: Manifest diagnostics are intentionally console-only.
    console.info(
      LOG_PREFIX,
      'fetch.start',
      JSON.stringify({
        cacheStatus: previous ? 'hit' : 'miss',
        etag: previous?.etag ?? null,
        conditional: Boolean(previous?.etag)
      })
    )
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        headers,
        signal: AbortSignal.timeout(15_000)
      })
      httpStatus = response.status
      failureStage = 'http'
      if (response.status === 304) {
        if (!previous?.etag) throw new Error('Unexpected 304 without a cached validator')
        // biome-ignore lint/suspicious/noConsole: Manifest diagnostics are intentionally console-only.
        console.info(
          LOG_PREFIX,
          'cache.unchanged',
          JSON.stringify({
            cacheStatus: 'unchanged',
            ...snapshotSummary(previous),
            httpStatus,
            durationMs: Date.now() - startedAt
          })
        )
        return previous
      }
      if (response.status !== 200) throw new Error(`Manifest HTTP ${response.status}`)
      failureStage = 'json'
      const value = await response.json()
      failureStage = 'validation'
      const entries = parseUseCaseManifest(value, url)
      // Publish only a fully validated snapshot with the validator from this GET.
      const snapshot = { entries, etag: response.headers.get('etag') }
      cache.snapshot = snapshot
      // biome-ignore lint/suspicious/noConsole: Manifest diagnostics are intentionally console-only.
      console.info(
        LOG_PREFIX,
        'cache.updated',
        JSON.stringify({
          cacheStatus: 'updated',
          reason: previous ? 'refresh' : 'initial-load',
          previousEtag: previous?.etag ?? null,
          ...snapshotSummary(snapshot),
          httpStatus,
          durationMs: Date.now() - startedAt
        })
      )
      return snapshot
    } catch (error) {
      const snapshot = cache.snapshot
      const summary = errorSummary(error)
      let errorMessage = {
        request: 'Manifest request failed',
        http:
          httpStatus === 304
            ? 'Unexpected 304 without a cached validator'
            : `Manifest HTTP ${httpStatus}`,
        json:
          error instanceof SyntaxError
            ? 'Manifest response is not valid JSON'
            : 'Manifest response body could not be read',
        validation: 'Manifest normalization failed'
      }[failureStage]
      if (error instanceof ManifestValidationError) errorMessage = error.message
      else if (summary.errorType === 'TimeoutError') errorMessage = 'Manifest request timed out'
      else if (summary.errorType === 'AbortError') errorMessage = 'Manifest request aborted'
      // Do not log source URLs, response bodies, or signed credentials.
      // biome-ignore lint/suspicious/noConsole: Manifest diagnostics are intentionally console-only.
      console.error(
        LOG_PREFIX,
        'fetch.failed',
        JSON.stringify({
          cacheStatus: snapshot ? 'retained' : 'miss',
          ...snapshotSummary(snapshot),
          httpStatus,
          retainedCache: Boolean(snapshot),
          failureStage,
          ...summary,
          errorMessage,
          ...(error instanceof ManifestValidationError
            ? {
                fieldPath: error.fieldPath,
                expected: error.expected,
                actualType: error.actualType
              }
            : {}),
          durationMs: Date.now() - startedAt
        })
      )
      throw error
    }
  }

  const read = async (schedule: ScheduleAfterResponse): Promise<UseCaseManifestEntry[]> => {
    const active = activeSources.get(source)
    const cache = active ?? state
    state = cache
    const current = cache.snapshot
    if (!current) {
      // biome-ignore lint/suspicious/noConsole: Manifest diagnostics are intentionally console-only.
      console.info(
        LOG_PREFIX,
        'cache.miss',
        JSON.stringify({ cacheStatus: 'miss', ...snapshotSummary(undefined) })
      )
      activeSources.set(source, cache)
      cache.initialLoad ??= download(cache).finally(() => {
        cache.initialLoad = undefined
        activeSources.delete(source)
      })
      return (await cache.initialLoad).entries
    }
    // biome-ignore lint/suspicious/noConsole: Manifest diagnostics are intentionally console-only.
    console.info(
      LOG_PREFIX,
      'cache.hit',
      JSON.stringify({ cacheStatus: 'hit', ...snapshotSummary(current) })
    )
    const now = performance.now()
    const pending = cache.queuedRefresh
    // A later read can replace an abandoned callback. Active downloads still own the source.
    if (active && (!pending || pending.expiresAt > now)) return current.entries

    // Reserve the source before registration so concurrent readers share the queued refresh.
    const queued = { expiresAt: now + QUEUED_REFRESH_MAX_AGE_MS }
    cache.queuedRefresh = queued
    activeSources.set(source, cache)
    try {
      schedule(async () => {
        if (cache.queuedRefresh !== queued) return
        cache.queuedRefresh = undefined
        try {
          await download(cache)
        } catch {
          // download() logged the failure; a later request retries without a TTL.
        } finally {
          activeSources.delete(source)
        }
      })
    } catch (error) {
      if (cache.queuedRefresh === queued) {
        cache.queuedRefresh = undefined
        activeSources.delete(source)
      }
      throw error
    }
    return current.entries
  }
  return { read }
}
