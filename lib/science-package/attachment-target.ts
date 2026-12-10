import type { UseCasePackage } from '../use-case-types'
import {
  checkAttachmentDiscovery,
  downloadAttachmentArchive,
  downloadVerifiedAttachmentBlob,
  loadAttachmentIndex,
  previewAttachmentBlob
} from './attachment-download'
import {
  type AttachmentFile,
  type AttachmentIdentity,
  type AttachmentIndex,
  assertSameAttachmentSession
} from './attachment-index'

export interface AttachmentLocator extends AttachmentIdentity {
  id: string
  sha256: string
}

export interface AttachmentTarget {
  index: AttachmentIndex
  file: AttachmentFile
  read: (file: AttachmentFile, signal: AbortSignal) => Promise<Blob>
  download: (signal: AbortSignal) => Promise<Blob>
}

export async function loadAttachmentTarget(
  info: UseCasePackage,
  locator: AttachmentLocator,
  signal: AbortSignal
): Promise<AttachmentTarget> {
  const source = info.extractedBaseUrl
    ? await checkAttachmentDiscovery(info.extractedBaseUrl, signal)
    : 'missing'
  if (!source) throw new Error('This case no longer has attachments.')
  const archive = source === 'missing' ? await downloadAttachmentArchive(info, signal) : undefined
  const index =
    source === 'missing' ? archive?.index : await loadAttachmentIndex(source, signal, true)
  if (!index) throw new Error('This case has no attachment index.')
  assertSameAttachmentSession(index, locator)
  const file = index.files.find((row) => row.id === locator.id && row.sha256 === locator.sha256)
  if (!file) throw new Error('This attachment version is no longer available.')
  if (source !== 'missing')
    return {
      index,
      file,
      read: (target, signal) => previewAttachmentBlob(source.base, target, signal),
      download: (signal) => downloadVerifiedAttachmentBlob(source.base, file, signal)
    }
  if (!archive) throw new Error('This case has no attachments.')
  return {
    index,
    file,
    read: async (target, signal) => {
      signal.throwIfAborted()
      return archive.files[target.id]
    },
    download: async (signal) => {
      signal.throwIfAborted()
      return archive.files[file.id]
    }
  }
}
