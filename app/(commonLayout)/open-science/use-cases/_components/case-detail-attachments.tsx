'use client'

import { ArrowLeft, ArrowRight, ChevronDown, Download, FileText, Paperclip, X } from 'lucide-react'
import dynamic from 'next/dynamic'
import { Toolbar } from 'radix-ui'
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { Button } from '@/components/ui/button'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  AttachmentMismatch,
  assertSameAttachmentSession,
  attachmentUrl,
  checkAttachmentDiscovery,
  downloadAttachmentArchive,
  downloadVerifiedAttachmentBlob,
  HTML_INTRODUCTION_DOWNLOAD_NOTICE,
  loadAttachmentIndex,
  MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES,
  MAX_ATTACHMENT_PREVIEW_BYTES,
  MAX_HTML_INTRODUCTION_BYTES,
  previewAttachmentBlob,
  readHtmlIntroduction,
  readNoteResource,
  refreshAttachmentIndex
} from '@/lib/science-package/attachment-download'
import {
  type AttachmentFile,
  type AttachmentIndex,
  isHtmlIntroduction,
  type ReplayAttachments
} from '@/lib/science-package/attachment-index'
import type { UseCasePackage } from '@/lib/use-case-types'
import { formatByteSize } from './artifact-preview'
import { attachmentFolderLabel, attachmentNote } from './attachment-presentation'
import { attachmentRasterMimeType } from './attachment-raster'
import styles from './case-detail-attachments.module.css'
import { extensionOf, type PreviewKind, previewKindFor } from './preview-kind'
import { ResizableAttachmentList } from './resizable-attachment-list'
import { VerifiedAttachmentDownload } from './verified-attachment-download'

const PreviewLoading = () => <p role="status">Loading preview…</p>

const AttachmentNote = dynamic(
  () => import('./attachment-note').then((module) => module.AttachmentNote),
  { ssr: false, loading: PreviewLoading }
)
const AttachmentHtmlPreview = dynamic(
  () => import('./attachment-html-preview').then((module) => module.AttachmentHtmlPreview),
  { ssr: false, loading: PreviewLoading }
)
const FileTextContent = dynamic(
  () => import('./file-preview').then((module) => module.FileTextContent),
  { ssr: false, loading: PreviewLoading }
)
const FileImageContent = dynamic(
  () => import('./file-preview').then((module) => module.FileImageContent),
  { ssr: false, loading: PreviewLoading }
)

type Discovery = Awaited<ReturnType<typeof checkAttachmentDiscovery>>
type ExtractedSource = Exclude<Discovery, 'missing' | null>
type ArchiveListing = Extract<ReplayAttachments, { index: AttachmentIndex }>
type ExtractedListing = { source: ExtractedSource; index: AttachmentIndex }
type Listing = ExtractedListing | ArchiveListing

type Panel =
  | { status: 'list-loading' | 'empty' }
  | { status: 'list-error' | 'archive-loading'; file?: AttachmentFile }
  | { status: 'archive-error'; message: string; file?: AttachmentFile }
  | { status: 'file-loading' | 'file-error' | 'download-only'; file: AttachmentFile }
  | { status: 'text'; file: AttachmentFile; blob: Blob; kind: AttachmentTextKind; text: string }
  | { status: 'image'; file: AttachmentFile; blob: Blob; mimeType: string }
  | { status: 'image-error'; file: AttachmentFile; blob: Blob }

type AttachmentTextKind = Exclude<PreviewKind, 'image' | 'pdf'> | 'html'
type AttachmentPreview = { kind: AttachmentTextKind } | { kind: 'image'; mimeType: string }

const resourceKinds = { skill: 'Skills', connector: 'Connectors', specialist: 'Specialists' }
const resourceType = { skill: 'Skill', connector: 'Connector', specialist: 'Specialist' }

