import type { AttachmentIndex } from '@/lib/science-package/attachment-index'
import { introductionPreviewReader } from '@/lib/science-package/introduction-assets'
import { prepareIntroduction } from '@/lib/science-package/introduction-runtime'
import { createNoteImages, type ReadNoteImage } from './attachment-note-images'
import { MAX_NOTE_DEPTH, MAX_NOTE_NODES } from './attachment-note-limits'
import { resolveNoteTarget } from './attachment-note-target'

type ImagePart = { blob: Blob; fileId: string }

export class HtmlIntroductionComplexityError extends Error {
  constructor() {
    super('This HTML introduction is too complex to preview. Download it to view it.')
  }
}

export async function attachmentHtmlParts(
  html: string,
  index: AttachmentIndex,
  noteId: string,
  readImage: ReadNoteImage,
  signal: AbortSignal,
  onCount?: (count: number) => void,
  readAsset = introductionPreviewReader(readImage)
) {
  const images = createNoteImages(readImage)
  const cache = new Map<string, Promise<ImagePart | undefined>>()
  signal.addEventListener('abort', images.clear, { once: true })
  try {
    return await prepareIntroduction<ImagePart>(html, {
      signal,
      readAsset: readImage.hasDirectory === false ? undefined : readAsset,
      onCount,
      maxNodes: MAX_NOTE_NODES,
      maxDepth: MAX_NOTE_DEPTH,
      complexityError: () => new HtmlIntroductionComplexityError(),
      async businessImage(src) {
        const target = resolveNoteTarget(src, index, noteId)
        if (target?.type !== 'file' || target.file.resource) return
        const file = target.file
        let pending = cache.get(file.id)
        if (!pending) {
          pending =
            images.blob(file)?.then(
              (blob) => ({ blob, fileId: file.id }),
              () => undefined
            ) ?? Promise.resolve(undefined)
          cache.set(file.id, pending)
        }
        return pending
      }
    })
  } finally {
    signal.removeEventListener('abort', images.clear)
    images.clear()
  }
}
