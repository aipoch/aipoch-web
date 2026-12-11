'use client'

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState
} from 'react'
import { MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES } from '@/lib/science-package/attachment-download'
import type { AttachmentFile, AttachmentIndex } from '@/lib/science-package/attachment-index'
import { type AnchorAppearance, AttachmentMarkdown } from './attachment-markdown'
import { renderAttachmentHtml } from './attachment-note-html'
import { MAX_NOTE_IMAGE_BYTES, MAX_NOTE_IMAGES } from './attachment-note-limits'
import { attachmentNote } from './attachment-presentation'
import { attachmentRasterMimeType } from './attachment-raster'

type ReadImage = (file: AttachmentFile, signal: AbortSignal) => Promise<Blob>
type Target =
  | { type: 'anchor' | 'external'; url: string }
  | { type: 'file'; file: AttachmentFile }
  | { type: 'reference' }
type ImageRequest = { promise: Promise<string>; controller: AbortController; url?: string }
const InsideLink = createContext(false)

function resolveTarget(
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

function NoteLink({
  target,
  fileHref,
  anchorPrefix,
  appearance,
  children
}: {
  target?: Target
  fileHref: (file: AttachmentFile) => string
  anchorPrefix: string
  appearance?: AnchorAppearance
  children: ReactNode
}) {
  const insideLink = useContext(InsideLink)
  if (insideLink || !target) return appearance ? <span {...appearance}>{children}</span> : children
  const body = <InsideLink.Provider value>{children}</InsideLink.Provider>
  switch (target.type) {
    case 'reference':
      return (
        <span {...appearance}>
          {body} <small>(Reference only)</small>
        </span>
      )
    case 'anchor':
      return (
        <a {...appearance} href={`#${anchorPrefix}${target.url}`}>
          {body}
        </a>
      )
    case 'external':
      return (
        <a {...appearance} href={target.url} target="_blank" rel="noreferrer">
          {body}
        </a>
      )
    case 'file':
      return (
        <a {...appearance} href={fileHref(target.file)} target="_blank" rel="noopener">
          {body}
        </a>
      )
  }
}

function UnavailableImage({ label }: { label: string }) {
  return (
    <>
      {label} <small>(Image unavailable)</small>
    </>
  )
}

function VerifiedImage({
  file,
  mimeType,
  label,
  requestImage
}: {
  file: AttachmentFile
  mimeType: string
  label: string
  requestImage: (file: AttachmentFile, mimeType: string) => Promise<string>
}) {
  const [url, setUrl] = useState<string | null>()
  useEffect(() => {
    let active = true
    setUrl(undefined)
    requestImage(file, mimeType).then(
      (url) => {
        if (active) setUrl(url)
      },
      () => {
        if (active) setUrl(null)
      }
    )
    return () => {
      active = false
    }
  }, [file, mimeType, requestImage])

  if (!url) return url === null ? <UnavailableImage label={label} /> : label
  // biome-ignore lint/performance/noImgElement: Only verified raster Blob URLs reach the browser.
  return <img className="max-w-full" src={url} alt={label} onError={() => setUrl(null)} />
}

export function AttachmentNote({
  text,
  format,
  slug,
  index,
  readImage
}: {
  text: string
  format: 'md' | 'html'
  slug: string
  index: AttachmentIndex
  readImage: ReadImage
}) {
  const anchorPrefix = `attachment-note-${useId()}-`
  const noteId = attachmentNote(index)?.id
  // biome-ignore lint/correctness/useExhaustiveDependencies: Changing the note or index resets its image budget and URLs.
  const images = useMemo(() => {
    const requests = new Map<string, ImageRequest>()
    let bytes = 0
    const get = (file: AttachmentFile, mimeType: string) => {
      const existing = requests.get(file.id)
      if (existing) return existing.promise
      if (requests.size >= MAX_NOTE_IMAGES || bytes + file.size > MAX_NOTE_IMAGE_BYTES)
        return Promise.reject(new Error('Note image limit exceeded.'))

      const controller = new AbortController()
      const request: ImageRequest = {
        controller,
        promise: Promise.resolve().then(async () => {
          controller.signal.throwIfAborted()
          const blob = await readImage(file, controller.signal)
          controller.signal.throwIfAborted()
          request.url = URL.createObjectURL(blob.slice(0, blob.size, mimeType))
          return request.url
        })
      }
      bytes += file.size
      requests.set(file.id, request)
      return request.promise
    }
    const clear = () => {
      for (const { controller, url } of requests.values()) {
        controller.abort()
        if (url) URL.revokeObjectURL(url)
      }
      requests.clear()
      bytes = 0
    }
    return { get, clear }
  }, [index, text, readImage])
  useEffect(() => images.clear, [images])

  const fileHref = (file: AttachmentFile) => {
    const params = new URLSearchParams({
      file: file.id,
      sha256: file.sha256,
      project: index.projectId,
      session: index.sessionId
    })
    return `/open-science/use-cases/${encodeURIComponent(slug)}/attachment?${params}`
  }
  const link = (
    href: string | undefined,
    children: ReactNode,
    props?: AnchorAppearance & { key?: number }
  ) => {
    const { key, ...appearance } = props ?? {}
    return (
      <NoteLink
        key={key}
        target={resolveTarget(href, index, noteId)}
        fileHref={fileHref}
        anchorPrefix={anchorPrefix}
        appearance={Object.values(appearance).some(Boolean) ? appearance : undefined}
      >
        {children}
      </NoteLink>
    )
  }
  const image = (
    src: string | undefined,
    alt?: string,
    appearance?: AnchorAppearance & { key: number }
  ) => {
    const target = resolveTarget(src, index, noteId)
    const label = alt || 'Image'
    if (target?.type === 'reference') return link(src, label, appearance)
    if (target?.type !== 'file')
      return link(undefined, <UnavailableImage label={label} />, appearance)
    const { file } = target
    const mimeType = attachmentRasterMimeType(file.name)
    const content =
      mimeType && file.size <= MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES ? (
        <VerifiedImage
          key={`${file.id}:${file.sha256}`}
          file={file}
          mimeType={mimeType}
          label={label}
          requestImage={images.get}
        />
      ) : (
        <UnavailableImage label={label} />
      )
    return link(src, content, appearance)
  }

  return (
    <div className="prose prose-sm max-w-none break-words overflow-x-auto">
      {format === 'html' ? (
        renderAttachmentHtml(text, anchorPrefix, link, image)
      ) : (
        <AttachmentMarkdown text={text} anchorPrefix={anchorPrefix} link={link} image={image} />
      )}
    </div>
  )
}