function previewFor(file: AttachmentFile, index?: AttachmentIndex): AttachmentPreview | undefined {
  if (file.resource) return
  // The preview classifier also accepts URL paths. Encode the raw index filename first.
  const name = encodeURIComponent(file.name)
  const extension = extensionOf(name)
  const mimeType = attachmentRasterMimeType(file.name)
  if (typeof mimeType === 'string')
    return file.size <= MAX_ATTACHMENT_IMAGE_PREVIEW_BYTES ? { kind: 'image', mimeType } : undefined

  if (isHtmlIntroduction(file, index))
    return file.size <= MAX_HTML_INTRODUCTION_BYTES ? { kind: 'html' } : undefined
  if (file.size > MAX_ATTACHMENT_PREVIEW_BYTES) return
  const kind =
    extension === 'tsv' ? 'text' : (previewKindFor(name) ?? previewKindFor(name, file.mimeType))
  if (kind && kind !== 'image' && kind !== 'pdf') return { kind }
}

const defaultFile = (index: AttachmentIndex) =>
  attachmentNote(index) ?? index.files.find((file) => previewFor(file))

const graphemes =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : undefined

function AttachmentFileName({ name }: { name: string }) {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const extension = name.slice(stem.length)
  const letters = graphemes
    ? Array.from(graphemes.segment(stem), ({ segment }) => segment)
    : Array.from(stem)
  const split = Math.max(Math.ceil(letters.length / 2), letters.length - 4)
  return (
    <span className={styles.fileName}>
      <span className={styles.filePrefix}>{letters.slice(0, split).join('')}</span>
      <span className={styles.fileEnding}>
        {letters.slice(split).join('')}
        {extension}
      </span>
    </span>
  )
}

function AttachmentImage({
  panel,
  onError
}: {
  panel: Extract<Panel, { status: 'image' }>
  onError: () => void
}) {
  const { blob, mimeType, file } = panel
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const url = URL.createObjectURL(blob.slice(0, blob.size, mimeType))
    setUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [blob, mimeType])
  if (!url) return <p role="status">Loading preview…</p>
  return <FileImageContent file={{ name: file.name, mimeType, url }} fitOnOpen onError={onError} />
}

function AttachmentDownload({ name, source }: { name: string; source: Blob | string }) {
  const [blobUrl, setBlobUrl] = useState<string>()
  useEffect(() => {
    if (typeof source === 'string') return
    const url = URL.createObjectURL(source.slice(0, source.size, 'application/octet-stream'))
    setBlobUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [source])
  const href = typeof source === 'string' ? source : blobUrl
  if (!href) return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button asChild variant="ghost" size="icon-sm">
          <a href={href} download={name} aria-label={`Download ${name}`}>
            <Download aria-hidden="true" />
          </a>
        </Button>
      </TooltipTrigger>
      <TooltipContent sideOffset={4}>Download</TooltipContent>
    </Tooltip>
  )
}

const desktopQuery = '(min-width: 64rem)'
const isDesktop = () => window.matchMedia(desktopQuery).matches
const serverDesktop = () => false
const subscribeDesktop = (notify: () => void) => {
  const query = window.matchMedia(desktopQuery)
  query.addEventListener('change', notify)
  return () => query.removeEventListener('change', notify)
}

