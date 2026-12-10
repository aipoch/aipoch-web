'use client'

import { useEffect, useRef, useState } from 'react'
import {
  MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES,
  MAX_ATTACHMENT_PREVIEW_BYTES
} from '@/lib/science-package/attachment-download'
import { introductionName } from '@/lib/science-package/attachment-index'
import {
  type AttachmentLocator,
  type AttachmentTarget,
  loadAttachmentTarget
} from '@/lib/science-package/attachment-target'
import type { UseCasePackage } from '@/lib/use-case-types'
import { AttachmentNote } from '../../_components/attachment-note'
import { attachmentRasterMimeType } from '../../_components/attachment-raster'
import { downloadFileBlob } from '../../_components/file-download-link'
import { FileTextContent } from '../../_components/file-preview'
import { extensionOf, type PreviewKind, previewKindFor } from '../../_components/preview-kind'

type PageData = {
  target: AttachmentTarget
  kind: PreviewKind | 'html' | null
  text?: string
  verified?: Blob
  url?: string
}

function AttachmentDownload({ target, verified }: Pick<PageData, 'target' | 'verified'>) {
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => () => active.current?.abort(), [])
  async function download() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError(undefined)
    try {
      const bytes = verified ?? (await target.download(controller.signal))
      controller.signal.throwIfAborted()
      downloadFileBlob(bytes, target.file.name)
    } catch (error) {
      if (!controller.signal.aborted)
        setError(error instanceof Error ? error.message : 'Could not download attachment.')
    } finally {
      active.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return (
    <div>
      <button type="button" onClick={download} disabled={busy} aria-busy={busy}>
        Download file
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

export function AttachmentTab({
  slug,
  info,
  locator
}: {
  slug: string
  info: UseCasePackage
  locator: AttachmentLocator
}) {
  const [state, setState] = useState<PageData | string>()
  const [attempt, retry] = useState(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: Each explicit retry starts a new request.
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    let url: string | undefined
    setState(undefined)
    const load = async () => {
      const target = await loadAttachmentTarget(info, locator, signal)
      const { file } = target
      const encodedName = encodeURIComponent(file.name)
      const ext = extensionOf(encodedName)
      const mime = attachmentRasterMimeType(file.name)
      const isHtmlNote = file.name === introductionName(target.index) && ext === 'html'
      let kind = isHtmlNote ? ('html' as const) : previewKindFor(encodedName, file.mimeType)
      const limit =
        mime || kind === 'pdf' ? MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES : MAX_ATTACHMENT_PREVIEW_BYTES
      if (file.resource || file.size > limit || (kind === 'image' && !mime)) kind = null
      else if (mime && file.size <= MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES) kind = 'image'
      const page: PageData = { target, kind }
      if (kind) {
        const blob = await target.read(file, signal)
        signal.throwIfAborted()
        page.verified = blob
        if (kind === 'image' || kind === 'pdf') {
          if (kind === 'pdf' && !(await blob.slice(0, 5).text()).startsWith('%PDF-'))
            throw new Error('This file could not be displayed as a PDF.')
          signal.throwIfAborted()
          url = URL.createObjectURL(
            blob.slice(0, blob.size, kind === 'pdf' ? 'application/pdf' : mime)
          )
          page.url = url
        } else page.text = await blob.text()
      }
      signal.throwIfAborted()
      setState(page)
    }
    void load().catch((error) => {
      if (!signal.aborted)
        setState(error instanceof Error ? error.message : 'Could not read attachment.')
    })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [info, locator, attempt])

  if (!state) return <p role="status">Loading attachment…</p>
  if (typeof state === 'string')
    return (
      <div role="alert">
        {state}{' '}
        <button type="button" onClick={() => retry((n) => n + 1)}>
          Retry
        </button>
      </div>
    )
  const { target, kind, url, text } = state
  const { file, index, read } = target
  return (
    <main className="mx-auto w-full max-w-6xl space-y-4 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="break-all text-2xl font-semibold">{file.name}</h1>
        <AttachmentDownload key={file.sha256} target={target} verified={state.verified} />
      </header>
      {kind === 'image' && (
        // biome-ignore lint/performance/noImgElement: The verified Blob URL exists only in the current browser.
        <img src={url} alt={file.name} className="max-h-[80vh] max-w-full object-contain" />
      )}
      {kind === 'pdf' && (
        <iframe src={url} title={file.name} className="h-[80vh] w-full border-0" />
      )}
      {(kind === 'markdown' || kind === 'html') && (
        <AttachmentNote
          text={text ?? ''}
          format={kind === 'html' ? 'html' : 'md'}
          slug={slug}
          index={index}
          readImage={read}
        />
      )}
      {(kind === 'text' || kind === 'csv' || kind === 'json') && (
        <FileTextContent kind={kind} name={file.name} text={text ?? ''} />
      )}
      {!kind && <p>This file is available to download.</p>}
    </main>
  )
}
