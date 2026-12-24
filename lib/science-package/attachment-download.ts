import { waitForBrowserMock } from '../../mocks/ready'
import type { UseCasePackage } from '../use-case-types'
import {
  ATTACHMENT_FEATURE,
  ATTACHMENT_SUBFEATURES,
  type AttachmentFile,
  type AttachmentIdentity,
  type AttachmentIndex,
  assertSameAttachmentSession,
  assertSupportedPackageFeatures,
  DIRECTORY_FEATURE,
  HTML_FEATURE,
  isAttachmentIdentity,
  isAttachmentName,
  PACKAGE_NOTE_FILENAME,
  parseAttachmentIndex,
  visibleAttachmentIndex
} from './attachment-index'
import { fetchReplayResponse } from './idle-response'
import { validIntroductionAsset } from './introduction-assets'
import { readJsonStream } from './json-stream'
import { Sha256 } from './sha256'

export { assertSameAttachmentSession } from './attachment-index'

export const MAX_ATTACHMENT_PREVIEW_BYTES = 2 * 1024 ** 2
export const MAX_HTML_INTRODUCTION_BYTES = 8 * 1024 ** 2
export const HTML_INTRODUCTION_DOWNLOAD_NOTICE =
  'This HTML introduction exceeds the 8 MiB preview limit. Download it to view it.'
export const MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES = 16 * 1024 ** 2

const readJson = async (response: Response, limit: number) => {
  if (!response.ok || !response.body)
    throw new Error(`Attachment metadata HTTP ${response.status}.`)
  let length = 0
  return readJsonStream(
    response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          length += chunk.length
          if (length > limit) throw new Error('Attachment metadata exceeds the browser limit.')
          controller.enqueue(chunk)
        }
      })
    )
  )
}

export async function checkAttachmentDiscovery(
  extractedBaseUrl: string,
  signal: AbortSignal,
  refresh = false
) {
  await waitForBrowserMock()
  const response = await fetchReplayResponse(
    new URL('manifest.json', extractedBaseUrl),
    signal,
    refresh ? 'reload' : 'no-cache'
  )
  // Older cases may not have retained the extracted manifest.
  // After discovery, only a successfully read manifest can withdraw the feature.
  if (!refresh && [403, 404].includes(response.status)) return 'missing' as const
  const manifest = (await readJson(response, 8 * 1024 ** 2)) as {
    format?: string
    schemaVersion?: number
    requiredFeatures?: unknown
    source?: unknown
  } | null
  if (manifest?.format !== 'open-science-session' || manifest.schemaVersion !== 1)
    throw new Error('Invalid extracted package manifest.')
  const features = manifest.requiredFeatures === undefined ? [] : manifest.requiredFeatures
  if (!Array.isArray(features) || !features.every((feature) => typeof feature === 'string'))
    throw new Error('Invalid extracted package features.')
  if (!features.includes(ATTACHMENT_FEATURE)) {
    if (ATTACHMENT_SUBFEATURES.some((feature) => features.includes(feature)))
      throw new Error('Invalid attachment feature declaration.')
    return null
  }
  assertSupportedPackageFeatures(features)
  if (!isAttachmentIdentity(manifest.source))
    throw new Error('Invalid extracted package source identity.')
  const { projectId, sessionId } = manifest.source
  return {
    extractedBaseUrl,
    base: new URL('../attachment/', extractedBaseUrl).href,
    features,
    identity: { projectId, sessionId }
  }
}

export async function discoverAttachments(
  extractedBaseUrl: string,
  signal: AbortSignal,
  refresh = false
) {
  const result = await checkAttachmentDiscovery(extractedBaseUrl, signal, refresh)
  return result === 'missing' ? null : result
}

type AttachmentLocation = { base: string; features: readonly string[] }