function DetailAttachmentPanel({
  slug,
  packageInfo,
  extractedBaseUrl,
  children
}: {
  slug: string
  packageInfo: UseCasePackage
  extractedBaseUrl?: string
  children: ReactNode
}) {
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop, serverDesktop)
  const listId = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const previewHeading = useRef<HTMLHeadingElement>(null)
  const request = useRef<AbortController | null>(null)
  const acceptedIndex = useRef<AttachmentIndex>(undefined)
  const initialListing = useRef<ExtractedListing>(undefined)
  const [discovery, setDiscovery] = useState<Discovery | 'error' | undefined>(
    extractedBaseUrl ? undefined : 'missing'
  )
  const [expanded, setExpanded] = useState(false)
  const [listing, setListing] = useState<Listing>()
  const [history, setHistory] = useState<{ ids: string[]; position: number }>({
    ids: [],
    position: -1
  })
  const [panel, setPanel] = useState<Panel>()
  const file = panel && 'file' in panel ? panel.file : undefined
  const readNoteImage = useCallback(
    async (file: AttachmentFile | string, signal: AbortSignal) => {
      if (!listing) throw new Error('Missing package attachments.')
      return readNoteResource(
        'source' in listing ? listing.source.base : listing.files,
        file,
        signal
      )
    },
    [listing]
  )

  useEffect(() => {
    if (!extractedBaseUrl) return
    const controller = new AbortController()
    const { signal } = controller
    void (async () => {
      let source: Discovery | 'error' = 'error'
      try {
        source = await checkAttachmentDiscovery(extractedBaseUrl, signal)
        if (source && source !== 'missing') {
          const index = await loadAttachmentIndex(source, signal)
          signal.throwIfAborted()
          if (index) initialListing.current = { source, index }
          else source = null
        }
      } catch {
        if (!signal.aborted) setPanel({ status: 'list-error' })
      }
      if (!signal.aborted) setDiscovery(source)
    })()
    return () => controller.abort()
  }, [extractedBaseUrl])

  useEffect(() => () => request.current?.abort(), [])

  const beginRequest = () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    return controller.signal
  }

  const readFile = async (
    initialListing: Listing,
    initialFile: AttachmentFile,
    signal: AbortSignal,
    retry = false
  ) => {
    let currentListing = initialListing
    let currentFile = initialFile
    setPanel({ status: 'file-loading', file: currentFile })

    const read = async (refresh: boolean) => {
      signal.throwIfAborted()
      const preview = previewFor(currentFile, currentListing.index)
      if (!preview) {
        setPanel({ status: 'download-only', file: currentFile })
        return
      }
      const blob =
        'source' in currentListing
          ? await previewAttachmentBlob(currentListing.source.base, currentFile, signal, refresh)
          : currentListing.files[currentFile.id]
      signal.throwIfAborted()
      if (preview.kind === 'image') {
        setPanel({ status: 'image', file: currentFile, blob, mimeType: preview.mimeType })
      } else {
        const text =
          preview.kind === 'html' ? await readHtmlIntroduction(blob, signal) : await blob.text()
        signal.throwIfAborted()
        setPanel({ status: 'text', file: currentFile, blob, kind: preview.kind, text })
      }
    }

    const refreshIndex = async () => {
      if (!('source' in currentListing)) return true
      let refreshed: Awaited<ReturnType<typeof refreshAttachmentIndex>>
      try {
        refreshed = await refreshAttachmentIndex(
          currentListing.source,
          acceptedIndex.current,
          signal
        )
        signal.throwIfAborted()
      } catch {
        if (!signal.aborted) {
          setListing(undefined)
          setPanel({ status: 'list-error', file: currentFile })
        }
        return false
      }
      if (!refreshed) {
        setDiscovery(null)
        setListing(undefined)
        setPanel({ status: 'empty' })
        return false
      }
      if (!refreshed.index) {
        hideEmptyListing()
        return false
      }
      currentListing = { source: refreshed.source, index: refreshed.index }
      acceptedIndex.current = refreshed.index
      setDiscovery(refreshed.source)
      setListing(currentListing)
      // A file can be renamed during a refresh. The same filename can also be reused by a new ID.
      const replacement = refreshed.index.files.find(({ id }) => id === currentFile.id)
      if (!replacement) {
        setPanel({ status: 'file-error', file: currentFile })
        return false
      }
      currentFile = replacement
      return true
    }

    try {
      if (retry && !(await refreshIndex())) return
      try {
        await read(retry)
      } catch (error) {
        if (retry || !(error instanceof AttachmentMismatch) || !('source' in currentListing))
          throw error
        if (await refreshIndex()) await read(true)
      }
    } catch {
      if (!signal.aborted) setPanel({ status: 'file-error', file: currentFile })
    }
  }

  const remember = (id: string) => {
    setHistory((current) => {
      if (current.ids[current.position] === id) return current
      const ids = [...current.ids.slice(0, current.position + 1), id]
      return { ids, position: ids.length - 1 }
    })
  }

  const hideEmptyListing = () => {
    setDiscovery(null)
    setListing(undefined)
    setPanel(undefined)
    setHistory({ ids: [], position: -1 })
    setExpanded(false)
  }

  const showListing = async (
    next: Listing,
    signal: AbortSignal,
    previousSelection?: AttachmentFile
  ) => {
    assertSameAttachmentSession(next.index, acceptedIndex.current)
    acceptedIndex.current = next.index
    setListing(next)
    const selected = previousSelection
      ? next.index.files.find(({ id }) => id === previousSelection.id)
      : defaultFile(next.index)
    if (selected) {
      remember(selected.id)
      await readFile(next, selected, signal)
    } else {
      setPanel(previousSelection ? { status: 'file-error', file: previousSelection } : undefined)
    }
  }

  const loadList = async (refresh = false) => {
    if (!extractedBaseUrl) return
    if (refresh) previewHeading.current?.focus({ preventScroll: true })
    const signal = beginRequest()
    setListing(undefined)
    setPanel({ status: 'list-loading' })
    try {
      const initial = initialListing.current
      initialListing.current = undefined
      if (!refresh && initial) {
        await showListing(initial, signal)
        return
      }
      const source =
        refresh || !discovery || discovery === 'error' || discovery === 'missing'
          ? await checkAttachmentDiscovery(extractedBaseUrl, signal, refresh)
          : discovery
      signal.throwIfAborted()
      if (source && typeof source !== 'string' && discovery && typeof discovery !== 'string')
        assertSameAttachmentSession(source.identity, discovery.identity)
      setDiscovery(source)
      if (!source || source === 'missing') {
        setPanel(source === 'missing' ? { status: 'list-error', file } : { status: 'empty' })
        return
      }
      const index = await loadAttachmentIndex(source, signal, refresh)
      signal.throwIfAborted()
      if (index) await showListing({ source, index }, signal, file)
      else hideEmptyListing()
    } catch {
      if (!signal.aborted) setPanel({ status: 'list-error', file })
    }
  }

  const checkArchive = async () => {
    previewHeading.current?.focus({ preventScroll: true })
    const signal = beginRequest()
    setPanel({ status: 'archive-loading', file })
    try {
      const { attachments, identity } = await downloadAttachmentArchive(packageInfo, signal)
      signal.throwIfAborted()
      if (identity) {
        if (discovery && typeof discovery !== 'string')
          assertSameAttachmentSession(identity, discovery.identity)
        assertSameAttachmentSession(identity, acceptedIndex.current)
      }
      if (attachments) {
        await showListing(attachments, signal, file)
      } else if (identity) {
        hideEmptyListing()
      } else {
        if (acceptedIndex.current || (discovery && typeof discovery !== 'string'))
          throw new Error('The verified package has no attachment index.')
        setDiscovery(null)
        setListing(undefined)
        setPanel({ status: 'empty' })
      }
    } catch (error) {
      if (!signal.aborted)
        setPanel({
          status: 'archive-error',
          file,
          message: error instanceof Error ? error.message : 'The package could not be read.'
        })
    }
  }

  const close = () => {
    request.current?.abort()
    setHistory({ ids: [], position: -1 })
    setExpanded(false)
    setListing(undefined)
    setPanel(undefined)
    toggle.current?.focus()
  }

  const onEscape = (event: KeyboardEvent) => {
    if (!expanded || event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    close()
  }

  const select = (file: AttachmentFile, moveFocus = false) => {
    if (!listing) return
    if (moveFocus || window.matchMedia('(width < 64rem)').matches) previewHeading.current?.focus()
    else previewHeading.current?.scrollIntoView({ block: 'nearest' })
    remember(file.id)
    void readFile(listing, file, beginRequest())
  }

  const fileRow = (attachment: AttachmentFile) => (
    <li key={attachment.id}>
      <button
        type="button"
        className={styles.file}
        title={attachment.name}
        aria-label={attachment.name}
        aria-description={[formatByteSize(attachment.size), attachment.resource?.name]
          .filter(Boolean)
          .join(' · ')}
        aria-pressed={file?.id === attachment.id}
        onClick={(event) => select(attachment, event.detail === 0)}
      >
        <FileText size={16} aria-hidden="true" />
        <span className={styles.fileDetails}>
          <AttachmentFileName name={attachment.name} />
          <small>
            {formatByteSize(attachment.size)}
            {attachment.resource && ` · ${attachment.resource.name}`}
          </small>
        </span>
      </button>
    </li>
  )

  const filesById = new Map(listing?.index.files.map((entry) => [entry.id, entry]))
  const currentFile = file && filesById.get(file.id)
  const historyTarget = (step: -1 | 1) => {
    for (let i = history.position + step; i >= 0 && i < history.ids.length; i += step) {
      const target = filesById.get(history.ids[i])
      if (target && target.id !== file?.id) return { file: target, position: i }
    }
  }
  const navigate = (target: ReturnType<typeof historyTarget>) => {
    if (!listing || !target) return
    setHistory({ ids: history.ids, position: target.position })
    void readFile(listing, target.file, beginRequest())
  }
  const back = historyTarget(-1)
  const forward = historyTarget(1)
  let downloadSource: Blob | string | undefined
  if (currentFile && listing && panel) {
    if ('blob' in panel) downloadSource = panel.blob
    else if (panel.status === 'download-only' && !isHtmlIntroduction(currentFile, listing.index))
      downloadSource =
        'source' in listing
          ? attachmentUrl(listing.source.base, currentFile)
          : listing.files[currentFile.id]
  }

  const archiveControl = (
    <button type="button" className={styles.control} onClick={() => void checkArchive()}>
      Check the full package
    </button>
  )
  const retryList = extractedBaseUrl ? (
    <button type="button" className={styles.control} onClick={() => void loadList(true)}>
      Retry
    </button>
  ) : null

  const renderPreview = () => {
    if (!panel)
      return (
        <p>
          {listing?.index.files.length === 0 && listing.index.resourceReferences?.length
            ? 'This package lists reference-only resources.'
            : 'Select a file to preview or download.'}
        </p>
      )
    switch (panel.status) {
      case 'list-loading':
        return <p role="status">Loading attachment list…</p>
      case 'archive-loading':
        return <p role="status">Downloading and verifying the session package…</p>
      case 'empty':
        return <p role="status">This case has no attachments.</p>
      case 'list-error':
        return (
          <>
            <p role="alert">
              {discovery === 'error'
                ? 'Could not check for attachments.'
                : 'Could not load the attachment list.'}
            </p>
            <div className={styles.actions}>
              {retryList}
              {archiveControl}
            </div>
            <p className={styles.hint}>
              Checking the full package downloads and verifies the archive.
            </p>
          </>
        )
      case 'archive-error':
        return (
          <>
            <p role="alert">Could not check the full package. {panel.message}</p>
            <div className={styles.actions}>
              {retryList}
              {archiveControl}
            </div>
          </>
        )
      case 'file-loading':
        return <p role="status">Loading preview…</p>
      case 'file-error':
        return (
          <>
            <p role="alert">
              {currentFile
                ? 'Could not verify or read this attachment.'
                : 'This attachment is no longer listed. Select another item.'}
            </p>
            <div className={styles.actions}>
              {listing && currentFile ? (
                <button
                  type="button"
                  className={styles.control}
                  onClick={() => {
                    previewHeading.current?.focus({ preventScroll: true })
                    void readFile(listing, panel.file, beginRequest(), true)
                  }}
                >
                  Retry
                </button>
              ) : null}
              {listing && 'source' in listing ? archiveControl : null}
            </div>
          </>
        )
      case 'download-only':
        if (listing && isHtmlIntroduction(panel.file, listing.index))
          return (
            <>
              <p>{HTML_INTRODUCTION_DOWNLOAD_NOTICE}</p>
              <VerifiedAttachmentDownload
                key={panel.file.sha256}
                name={panel.file.name}
                className={styles.control}
                label={`Download ${panel.file.name}`}
                read={async (signal) =>
                  'source' in listing
                    ? downloadVerifiedAttachmentBlob(listing.source.base, panel.file, signal)
                    : listing.files[panel.file.id]
                }
              >
                Download
              </VerifiedAttachmentDownload>
            </>
          )
        return <p>This file cannot be previewed here. Download it to view it.</p>
      case 'image-error':
        return <p role="alert">This image could not be displayed. Download it to view it.</p>
      case 'image':
        return (
          <AttachmentImage
            key={`${panel.file.id}:${panel.file.sha256}`}
            panel={panel}
            onError={() =>
              setPanel((current) =>
                current === panel
                  ? { status: 'image-error', file: panel.file, blob: panel.blob }
                  : current
              )
            }
          />
        )
      case 'text':
        if (panel.kind === 'html')
          return listing ? (
            <AttachmentHtmlPreview
              key={`${panel.file.id}:${panel.file.sha256}`}
              file={panel.file}
              index={listing.index}
              slug={slug}
              text={panel.text}
              readImage={readNoteImage}
            />
          ) : null
        return panel.kind === 'markdown' ? (
          listing ? (
            <div className={styles.markdown}>
              <AttachmentNote
                fileId={panel.file.id}
                index={listing.index}
                slug={slug}
                text={panel.text}
                readImage={readNoteImage}
              />
            </div>
          ) : null
        ) : (
          <FileTextContent kind={panel.kind} name={panel.file.name} text={panel.text} />
        )
    }
  }

  const index = listing?.index
  const note = index && attachmentNote(index)
  const uncategorized = index?.files.filter(
    (file) => file.id !== note?.id && file.categoryId === null && !file.resource
  )

  const banner = (discovery || expanded) && (
    <section
      aria-label="Session package attachments"
      className={styles.banner}
      data-case-detail-attachment-list=""
      data-attachment-expanded={expanded}
      onKeyDown={onEscape}
    >
      <button
        type="button"
        ref={toggle}
        className={styles.toggle}
        data-case-detail-attachment-toggle=""
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => {
          if (expanded) {
            close()
            return
          }
          setExpanded(true)
          if (typeof discovery === 'string') setPanel({ status: 'list-error' })
          else if (panel?.status !== 'list-error') void loadList()
        }}
      >
        <Paperclip className={styles.clip} size={17} aria-hidden="true" />
        Session package attachments
        <ChevronDown className={styles.chevron} size={16} aria-hidden="true" />
      </button>
      <div id={listId} hidden={!expanded}>
        {expanded && index ? (
          <ResizableAttachmentList>
            {note ? <ul className={styles.note}>{fileRow(note)}</ul> : null}
            {uncategorized?.length ? (
              <div className={styles.group}>
                <h3>Files</h3>
                <ul>{uncategorized.map(fileRow)}</ul>
              </div>
            ) : null}
            {index.categories.map((category) => {
              const files = index.files.filter(({ categoryId }) => category.id === categoryId)
              return files.length ? (
                <div className={styles.group} key={category.id}>
                  <h3>{attachmentFolderLabel(index.categories, category)}</h3>
                  <ul>{files.map(fileRow)}</ul>
                </div>
              ) : null
            })}
            {(['skill', 'connector', 'specialist'] as const).map((kind) => {
              const files = index.files.filter(({ resource }) => resource?.kind === kind)
              const references = index.resourceReferences?.filter((ref) => ref.kind === kind) ?? []
              return files.length || references.length ? (
                <div className={styles.group} key={kind}>
                  <h3>{resourceKinds[kind]}</h3>
                  <ul>
                    {files.map(fileRow)}
                    {references.map((ref) => (
                      <li key={ref.id} className={styles.reference}>
                        {ref.name}
                        <small>{resourceType[kind]} · Reference only</small>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null
            })}
          </ResizableAttachmentList>
        ) : null}
      </div>
    </section>
  )
  const preview = expanded && (
    <section
      aria-label="Attachment preview"
      className={`${styles.preview} osp-session`}
      data-case-detail-attachment-preview=""
      onKeyDown={onEscape}
    >
      <header className={styles.previewHeader}>
        <h2 ref={previewHeading} tabIndex={-1}>
          {currentFile?.name ?? 'File preview'}
          {currentFile ? <small>{formatByteSize(currentFile.size)}</small> : null}
        </h2>
        <div className={styles.actions}>
          <TooltipProvider delayDuration={250}>
            {downloadSource && currentFile ? (
              <AttachmentDownload
                key={`${currentFile.id}:${currentFile.sha256}:${typeof downloadSource}`}
                name={currentFile.name}
                source={downloadSource}
              />
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Close attachment preview"
                  onClick={close}
                >
                  <X aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent sideOffset={4}>Close preview</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </header>
      {listing && listing.index.files.length > 0 && (
        <TooltipProvider delayDuration={250}>
          <Toolbar.Root aria-label="Attachment history" className={styles.historyToolbar}>
            {(
              [
                ['Back', ArrowLeft, back],
                ['Forward', ArrowRight, forward]
              ] as const
            ).map(([label, Icon, target]) => (
              <Tooltip key={label}>
                <TooltipTrigger asChild>
                  <span className={styles.historyAction}>
                    <Toolbar.Button asChild disabled={!target} onClick={() => navigate(target)}>
                      <Button aria-label={label} variant="ghost" size="icon-sm">
                        <Icon aria-hidden="true" />
                      </Button>
                    </Toolbar.Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={4}>
                  {label}
                </TooltipContent>
              </Tooltip>
            ))}
          </Toolbar.Root>
        </TooltipProvider>
      )}
      <div className={styles.previewBody}>{renderPreview()}</div>
    </section>
  )
  const split = expanded && desktop
  // Keep the document as the left column's scroll container, so the right column
  // can stick to the site header for the full length of the article.
  return (
    <ResizablePanelGroup orientation="horizontal" style={{ height: 'auto', overflow: 'visible' }}>
      <ResizablePanel
        id="case-details"
        defaultSize={split ? '60%' : '100%'}
        minSize="25%"
        style={{ overflow: 'visible' }}
      >
        {banner}
        {desktop ? null : preview}
        {children}
      </ResizablePanel>
      {split && (
        <ResizableHandle
          withHandle
          aria-label="Resize attachment preview"
          className={styles.divider}
        />
      )}
      {split && (
        <ResizablePanel
          id="case-preview"
          data-case-preview-column=""
          defaultSize="40%"
          minSize="30%"
          style={{ overflow: 'visible' }}
        >
          {preview}
        </ResizablePanel>
      )}
    </ResizablePanelGroup>
  )
}

export function CaseDetailAttachments({
  slug,
  packageInfo,
  extractedBaseUrl = packageInfo.extractedBaseUrl,
  children
}: {
  slug: string
  packageInfo: UseCasePackage
  extractedBaseUrl?: string
  children: ReactNode
}) {
  return (
    <DetailAttachmentPanel
      key={JSON.stringify([
        extractedBaseUrl,
        packageInfo.url,
        packageInfo.importUrl,
        packageInfo.sha256,
        packageInfo.sizeBytes
      ])}
      slug={slug}
      packageInfo={packageInfo}
      extractedBaseUrl={extractedBaseUrl}
    >
      {children}
    </DetailAttachmentPanel>
  )
}
