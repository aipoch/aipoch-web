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
import type { AttachmentFile, AttachmentIndex } from '@/lib/science-package/attachment-index'
import { introductionAssetPath } from '@/lib/science-package/introduction-runtime'
import { type AnchorAppearance, AttachmentMarkdown } from './attachment-markdown'
import { createNoteImages, noteImageMimeType, type ReadNoteImage } from './attachment-note-images'
import { attachmentTabHref, resolveNoteTarget } from './attachment-note-target'
import { attachmentNote } from './attachment-presentation'

const InsideLink = createContext(false)

function NoteLink({
  target,
  fileHref,
  anchorPrefix,
  appearance,
  children
}: {
  target?: ReturnType<typeof resolveNoteTarget>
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
  label,
  requestImage
}: {
  file: AttachmentFile
  label: string
  requestImage: (file: AttachmentFile) => Promise<string>
}) {
  const [url, setUrl] = useState<string | null>()
  useEffect(() => {
    let active = true
    setUrl(undefined)
    requestImage(file).then(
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
  }, [file, requestImage])

  if (!url) return url === null ? <UnavailableImage label={label} /> : label
  // biome-ignore lint/performance/noImgElement: Only verified raster Blob URLs reach the browser.
  return <img className="max-w-full" src={url} alt={label} onError={() => setUrl(null)} />
}

export function AttachmentNote({
  text,
  slug,
  index,
  readImage
}: {
  text: string
  slug: string
  index: AttachmentIndex
  readImage: ReadNoteImage
}) {
  const anchorPrefix = `attachment-note-${useId()}-`
  const noteId = attachmentNote(index)?.id
  // biome-ignore lint/correctness/useExhaustiveDependencies: New note text or index resets its image budget.
  const images = useMemo(() => createNoteImages(readImage), [index, text, readImage])
  useEffect(() => images.clear, [images])

  const link = (
    href: string | undefined,
    children: ReactNode,
    props?: AnchorAppearance & { key?: number }
  ) => {
    const { key, ...appearance } = props ?? {}
    return (
      <NoteLink
        key={key}
        target={resolveNoteTarget(href, index, noteId)}
        fileHref={(file) => attachmentTabHref(slug, index, file)}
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
    const target = resolveNoteTarget(src, index, noteId)
    const label = alt || 'Image'
    const path = src && introductionAssetPath(src)
    if (path) {
      const asset = index.introductionAssets?.find((file) => file.name === path)
      return asset ? (
        <VerifiedImage
          key={asset.id + asset.sha256}
          file={asset}
          label={label}
          requestImage={images.url}
        />
      ) : (
        <UnavailableImage label={label} />
      )
    }
    if (target?.type === 'reference') return link(src, label, appearance)
    if (target?.type !== 'file')
      return link(undefined, <UnavailableImage label={label} />, appearance)
    const { file } = target
    const content = noteImageMimeType(file) ? (
      <VerifiedImage
        key={`${file.id}:${file.sha256}`}
        file={file}
        label={label}
        requestImage={images.url}
      />
    ) : (
      <UnavailableImage label={label} />
    )
    return link(src, content, appearance)
  }

  return (
    <div className="prose prose-sm max-w-none break-words overflow-x-auto">
      <AttachmentMarkdown text={text} anchorPrefix={anchorPrefix} link={link} image={image} />
    </div>
  )
}