export function attachmentUrl(
  { base, features }: AttachmentLocation,
  file: string | AttachmentFile
) {
  const name = typeof file === 'string' ? file : file.name
  if (name !== 'attachment.json' && !isAttachmentName(name))
    throw new Error('Invalid attachment path.')
  const entry = features.includes(HTML_FEATURE) ? 'introduction.html' : PACKAGE_NOTE_FILENAME
  const prefix = name === entry && features.includes(DIRECTORY_FEATURE) ? 'introduction/' : ''
  return new URL(prefix + encodeURIComponent(name), base).href
}

export function directoryUrl(base: string, path: string) {
  if (!validIntroductionAsset(path)) throw new Error('Invalid introduction path.')
  return new URL(`introduction/${path.split('/').map(encodeURIComponent).join('/')}`, base).href
}

// CDN and verified archive previews use the same path boundary. Only indexed files use IDs.
export async function readNoteResource(
  source: string | Record<string, Blob>,
  file: AttachmentFile | string,
  signal: AbortSignal,
  features: readonly string[] = [],
  reserve?: (bytes: number) => void
) {
  signal.throwIfAborted()
  if (typeof file !== 'string') {
    if (typeof source === 'string')
      return previewAttachmentBlob({ base: source, features }, file, signal)
    const blob = source[file.id]
    if (!blob) throw new Error('The verified package is missing this image.')
    return blob
  }
  if (typeof source !== 'string') {
    if (!validIntroductionAsset(file)) throw new Error('Invalid introduction path.')
    const blob = source[`attachment/introduction/${file}`]
    if (!blob || !blob.size || blob.size > MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES)
      throw new Error(`Unavailable introduction resource: ${file}`)
    return blob
  }
  if (!features.includes(DIRECTORY_FEATURE)) throw new Error('Missing introduction directory.')
  const url = directoryUrl(source, file)
  await waitForBrowserMock()
  const response = await fetchReplayResponse(url, signal)
  if (!response.ok || !response.body)
    throw new Error(`Introduction resource HTTP ${response.status}: ${file}`)
  let length = 0
  const stream = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        length += chunk.byteLength
        if (length > MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES)
          throw new Error('Introduction resource exceeds the browser limit.')
        reserve?.(chunk.byteLength)
        controller.enqueue(chunk)
      }
    })
  )
  const blob = await new Response(stream).blob()
  signal.throwIfAborted()
  if (!blob.size) throw new Error(`Empty introduction resource: ${file}`)
  return blob
}

export function noteReader(source: string | Record<string, Blob>, features?: readonly string[]) {
  const hasDirectory =
    typeof source === 'string'
      ? features?.includes(DIRECTORY_FEATURE) === true
      : Object.keys(source).some((key) => key.startsWith('attachment/introduction/'))
  const read = (
    file: AttachmentFile | string,
    signal: AbortSignal,
    reserve?: (bytes: number) => void
  ) => readNoteResource(source, file, signal, features, reserve)
  return Object.assign(read, { hasDirectory })
}

type AttachmentSource = NonNullable<Awaited<ReturnType<typeof discoverAttachments>>>

export async function loadAttachmentIndex(
  source: AttachmentSource,
  signal: AbortSignal,
  refresh = false
) {
  await waitForBrowserMock()
  const response = await fetchReplayResponse(
    attachmentUrl(source, 'attachment.json'),
    signal,
    refresh ? 'reload' : 'no-cache'
  )
  const index = parseAttachmentIndex(await readJson(response, 128 * 1024 ** 2), source.features)
  assertSameAttachmentSession(index, source.identity)
  return visibleAttachmentIndex(index)
}

// A failed initial check should leave the optional attachment entry hidden.
export async function preflightAttachments(
  extractedBaseUrl: string,
  signal: AbortSignal,
  expected?: AttachmentIdentity
) {
  let stage = 'manifest'
  try {
    const source = await discoverAttachments(extractedBaseUrl, signal)
    if (!source) return null
    assertSameAttachmentSession(source.identity, expected)
    stage = 'index'
    const index = await loadAttachmentIndex(source, signal)
    return index ? { source, index } : null
  } catch (error) {
    const name = error instanceof Error ? error.name : 'UnknownError'
    if (!signal.aborted && name !== 'AbortError' && name !== 'TimeoutError')
      // biome-ignore lint/suspicious/noConsole: Optional metadata failures stay out of the UI.
      console.warn('[use-case-attachments] preflight.failed', { stage, name })
    return null
  }
}

