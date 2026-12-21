import type { AttachmentIndex } from '@/lib/science-package/attachment-index'
import { INTRODUCTION_ASSET_READ_CONCURRENCY } from '@/lib/science-package/introduction-assets'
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
  const introductionAssets = index.introductionAssets
  const assets: IntroductionAsset[] | undefined = introductionAssets
    ? new Array<IntroductionAsset>(introductionAssets.length)
    : undefined
  signal.addEventListener('abort', images.clear, { once: true })
  try {
    if (assets && introductionAssets) {
      let next = 0
      let failed = false
      let firstError: unknown
      const worker = async (): Promise<void> => {
        while (!failed) {
          const assetIndex = next++
          const file = introductionAssets?.[assetIndex]
          if (!file) return
          try {
            signal.throwIfAborted()
            const blob = await readImage(file, signal)
            signal.throwIfAborted()
            assets[assetIndex] = { path: file.name, mimeType: file.mimeType, blob }
          } catch (error) {
            failed = true
            firstError = error
            return
          }
        }
      }
      await Promise.all(
        Array.from(
          {
            length: Math.min(INTRODUCTION_ASSET_READ_CONCURRENCY, introductionAssets.length)
          },
          worker
        )
      )
      if (failed) throw firstError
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
