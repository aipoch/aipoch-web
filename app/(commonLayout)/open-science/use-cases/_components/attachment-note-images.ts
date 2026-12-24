import { MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES } from '@/lib/science-package/attachment-download'
import type { AttachmentFile } from '@/lib/science-package/attachment-index'
import {
  introductionAssetMime,
  introductionPreviewReader,
  introductionQueue
} from '@/lib/science-package/introduction-assets'
import { prepareIntroductionImage } from '@/lib/science-package/introduction-runtime'
import { MAX_NOTE_IMAGE_BYTES, MAX_NOTE_IMAGES } from './attachment-note-limits'
import { attachmentRasterMimeType } from './attachment-raster'

export type ReadNoteImage = ((
  file: AttachmentFile | string,
  signal: AbortSignal,
  reserve?: (bytes: number) => void
) => Promise<Blob>) & { hasDirectory?: boolean }
type ImageRequest = { blob: Promise<Blob>; controller: AbortController; url?: Promise<string> }

export function noteImageMimeType(file: AttachmentFile) {
  if (file.size <= MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES) return attachmentRasterMimeType(file.name)
}

export function createNoteImages(readImage: ReadNoteImage) {
  const enqueue = introductionQueue()
  const requests = new Map<string, ImageRequest>()
  let readAsset = introductionPreviewReader(readImage)
  let bytes = 0
  let businessCount = 0

  const request = (file: AttachmentFile | string) => {
    const asset = typeof file === 'string'
    const key = asset ? `introduction/${file}` : `${file.id}:${file.sha256}`
    const existing = requests.get(key)
    if (existing) return existing
    const mime = asset ? introductionAssetMime(file) : noteImageMimeType(file)
    if (
      !mime?.startsWith('image/') ||
      (!asset && (businessCount >= MAX_NOTE_IMAGES || bytes + file.size > MAX_NOTE_IMAGE_BYTES))
    )
      return
    const controller = new AbortController()
    const { signal } = controller
    const entry: ImageRequest = {
      controller,
      blob: Promise.resolve().then(async () => {
        signal.throwIfAborted()
        if (asset) {
          try {
            return await enqueue(signal, () =>
              readAsset.prepare(file, signal, (blob) =>
                prepareIntroductionImage({ path: file, mimeType: mime, blob })
              )
            )
          } catch (error) {
            if (requests.get(key) === entry) requests.delete(key)
            throw error
          }
        }
        const blob = await enqueue(signal, () => readImage(file, signal))
        return blob.slice(0, blob.size, mime)
      })
    }
    if (!asset) {
      bytes += file.size
      businessCount++
    }
    requests.set(key, entry)
    return entry
  }

  return {
    blob: (file: AttachmentFile) => request(file)?.blob,
    url: (file: AttachmentFile | string) => {
      const entry = request(file)
      if (!entry) return Promise.reject(new Error('This note image cannot be displayed.'))
      entry.url ??= entry.blob.then((blob) => {
        entry.controller.signal.throwIfAborted()
        return URL.createObjectURL(blob)
      })
      return entry.url
    },
    clear: () => {
      for (const { controller, url } of requests.values()) {
        controller.abort()
        void url?.then(
          (value) => URL.revokeObjectURL(value),
          () => {}
        )
      }
      requests.clear()
      readAsset = introductionPreviewReader(readImage)
      bytes = 0
      businessCount = 0
    }
  }
}
