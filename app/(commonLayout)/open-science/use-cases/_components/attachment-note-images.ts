import { MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES } from '@/lib/science-package/attachment-download'
import type { AttachmentFile } from '@/lib/science-package/attachment-index'
import { MAX_NOTE_IMAGE_BYTES, MAX_NOTE_IMAGES } from './attachment-note-limits'
import { attachmentRasterMimeType } from './attachment-raster'

export type ReadNoteImage = (file: AttachmentFile, signal: AbortSignal) => Promise<Blob>
type ImageRequest = { blob: Promise<Blob>; controller: AbortController; url?: Promise<string> }

export function noteImageMimeType(file: AttachmentFile) {
  if (file.size <= MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES) return attachmentRasterMimeType(file.name)
}

export function createNoteImages(readImage: ReadNoteImage) {
  const requests = new Map<string, ImageRequest>()
  let bytes = 0

  const request = (file: AttachmentFile) => {
    const key = `${file.id}:${file.sha256}`
    const existing = requests.get(key)
    if (existing) return existing
    const mime = noteImageMimeType(file)
    if (!mime || requests.size >= MAX_NOTE_IMAGES || bytes + file.size > MAX_NOTE_IMAGE_BYTES)
      return

    const controller = new AbortController()
    const { signal } = controller
    const entry: ImageRequest = {
      controller,
      blob: Promise.resolve().then(async () => {
        signal.throwIfAborted()
        const blob = await readImage(file, signal)
        signal.throwIfAborted()
        return blob.slice(0, blob.size, mime)
      })
    }
    bytes += file.size
    requests.set(key, entry)
    return entry
  }

  return {
    blob: (file: AttachmentFile) => request(file)?.blob,
    url: (file: AttachmentFile) => {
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
      bytes = 0
    }
  }
}
