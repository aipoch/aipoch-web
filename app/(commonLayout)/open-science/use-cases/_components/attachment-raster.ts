import { extensionOf } from './preview-kind'

const mimeTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp'
}

export function attachmentRasterMimeType(name: string) {
  const extension = extensionOf(encodeURIComponent(name))
  return Object.hasOwn(mimeTypes, extension) ? mimeTypes[extension] : undefined
}
