'use client'

import { ChevronDown, Paperclip } from 'lucide-react'
import dynamic from 'next/dynamic'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  AttachmentMismatch,
  attachmentUrl,
  downloadVerifiedAttachmentBlob,
  HTML_INTRODUCTION_DOWNLOAD_NOTICE,
  MAX_ATTACHMENT_PREVIEW_BYTES,
  MAX_HTML_INTRODUCTION_BYTES,
  noteReader,
  preflightAttachments,
  previewAttachmentBlob,
  previewAttachmentText,
  readHtmlIntroduction,
  refreshAttachmentIndex
} from '@/lib/science-package/attachment-download'
import {
  type AttachmentFile,
  type AttachmentIndex,
  type ReplayAttachments as AttachmentSource,
  isHtmlIntroduction
} from '@/lib/science-package/attachment-index'
import { formatByteSize } from './artifact-preview'
import { attachmentFolderLabel } from './attachment-presentation'
import { downloadFileBlob } from './file-download-link'
import { VerifiedAttachmentDownload } from './verified-attachment-download'

const AttachmentNote = dynamic(
  () => import('./attachment-note').then((module) => module.AttachmentNote),
  { ssr: false, loading: () => <p role="status">Loading preview…</p> }
)

const AttachmentHtmlPreview = dynamic(
  () => import('./attachment-html-preview').then((module) => module.AttachmentHtmlPreview),
  { ssr: false, loading: () => <p role="status">Loading preview…</p> }
)

type ArchiveSource = Extract<AttachmentSource, { index: AttachmentIndex }>
type ExtractedSource = Extract<AttachmentSource, { extractedBaseUrl: string }>
type Preflight = NonNullable<Awaited<ReturnType<typeof preflightAttachments>>>
type CdnSource = Preflight['source']
type Source = ArchiveSource | CdnSource
type Preview =
  | { status: 'loading'; file: AttachmentFile }
  | { status: 'error'; file: AttachmentFile }
  | { status: 'ready'; file: AttachmentFile; text: string }

const kinds = { skill: 'Skill', connector: 'Connector', specialist: 'Specialist' }
const control =
  'rounded text-sm font-medium text-[#484a43] underline decoration-[#a7a89e] underline-offset-4 hover:text-[#10110f] focus-visible:outline-2 focus-visible:outline-offset-2'

const canPreview = (file: AttachmentFile, index?: AttachmentIndex) => {
  if (file.resource) return false
  if (isHtmlIntroduction(file, index)) return file.size <= MAX_HTML_INTRODUCTION_BYTES
  return (
    file.size <= MAX_ATTACHMENT_PREVIEW_BYTES &&
    /\.(?:md|markdown|txt|csv|json|log|tsv)$/i.test(file.name)
  )
}

