import type { AttachmentIndex } from '@/lib/science-package/attachment-index'
import {
  type IntroductionAsset,
  prepareIntroduction
} from '@/lib/science-package/introduction-runtime'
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
  signal: AbortSignal
) {
  const images = createNoteImages(readImage)
  const cache = new Map<string, Promise<ImagePart | undefined>>()
  const assets: IntroductionAsset[] | undefined = index.introductionAssets ? [] : undefined
  signal.addEventListener('abort', images.clear, { once: true })
  try {
    for (const file of index.introductionAssets ?? []) {
      signal.throwIfAborted()
      const blob = await readImage(file, signal)
      assets?.push({ path: file.name, mimeType: file.mimeType, blob })
    }
    return await prepareIntroduction<ImagePart>(html, {
      signal,
      assets,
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
