import type { AttachmentFile, AttachmentIndex } from '@/lib/science-package/attachment-index'

type Target =
  | { type: 'anchor' | 'external'; url: string }
  | { type: 'file'; file: AttachmentFile }
  | { type: 'reference' }

export function resolveNoteTarget(
  raw: string | undefined,
  index: AttachmentIndex,
  noteId?: string
): Target | undefined {
  const href = raw?.trim()
  if (!href) return
  try {
    if (href.startsWith('#')) {
      const anchor = decodeURIComponent(href.slice(1)).normalize('NFC')
      if (anchor) return { type: 'anchor', url: encodeURIComponent(anchor) }
      return
    }
    if (/^https:\/\//i.test(href)) {
      const url = new URL(href)
      if (!url.username && !url.password) return { type: 'external', url: url.href }
      return
    }
    if (/[?#\\]/u.test(href)) return
    const segments = href
      .replace(/^\.\//, '')
      .replace(/^attachment\//, '')
      .split('/')
    if (segments.length === 1) {
      const name = decodeURIComponent(segments[0]).normalize('NFC')
      const file = index.files.find((entry) => entry.id !== noteId && entry.name === name)
      if (file) return { type: 'file', file }
    }
    if (segments.length === 3 && segments[0] === '.resources') {
      const [, kind, encodedId] = segments
      const id = decodeURIComponent(encodedId)
      const file = index.files.find(({ resource }) => resource?.kind === kind && resource.id === id)
      if (file) return { type: 'file', file }
      if (index.resourceReferences?.some((ref) => ref.kind === kind && ref.id === id))
        return { type: 'reference' }
    }
  } catch {
    // Invalid or ambiguous URLs stay as text.
  }
}

export function attachmentTabHref(slug: string, index: AttachmentIndex, file: AttachmentFile) {
  const params = new URLSearchParams({
    file: file.id,
    sha256: file.sha256,
    project: index.projectId,
    session: index.sessionId
  })
  return `/open-science/use-cases/${encodeURIComponent(slug)}/attachment?${params}`
}