function AttachmentList({
  slug,
  source,
  initialIndex,
  onRemoved
}: {
  slug: string
  source: Source
  initialIndex: AttachmentIndex
  onRemoved?: () => void
}) {
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(initialIndex)
  const [preview, setPreview] = useState<Preview>()
  const previewRequest = useRef<AbortController | null>(null)
  useEffect(() => () => previewRequest.current?.abort(), [])

  const [directory, setDirectory] = useState('base' in source ? source.directory : undefined)
  const readNoteImage = useMemo(
    () =>
      'base' in source
        ? noteReader(source.base, directory?.packageSha256)
        : noteReader(source.files),
    [source, directory]
  )

  const download = (file: AttachmentFile) => {
    if ('base' in source) {
      const link = document.createElement('a')
      link.href = attachmentUrl(source.base, file)
      link.download = file.name
      link.click()
    } else downloadFileBlob(source.files[file.id], file.name)
  }

  const show = async (file: AttachmentFile) => {
    previewRequest.current?.abort()
    const controller = new AbortController()
    previewRequest.current = controller
    setPreview({ status: 'loading', file })
    let current = file
    const readText = async (
      source: CdnSource,
      file: AttachmentFile,
      index?: AttachmentIndex,
      refresh = false
    ) =>
      isHtmlIntroduction(file, index)
        ? readHtmlIntroduction(
            await previewAttachmentBlob(source.base, file, controller.signal, refresh),
            controller.signal
          )
        : previewAttachmentText(source.base, file, controller.signal, refresh)
    try {
      let text: string
      if ('base' in source) {
        try {
          text = await readText(source, file, index)
        } catch (error) {
          if (!(error instanceof AttachmentMismatch)) throw error
          const updated = await refreshAttachmentIndex(source, index, controller.signal)
          if (controller.signal.aborted) return
          if (!updated?.index) {
            onRemoved?.()
            return
          }
          setDirectory(updated.source.directory)
          setIndex(updated.index)
          const replacement = updated.index.files.find(({ id }) => id === file.id)
          if (!replacement) throw error
          current = replacement
          if (
            isHtmlIntroduction(current, updated.index) &&
            current.size > MAX_HTML_INTRODUCTION_BYTES
          ) {
            setPreview(undefined)
            return
          }
          if (!canPreview(current, updated.index)) throw error
          text = await readText(updated.source, current, updated.index, true)
        }
      } else {
        const blob = source.files[file.id]
        text = isHtmlIntroduction(file, index)
          ? await readHtmlIntroduction(blob, controller.signal)
          : await blob.text()
      }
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
        {isHtmlIntroduction(file, index) && file.size > MAX_HTML_INTRODUCTION_BYTES && (
          <span className="block text-xs text-[#575853]">{HTML_INTRODUCTION_DOWNLOAD_NOTICE}</span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-3">
        {canPreview(file, index) ? (
          <button
            type="button"
            className={control}
            aria-label={`Preview ${file.name}`}
            onClick={() => void show(file)}
          >
            Preview
          </button>
        ) : null}
        {isHtmlIntroduction(file, index) ? (
          <VerifiedAttachmentDownload
            key={file.sha256}
            name={file.name}
            label={`Download ${file.name}`}
            className={control}
            read={async (signal) =>
              'base' in source
                ? downloadVerifiedAttachmentBlob(source.base, file, signal)
                : source.files[file.id]
            }
          >
            Download
          </VerifiedAttachmentDownload>
        ) : 'base' in source ? (
          <a
            className={control}
            href={attachmentUrl(source.base, file)}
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
            if (open && preview && isHtmlIntroduction(preview.file, index)) {
              previewRequest.current?.abort()
              setPreview(undefined)
            }
            setOpen(!open)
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
          <ul className="divide-y divide-[#edede8]">
            {index.files
              .filter(({ categoryId, resource }) => categoryId === null && !resource)
              .map(fileRow)}
          </ul>
          {index.categories.map((category) => {
            const files = index.files.filter(({ categoryId }) => categoryId === category.id)
            return files.length ? (
              <div key={category.id} className="mt-3">
                <h3 className="font-semibold">
                  {attachmentFolderLabel(index.categories, category)}
                </h3>
                <ul className="divide-y divide-[#edede8]">{files.map(fileRow)}</ul>
              </div>
            ) : null
          })}
          {(['skill', 'connector', 'specialist'] as const).map((kind) => {
            const files = index.files.filter(({ resource }) => resource?.kind === kind)
            const references = index.resourceReferences?.filter((ref) => ref.kind === kind) ?? []
            return files.length || references.length ? (
              <div key={kind} className="mt-3">
                <h3 className="font-semibold">{kinds[kind]}</h3>
                <ul className="divide-y divide-[#edede8]">
                  {files.map(fileRow)}
                  {references.map((ref) => (
                    <li key={ref.id} className="break-words py-2">
                      {ref.name} <span className="ml-2 text-xs text-[#575853]">Reference only</span>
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
                <p role="alert">Could not verify or read this attachment. Try opening it again.</p>
              ) : isHtmlIntroduction(preview.file, index) ? (
                <AttachmentHtmlPreview
                  key={`${preview.file.id}:${preview.file.sha256}`}
                  file={preview.file}
                  index={index}
                  slug={slug}
                  text={preview.text}
                  readImage={readNoteImage}
                />
              ) : /\.(md|markdown)$/i.test(preview.file.name) ? (
                <AttachmentNote
                  fileId={preview.file.id}
                  index={index}
                  slug={slug}
                  text={preview.text}
                  readImage={readNoteImage}
                />
              ) : (
                <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs">
                  {preview.text}
                </pre>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}

function ExtractedAttachments({ slug, source }: { slug: string; source: ExtractedSource }) {
  const [state, setState] = useState<Preflight | null>()
  const { extractedBaseUrl, identity, packageSha256 } = source
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void preflightAttachments(extractedBaseUrl, signal, identity, packageSha256).then((result) => {
      if (!signal.aborted) setState(result)
    })
    return () => controller.abort()
  }, [extractedBaseUrl, identity, packageSha256])
  return (
    <div
      className="contents"
      data-attachment-check={state ? 'available' : state === undefined ? 'pending' : 'unavailable'}
    >
      {state ? (
        <AttachmentList
          slug={slug}
          source={state.source}
          initialIndex={state.index}
          onRemoved={() => setState(null)}
        />
      ) : null}
    </div>
  )
}

export function ReplayAttachments({ slug, source }: { slug: string; source: AttachmentSource }) {
  return 'index' in source ? (
    <AttachmentList slug={slug} source={source} initialIndex={source.index} />
  ) : (
    <ExtractedAttachments
      key={JSON.stringify([
        source.extractedBaseUrl,
        source.packageSha256,
        source.identity.projectId,
        source.identity.sessionId
      ])}
      slug={slug}
      source={source}
    />
  )
}
