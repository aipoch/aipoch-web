import { waitForBrowserMock } from '../../mocks/ready'
import {
  ATTACHMENT_FEATURE,
  type AttachmentFile,
  parseAttachmentIndex,
  RESOURCE_FEATURE
} from './attachment-index'
import { fetchReplayResponse } from './idle-response'
import { readJsonStream } from './json-stream'
import { Sha256 } from './sha256'

export const MAX_ATTACHMENT_PREVIEW_BYTES = 2 * 1024 ** 2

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

export async function discoverAttachments(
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
  if (!refresh && [403, 404].includes(response.status)) return null
  const manifest = (await readJson(response, 8 * 1024 ** 2)) as {
    format?: string
    schemaVersion?: number
    requiredFeatures?: unknown
  } | null
  if (manifest?.format !== 'open-science-session' || manifest.schemaVersion !== 1)
    throw new Error('Invalid extracted package manifest.')
  const features = manifest.requiredFeatures ?? []
  if (!Array.isArray(features) || features.some((feature) => typeof feature !== 'string'))
    throw new Error('Invalid extracted package features.')
  if (!features.includes(ATTACHMENT_FEATURE)) {
    if (features.includes(RESOURCE_FEATURE))
      throw new Error('Invalid attachment feature declaration.')
    return null
  }
  return {
    extractedBaseUrl,
    base: new URL('../attachment/', extractedBaseUrl).href,
    features: features as string[]
  }
}

export function attachmentUrl(base: string, name: string) {
  return new URL(encodeURIComponent(name), base).href
}

export async function loadAttachmentIndex(
  base: string,
  features: string[],
  signal: AbortSignal,
  refresh = false
) {
  await waitForBrowserMock()
  const response = await fetchReplayResponse(
    attachmentUrl(base, 'attachment.json'),
    signal,
    refresh ? 'reload' : 'no-cache'
  )
  return parseAttachmentIndex(await readJson(response, 128 * 1024 ** 2), features)
}

export class AttachmentMismatch extends Error {
  constructor() {
    super('Attachment size or SHA-256 does not match the index.')
  }
}

export async function previewAttachmentText(
  base: string,
  file: AttachmentFile,
  signal: AbortSignal,
  refresh = false
) {
  if (file.size > MAX_ATTACHMENT_PREVIEW_BYTES)
    throw new Error('Attachment is too large to preview.')
  await waitForBrowserMock()
  const response = await fetchReplayResponse(
    attachmentUrl(base, file.name),
    signal,
    refresh ? 'reload' : undefined
  )
  if (!response.ok || !response.body)
    throw new Error(`Attachment download HTTP ${response.status}.`)
  const reader = response.body.getReader()
  const hash = new Sha256()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > file.size) throw new AttachmentMismatch()
      hash.update(value)
      text += decoder.decode(value, { stream: true })
    }
    if (size !== file.size || hash.hex() !== file.sha256) throw new AttachmentMismatch()
    return text + decoder.decode()
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
