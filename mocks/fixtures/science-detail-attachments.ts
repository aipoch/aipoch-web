import {
  ATTACHMENT_FEATURE,
  ATTACHMENT_INDEX,
  type AttachmentIndex
} from '../../lib/science-package/attachment-index'
import type { UseCaseManifestItem } from '../../lib/use-case-types'
import { readScienceFixture } from './science-attachments'
import { digest } from './science-package'

export const mockUseCaseCover =
  '<svg xmlns="http://www.w3.org/2000/svg" width="626" height="292"><rect width="626" height="292" fill="#e8e8e4"/><text x="30" y="150" font-size="32">Research case preview</text></svg>'
const fallbackCover = Buffer.from(mockUseCaseCover)
const sources = [
  {
    name: 'rainfall',
    title: 'Rainfall and river discharge',
    coverPath: 'attachment/river-discharge.png',
    introduction:
      'Daily rainfall and river discharge measurements from three river monitoring stations.\n'
  },
  { name: 'legacy', title: 'Legacy research' },
  // Written and round-tripped by Open Science 646d6a99c (PR #4874).
  { name: 'native-4874', title: 'Native attachment acceptance' }
] as const

async function readDetailCase(source: (typeof sources)[number]) {
  const { name, title } = source
  const filename = `${name}.science`
  const sample = await readScienceFixture(
    new URL(`./science-detail-attachments/${filename}`, import.meta.url)
  )
  const requireFile = (path: string) => {
    const bytes = sample.files.get(path)
    if (!bytes) throw new Error(`Missing ${path} in ${filename}`)
    return bytes
  }
  const cover =
    'coverPath' in source
      ? { filename: 'cover.png', bytes: requireFile(source.coverPath), type: 'image/png' }
      : { filename: 'cover.svg', bytes: fallbackCover, type: 'image/svg+xml' }
  const item: UseCaseManifestItem = {
    name,
    title,
    catalog: '',
    catalog_name: '',
    cover: { file_name: cover.filename, bytes: cover.bytes.length, sha256: digest(cover.bytes) },
    case: {
      file_name: filename,
      release_url: '',
      bytes: sample.sizeBytes,
      sha256: sample.sha256
    }
  }
  const assets = new Map<string, { bytes: Buffer; type: string; downloadName?: string }>([
    [filename, { bytes: sample.bytes, type: 'application/octet-stream', downloadName: filename }],
    [cover.filename, cover]
  ])
  if ('introduction' in source) {
    const filename = 'introduction.md'
    const bytes = Buffer.from(source.introduction)
    item.introduction = { file_name: filename, bytes: bytes.length, sha256: digest(bytes) }
    assets.set(filename, { bytes, type: 'text/markdown; charset=utf-8' })
  }
  for (const path of ['manifest.json', 'session.json', 'records.json']) {
    assets.set(`extracted/${path}`, { bytes: requireFile(path), type: 'application/json' })
  }

  const { requiredFeatures = [] } = JSON.parse(requireFile('manifest.json').toString('utf8'))
  if (requiredFeatures.includes(ATTACHMENT_FEATURE)) {
    const bytes = requireFile(ATTACHMENT_INDEX)
    // Serve the fixture bytes unchanged so Chromium exercises the client parser.
    const index: AttachmentIndex = JSON.parse(bytes.toString('utf8'))
    assets.set(ATTACHMENT_INDEX, { bytes, type: 'application/json' })
    for (const file of index.files) {
      const path = `attachment/${file.name}`
      const bytes = requireFile(path)
      if (bytes.length !== file.size || digest(bytes) !== file.sha256)
        throw new Error(`Invalid ${path} bytes in ${filename}`)
      assets.set(path, { bytes, type: file.mimeType, downloadName: file.name })
    }
  }
  return { item, assets }
}

let detailCases: Promise<Awaited<ReturnType<typeof readDetailCase>>[]> | undefined
export const detailAttachmentCases = () => {
  detailCases ??= Promise.all(sources.map(readDetailCase))
  return detailCases
}
