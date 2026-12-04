'use client'

import { ChevronDown, Paperclip } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  AttachmentMismatch,
  attachmentUrl,
  discoverAttachments,
  loadAttachmentIndex,
  MAX_ATTACHMENT_PREVIEW_BYTES,
  previewAttachmentText
} from '@/lib/science-package/attachment-download'
import type {
  AttachmentFile,
  AttachmentIndex,
  ReplayAttachments as AttachmentSource
} from '@/lib/science-package/attachment-index'
import { formatByteSize } from './artifact-preview'

type ArchiveSource = Extract<AttachmentSource, { index: AttachmentIndex }>
type CdnSource = NonNullable<Awaited<ReturnType<typeof discoverAttachments>>>
type Source = ArchiveSource | CdnSource
type Preview =
  | { status: 'loading'; file: AttachmentFile }
  | { status: 'error'; file: AttachmentFile }
  | { status: 'ready'; file: AttachmentFile; text: string }

const kinds = { skill: 'Skill', connector: 'Connector', specialist: 'Specialist' }
const control =
  'rounded text-sm font-medium text-[#484a43] underline decoration-[#a7a89e] underline-offset-4 hover:text-[#10110f] focus-visible:outline-2 focus-visible:outline-offset-2'

const canPreview = (file: AttachmentFile) =>
  !file.resource &&
  file.size <= MAX_ATTACHMENT_PREVIEW_BYTES &&
  /\.(?:md|markdown|txt|csv|json|log|tsv)$/i.test(file.name)

function saveArchiveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob.slice(0, blob.size, 'application/octet-stream'))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function MarkdownPreview({
  text,
  index,
  onFile
}: {
  text: string
  index: AttachmentIndex
  onFile: (file: AttachmentFile) => void
}) {
  const resolve = (href?: string) => {
    if (href?.startsWith('https://')) {
      try {
        const external = new URL(href)
        if (!external.username && !external.password) return { url: external.href }
      } catch {
        return {}
      }
    }
    try {
      const name = decodeURIComponent(href ?? '').replace(/^\.\//, '')
      return { file: index.files.find((file) => file.name === name) }
    } catch {
      return {}
    }
  }
  const link = (href: string | undefined, children: React.ReactNode) => {
    const target = resolve(href)
    if (target.url)
      return (
        <a href={target.url} target="_blank" rel="noreferrer">
          {children}
        </a>
      )
    const file = target.file
    return file ? (
      <button type="button" className={control} onClick={() => onFile(file)}>
        {children}
      </button>
    ) : (
      children
    )
  }
  return (
    <div className="prose prose-sm max-w-none break-words">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        urlTransform={(href) => {
          const target = resolve(href)
          return target.url || target.file ? href : ''
        }}
        components={{
          a: ({ href, children }) => link(href, children),
          img: ({ src, alt }) => link(typeof src === 'string' ? src : undefined, alt || 'Image')
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}

function AttachmentList({ source, onRemoved }: { source: Source; onRemoved?: () => void }) {
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState<AttachmentIndex | undefined>(
    'index' in source ? source.index : undefined
  )
  const [indexFailed, setIndexFailed] = useState(false)
  const [preview, setPreview] = useState<Preview>()
  const indexRequest = useRef<AbortController | null>(null)
  const previewRequest = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      indexRequest.current?.abort()
      previewRequest.current?.abort()
    },
    []
  )

  const refreshSource = async (source: CdnSource, signal: AbortSignal) => {
    const current = await discoverAttachments(source.extractedBaseUrl, signal, true)
    if (!current && !signal.aborted) onRemoved?.()
    return current
  }

  const requestIndex = async (refresh = false) => {
    if (!('base' in source) || indexRequest.current) return
    const controller = new AbortController()
    indexRequest.current = controller
    setIndexFailed(false)
    try {
      const current = refresh ? await refreshSource(source, controller.signal) : source
      if (!current) return
      const loaded = await loadAttachmentIndex(
        current.base,
        current.features,
        controller.signal,
        refresh
      )
      if (!controller.signal.aborted) setIndex(loaded)
    } catch {
      if (!controller.signal.aborted) setIndexFailed(true)
    } finally {
      indexRequest.current = null
    }
  }

  const download = (file: AttachmentFile) => {
    if ('base' in source) {
      const link = document.createElement('a')
      link.href = attachmentUrl(source.base, file.name)
      link.download = file.name
      link.click()
    } else saveArchiveFile(source.files[file.id], file.name)
  }

  const show = async (file: AttachmentFile) => {
    previewRequest.current?.abort()
    const controller = new AbortController()
    previewRequest.current = controller
    setPreview({ status: 'loading', file })
    let current = file
    try {
      let text: string
      if ('base' in source) {
        try {
          text = await previewAttachmentText(source.base, file, controller.signal)
        } catch (error) {
          if (!(error instanceof AttachmentMismatch)) throw error
          const latest = await refreshSource(source, controller.signal)
          if (!latest) return
          const updated = await loadAttachmentIndex(
            latest.base,
            latest.features,
            controller.signal,
            true
          )
          if (controller.signal.aborted) return
          setIndex(updated)
          if (updated.projectId !== index?.projectId || updated.sessionId !== index.sessionId)
            throw error
          const replacement = updated.files.find(({ id }) => id === file.id)
          if (!replacement || !canPreview(replacement)) throw error
          current = replacement
          text = await previewAttachmentText(source.base, current, controller.signal, true)
        }
      } else text = await source.files[file.id].text()
      if (!controller.signal.aborted) setPreview({ status: 'ready', file: current, text })
    } catch {
      if (!controller.signal.aborted) setPreview({ status: 'error', file: current })
    }
  }

  const fileRow = (file: AttachmentFile) => (
    <li key={file.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
      <span className="min-w-0 break-all">
        {file.name}
        {file.resource ? <span className="ml-2 text-[#575853]">· {file.resource.name}</span> : null}
        <span className="ml-2 whitespace-nowrap text-xs text-[#575853]">
          {formatByteSize(file.size)}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-3">
        {canPreview(file) ? (
          <button
            type="button"
            className={control}
            aria-label={`Preview ${file.name}`}
            onClick={() => void show(file)}
          >
            Preview
          </button>
        ) : null}
        {'base' in source ? (
          <a
            className={control}
            href={attachmentUrl(source.base, file.name)}
            download={file.name}
            aria-label={`Download ${file.name}`}
          >
            Download
          </a>
        ) : (
          <button
            type="button"
            className={control}
            onClick={() => download(file)}
            aria-label={`Download ${file.name}`}
          >
            Download
          </button>
        )}
      </span>
    </li>
  )
  return (
    <section
      aria-label="Research package attachments"
      className="mx-auto w-full max-w-4xl px-4 pt-5 md:px-6"
    >
      <div className="rounded-xl border border-[#dfdfda] bg-white/70">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          className="flex w-full items-center gap-2 rounded-xl p-4 text-left text-sm font-medium text-[#22231f] focus-visible:outline-2 focus-visible:outline-offset-2"
          onClick={() => {
            setOpen(!open)
            if (!open && !index && !indexFailed) void requestIndex()
          }}
        >
          <Paperclip className="size-4" aria-hidden="true" />
          Attachments
          <ChevronDown
            className={`ml-auto size-4 ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
        <div id={panelId} hidden={!open} className="border-t border-[#dfdfda] px-4 py-3 text-sm">
          {index ? (
            <>
              <ul className="divide-y divide-[#edede8]">
                {index.files
                  .filter(({ categoryId, resource }) => categoryId === null && !resource)
                  .map(fileRow)}
              </ul>
              {index.categories.map((category) => (
                <div key={category.id} className="mt-3">
                  <h3 className="font-semibold">{category.name}</h3>
                  <ul className="divide-y divide-[#edede8]">
                    {index.files
                      .filter(({ categoryId }) => categoryId === category.id)
                      .map(fileRow)}
                  </ul>
                </div>
              ))}
              {(['skill', 'connector', 'specialist'] as const).map((kind) => {
                const files = index.files.filter(({ resource }) => resource?.kind === kind)
                const references =
                  index.resourceReferences?.filter((ref) => ref.kind === kind) ?? []
                return files.length || references.length ? (
                  <div key={kind} className="mt-3">
                    <h3 className="font-semibold">{kinds[kind]}</h3>
                    <ul className="divide-y divide-[#edede8]">
                      {files.map(fileRow)}
                      {references.map((ref) => (
                        <li key={ref.id} className="break-words py-2">
                          {ref.name}{' '}
                          <span className="ml-2 text-xs text-[#575853]">Reference only</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null
              })}
              {preview ? (
                <div className="mt-3 rounded-lg border border-[#e7e7e2] bg-[#fafaf8] p-3">
                  <div className="mb-2 flex items-start justify-between gap-3">
                    <p className="min-w-0 break-all font-medium">{preview.file.name}</p>
                    <button
                      type="button"
                      className={control}
                      onClick={() => {
                        previewRequest.current?.abort()
                        setPreview(undefined)
                      }}
                    >
                      Close preview
                    </button>
                  </div>
                  {preview.status === 'loading' ? (
                    <p role="status">Loading preview…</p>
                  ) : preview.status === 'error' ? (
                    <p role="alert">
                      Could not verify or read this attachment. Try opening it again.
                    </p>
                  ) : /\.(md|markdown)$/i.test(preview.file.name) ? (
                    <MarkdownPreview
                      index={index}
                      text={preview.text}
                      onFile={(file) => {
                        if (canPreview(file)) void show(file)
                        else download(file)
                      }}
                    />
                  ) : (
                    <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs">
                      {preview.text}
                    </pre>
                  )}
                </div>
              ) : null}
            </>
          ) : indexFailed ? (
            <div role="alert">
              Could not load attachments.{' '}
              <button type="button" className={control} onClick={() => void requestIndex(true)}>
                Retry
              </button>
            </div>
          ) : open ? (
            <p role="status">Loading attachment list…</p>
          ) : null}
        </div>
      </div>
    </section>
  )
}

function ExtractedAttachments({ base }: { base: string }) {
  const [state, setState] = useState<CdnSource | 'error' | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    void attempt
    const controller = new AbortController()
    discoverAttachments(base, controller.signal).then(
      (source) => {
        if (!controller.signal.aborted) setState(source)
      },
      () => {
        if (!controller.signal.aborted) setState('error')
      }
    )
    return () => controller.abort()
  }, [base, attempt])
  if (state === 'error')
    return (
      <div className="mx-auto max-w-4xl px-4 pt-5 text-sm md:px-6" role="alert">
        Could not check for attachments.{' '}
        <button type="button" className={control} onClick={() => setAttempt((value) => value + 1)}>
          Retry
        </button>
      </div>
    )
  return state ? <AttachmentList source={state} onRemoved={() => setState(null)} /> : null
}

export function ReplayAttachments({ source }: { source: AttachmentSource }) {
  return 'index' in source ? (
    <AttachmentList source={source} />
  ) : (
    <ExtractedAttachments key={source.extractedBaseUrl} base={source.extractedBaseUrl} />
  )
}