export class AttachmentMismatch extends Error {
  constructor() {
    super('Attachment size or SHA-256 does not match the index.')
  }
}

export async function refreshAttachmentIndex(
  source: AttachmentSource,
  previous: AttachmentIndex | undefined,
  signal: AbortSignal
) {
  const latest = await discoverAttachments(source.extractedBaseUrl, signal, true)
  if (!latest) return null
  assertSameAttachmentSession(latest.identity, source.identity)
  assertSameAttachmentSession(latest.identity, previous)
  const index = await loadAttachmentIndex(latest, signal, true)
  return { source: latest, index }
}

export async function downloadAttachmentArchive(info: UseCasePackage, signal: AbortSignal) {
  const [{ downloadPackage }, { readVerifiedPackage }] = await Promise.all([
    import('./archive'),
    import('./parse'),
    waitForBrowserMock()
  ])
  signal.throwIfAborted()
  const archive = await downloadPackage(
    { ...info, url: info.importUrl ?? info.url },
    () => {},
    signal
  )
  const { attachments, manifest } = await readVerifiedPackage(archive, signal)
  const identity = manifest.requiredFeatures?.includes(ATTACHMENT_FEATURE)
    ? { projectId: manifest.source.projectId, sessionId: manifest.source.sessionId }
    : undefined
  return { attachments, identity }
}

export async function previewAttachmentBlob(
  source: AttachmentLocation,
  file: AttachmentFile,
  signal: AbortSignal,
  refresh = false
) {
  if (file.size > MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES)
    throw new Error('Attachment is too large to preview.')
  return downloadVerifiedAttachmentBlob(source, file, signal, refresh)
}

export async function downloadVerifiedAttachmentBlob(
  source: AttachmentLocation,
  file: AttachmentFile,
  signal: AbortSignal,
  refresh = false
) {
  await waitForBrowserMock()
  const response = await fetchReplayResponse(
    attachmentUrl(source, file),
    signal,
    refresh ? 'reload' : undefined
  )
  if (!response.ok || !response.body)
    throw new Error(`Attachment download HTTP ${response.status}.`)
  const hash = new Sha256()
  let size = 0
  const stream = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength
        if (size > file.size) throw new AttachmentMismatch()
        hash.update(chunk)
        controller.enqueue(chunk)
      }
    })
  )
  let blob: Blob
  try {
    blob = await new Response(stream).blob()
  } catch (error) {
    signal.throwIfAborted()
    // Chromium can replace the transform's error when consuming a Response body.
    if (size > file.size) throw new AttachmentMismatch()
    throw error
  }
  signal.throwIfAborted()
  if (size !== file.size || hash.hex() !== file.sha256) throw new AttachmentMismatch()
  return blob
}

export async function readHtmlIntroduction(blob: Blob, signal?: AbortSignal) {
  if (blob.size > MAX_HTML_INTRODUCTION_BYTES) throw new Error(HTML_INTRODUCTION_DOWNLOAD_NOTICE)
  const bytes = await blob.arrayBuffer()
  signal?.throwIfAborted()
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

export async function previewAttachmentText(
  source: AttachmentLocation,
  file: AttachmentFile,
  signal: AbortSignal,
  refresh = false
) {
  if (file.size > MAX_ATTACHMENT_PREVIEW_BYTES)
    throw new Error('Attachment is too large to preview.')
  const blob = await previewAttachmentBlob(source, file, signal, refresh)
  const text = await blob.text()
  signal.throwIfAborted()
  return text
}
