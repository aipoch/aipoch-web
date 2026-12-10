'use client'

import Panzoom, { type PanzoomObject } from '@panzoom/panzoom'
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  LoaderCircle,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'motion/react'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { waitForBrowserMock } from '@/mocks/ready'
import { fetchFullText, fetchTextWithLimit, formatByteSize } from './artifact-preview'
import { AssetImage } from './asset-image'
import { CodeHighlightContent } from './code-highlight'
import { ExtensionPreservingFileName } from './extension-preserving-file-name'
import { FileDownloadLink } from './file-download-link'
import type { PreviewFile, PreviewKind } from './preview-kind'
import { canOpenInNewTab, extensionOf, previewKindFor } from './preview-kind'
import { SessionMarkdown } from './session-markdown'

// Re-exported so existing consumers keep one import site; the definitions live
// in preview-kind.ts (dependency-free, shared with artifact-preview.ts).
export type { PreviewFile, PreviewKind } from './preview-kind'
export { canOpenInNewTab, previewKindFor } from './preview-kind'

const isTextKind = (kind: PreviewKind | null): kind is 'markdown' | 'json' | 'csv' | 'text' =>
  kind === 'markdown' || kind === 'json' || kind === 'csv' || kind === 'text'

const CSV_PREVIEW_ROWS = 100
const CSV_PREVIEW_COLUMNS = 24

export interface CsvPreviewModel {
  /** Visible header labels (first row), capped at CSV_PREVIEW_COLUMNS. */
  headers: string[]
  /** Visible body rows, capped at CSV_PREVIEW_ROWS. */
  rows: string[][]
  rowCount: number
  columnCount: number
  hiddenColumnCount: number
  /** False when the row cap hid the tail, so the total is unknown. */
  totalKnown: boolean
}

// Scan every nonempty row for the totals while retaining only the displayed cells.
export const buildCsvPreviewModel = (text: string): CsvPreviewModel | undefined => {
  const rows: string[][] = []
  let previewRow: string[] | undefined = []
  let field = ''
  let inQuotes = false
  let rowHasValue = false
  let rowWidth = 0
  let nonemptyRows = 0
  let columnCount = 0

  const append = (char: string) => {
    rowHasValue = true
    if (previewRow && rowWidth < CSV_PREVIEW_COLUMNS) field += char
  }
  const finishField = () => {
    if (previewRow && rowWidth < CSV_PREVIEW_COLUMNS) previewRow.push(field)
    rowWidth++
    field = ''
  }
  const finishRow = () => {
    finishField()
    if (rowHasValue) {
      nonemptyRows++
      columnCount = Math.max(columnCount, rowWidth)
      if (previewRow) {
        rows.push(previewRow)
        previewRow = rows.length <= CSV_PREVIEW_ROWS ? [] : undefined
      }
    } else if (previewRow) {
      previewRow.length = 0
    }
    rowWidth = 0
    rowHasValue = false
  }

  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '"') {
      if (inQuotes && text[index + 1] === '"') {
        append('"')
        index++
      } else {
        inQuotes = !inQuotes
      }
    } else if (!inQuotes && char === ',') {
      finishField()
    } else if (!inQuotes && (char === '\n' || char === '\r')) {
      if (char === '\r' && text[index + 1] === '\n') index++
      finishRow()
    } else {
      append(char)
    }
  }
  finishRow()

  const [header, ...body] = rows
  if (!header) return undefined
  const rowCount = nonemptyRows - 1
  const visibleColumnCount = Math.min(columnCount, CSV_PREVIEW_COLUMNS)
  return {
    headers: Array.from({ length: visibleColumnCount }, (_, index) => header[index] ?? ''),
    rows: body,
    rowCount,
    columnCount,
    hiddenColumnCount: columnCount - visibleColumnCount,
    totalKnown: rowCount <= CSV_PREVIEW_ROWS
  }
}

const CsvPreview = ({ text }: { text: string }) => {
  const model = buildCsvPreviewModel(text)
  if (!model) return <pre className="whitespace-pre-wrap break-words text-xs">{text}</pre>
  return (
    <div className="flex max-h-[60vh] flex-col overflow-hidden rounded-md border border-border-200">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border-200 bg-bg-000 px-3 py-2 text-[12px] text-text-300">
        {model.totalKnown ? (
          <span>
            {model.rowCount} rows · {model.columnCount} columns
          </span>
        ) : (
          <span />
        )}
        <span className="shrink-0">
          Showing {model.rows.length} rows · {model.headers.length} columns
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-max border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-20 w-12 border-b border-r border-border-200 bg-bg-100 px-3 py-2 text-right font-mono font-medium text-text-300">
                #
              </th>
              {model.headers.map((cell, index) => (
                <th
                  key={`h-${index}`}
                  className="sticky top-0 max-w-[180px] border-b border-border-200 bg-bg-100 px-3 py-2 text-left font-medium text-text-100"
                >
                  <span className="block truncate" title={cell || `Column ${index + 1}`}>
                    {cell || `Column ${index + 1}`}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {model.rows.map((cells, rowIndex) => (
              <tr key={`r-${rowIndex}`}>
                <td className="sticky left-0 w-12 border-b border-r border-border-200/50 bg-bg-000 px-3 py-1.5 text-right font-mono text-text-300">
                  {rowIndex + 1}
                </td>
                {model.headers.map((_, cellIndex) => (
                  <td
                    key={`c-${cellIndex}`}
                    className="max-w-[180px] border-b border-border-200/50 px-3 py-1.5 align-top text-text-000"
                  >
                    <span className="block truncate" title={cells[cellIndex] ?? ''}>
                      {cells[cellIndex] ?? ''}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="shrink-0 border-t border-border-200 bg-bg-000 px-3 py-2 text-[11px] text-text-300">
        <p>First row is used as column headers.</p>
        {model.hiddenColumnCount > 0 ? (
          <p>
            {model.hiddenColumnCount} more {model.hiddenColumnCount === 1 ? 'column' : 'columns'}{' '}
            hidden in this preview.
          </p>
        ) : null}
      </div>
    </div>
  )
}

// Shiki language for text/code previews, by file extension (json is handled by kind).
const PREVIEW_LANGUAGE_BY_EXT: Record<string, string> = {
  py: 'python',
  js: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  r: 'r',
  sh: 'bash',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  xml: 'xml'
}

// JSON keeps its original formatting (no stringify reflow); both JSON and
// text/code previews get Shiki highlighting and line numbers, like the app.
export const FileTextContent = ({
  kind,
  name,
  text
}: {
  kind: PreviewKind
  name: string
  text: string
}) => {
  if (kind === 'markdown') return <SessionMarkdown content={text} />
  if (kind === 'csv') return <CsvPreview text={text} />
  const language = kind === 'json' ? 'json' : PREVIEW_LANGUAGE_BY_EXT[extensionOf(name)]
  // Shiki on multi-MB single-line payloads (minified JSON exports) costs more
  // than it adds, and a 20M-pixel-wide unbroken line exceeds the engine's
  // paint width (renders blank) — huge loads render plain and wrap instead.
  const huge = text.length > TEXT_HIGHLIGHT_CHAR_LIMIT
  const highlight = huge ? undefined : language
  return (
    <pre className="max-h-[60vh] overflow-auto rounded-md border border-border-200 bg-bg-000 p-3 font-mono text-xs text-text-000">
      <code className={`block ${huge ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}`}>
        <CodeHighlightContent code={text} language={highlight} lineNumbers wrap={huge} />
      </code>
    </pre>
  )
}

export const FileImageContent = ({
  file,
  fitOnOpen = false,
  onError
}: {
  file: PreviewFile
  fitOnOpen?: boolean
  onError?: () => void
}) => {
  const reduceMotion = useReducedMotion()
  const containerRef = useRef<HTMLDivElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const panzoomRef = useRef<PanzoomObject | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [zoomed, setZoomed] = useState(false)

  // Wheel zoom + drag pan; initialize only after the image has measurable size.
  useEffect(() => {
    const image = imageRef.current
    const container = containerRef.current
    if (!loaded || !image || !container) return
    const panzoom = Panzoom(image, {
      maxScale: 8,
      minScale: fitOnOpen ? 1 : 0.5,
      // Inline scientific figures start with the entire plot and axes visible.
      contain: fitOnOpen ? undefined : 'outside',
      panOnlyWhenZoomed: fitOnOpen,
      touchAction: fitOnOpen ? 'pan-y' : 'none',
      cursor: 'grab'
    })
    panzoomRef.current = panzoom
    const onWheel = (event: WheelEvent) => {
      if (fitOnOpen && !event.ctrlKey && !event.metaKey) return
      panzoom.zoomWithWheel(event)
      if (!fitOnOpen) setZoomed(true)
    }
    const syncFit = () => {
      const magnified = panzoom.getScale() > 1
      const { x, y } = panzoom.getPan()
      if (!magnified && (x !== 0 || y !== 0)) panzoom.reset({ animate: false })
      panzoom.setOptions({ touchAction: magnified ? 'none' : 'pan-y' })
      setZoomed(magnified)
    }
    container.addEventListener('wheel', onWheel, { passive: false })
    if (fitOnOpen) {
      image.addEventListener('panzoomzoom', syncFit)
      image.addEventListener('panzoomreset', syncFit)
    }
    return () => {
      container.removeEventListener('wheel', onWheel)
      image.removeEventListener('panzoomzoom', syncFit)
      image.removeEventListener('panzoomreset', syncFit)
      panzoom.destroy()
      panzoom.resetStyle()
      panzoomRef.current = null
    }
  }, [loaded, fitOnOpen])

  const zoomIn = () => {
    panzoomRef.current?.zoomIn({ animate: !reduceMotion })
    if (!fitOnOpen) setZoomed(true)
  }
  const zoomOut = () => {
    panzoomRef.current?.zoomOut({ animate: !reduceMotion })
    if (!fitOnOpen) setZoomed(true)
  }
  const reset = () => {
    panzoomRef.current?.reset({ animate: !reduceMotion })
    setZoomed(false)
  }

  return (
    <div className="relative">
      <div
        ref={containerRef}
        className="flex min-h-[240px] max-h-[70vh] items-center justify-center overflow-hidden rounded-md bg-bg-100"
      >
        <AssetImage
          filename={file.name}
          mimeType={file.mimeType}
          ref={imageRef}
          src={file.url}
          alt={file.name}
          onLoad={() => setLoaded(true)}
          onError={onError}
          className="max-h-[70vh] w-auto max-w-full select-none"
          draggable={false}
        />
      </div>
      <div className="absolute bottom-2 right-2 flex items-center gap-1 rounded-md bg-black/55 p-1">
        <button
          type="button"
          onClick={zoomOut}
          aria-label="Zoom out"
          className="flex size-7 items-center justify-center rounded text-white hover:bg-white/20"
        >
          <ZoomOut className="size-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={zoomIn}
          aria-label="Zoom in"
          className="flex size-7 items-center justify-center rounded text-white hover:bg-white/20"
        >
          <ZoomIn className="size-3.5" aria-hidden="true" />
        </button>
        {zoomed ? (
          <button
            type="button"
            onClick={reset}
            aria-label="Reset zoom"
            className="flex h-7 items-center rounded px-1.5 text-[11px] font-medium text-white hover:bg-white/20"
          >
            Reset
          </button>
        ) : null}
      </div>
    </div>
  )
}

const iconButtonClassName =
  'flex size-7 items-center justify-center rounded-md text-text-300 transition-colors hover:bg-bg-200 hover:text-text-000'

// Text previews cap the payload; the dialog discloses truncation above the
// content and offers an explicit full load. 1 MB keeps JSON/code/CSV files
// readable inline without a perceptible fetch or highlight delay.
const TEXT_PREVIEW_BYTE_LIMIT = 1024 * 1024
// Beyond this the highlighter costs more than it adds; huge loads render plain.
const TEXT_HIGHLIGHT_CHAR_LIMIT = 1024 * 1024

const FilePreviewDialog = ({ file, onClose }: { file: PreviewFile; onClose: () => void }) => {
  const kind = previewKindFor(file.name, file.mimeType)
  const isPresent = useIsPresent()
  const reduceMotion = useReducedMotion()
  const panelRef = useRef<HTMLDivElement>(null)
  const [textState, setTextState] = useState<{
    text?: string
    truncated?: boolean
    totalBytes?: number
    pdfUrl?: string
    error?: string
  }>({})
  const [loadingFull, setLoadingFull] = useState(false)
  const [copied, setCopied] = useState(false)
  const newTabUrl = kind === 'pdf' ? textState.pdfUrl : file.url
  // JSON parses here only to disclose invalid content; the raw text is shown either
  // way. A truncated payload never parses, so the truncation notice covers it.
  const jsonInvalid = useMemo(() => {
    if (kind !== 'json' || textState.text === undefined || textState.truncated) return false
    try {
      JSON.parse(textState.text)
      return false
    } catch {
      return true
    }
  }, [kind, textState.text, textState.truncated])

  // Fetch text and PDF only when opened; hashed CDN objects may use a generic MIME type.
  // Text previews cap at a byte limit (blob slice / http Range) and disclose truncation.
  useEffect(() => {
    if (!isTextKind(kind) && kind !== 'pdf') return
    let pdfUrl: string | undefined
    let cancelled = false
    const controller = new AbortController()
    waitForBrowserMock()
      .then(async () => {
        if (kind === 'pdf') {
          const response = await fetch(file.url, { signal: controller.signal, credentials: 'omit' })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const blob = await response.blob()
          if (cancelled) return
          pdfUrl = URL.createObjectURL(blob.slice(0, blob.size, 'application/pdf'))
          setTextState({ pdfUrl })
          return
        }
        const result = await fetchTextWithLimit(
          file.url,
          TEXT_PREVIEW_BYTE_LIMIT,
          controller.signal
        )
        if (cancelled || controller.signal.aborted) return
        if (!result) {
          setTextState({ error: 'Failed to load' })
          return
        }
        setTextState({ text: result.text, truncated: result.truncated, totalBytes: result.total })
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setTextState({ error: error instanceof Error ? error.message : 'Failed to load' })
      })
    return () => {
      cancelled = true
      controller.abort()
      if (pdfUrl) URL.revokeObjectURL(pdfUrl)
    }
  }, [file.url, kind])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  // Each incoming file receives focus; the container restores page state after closing.
  useEffect(() => {
    if (isPresent) panelRef.current?.focus()
  }, [isPresent])

  const loadFullText = async () => {
    if (loadingFull) return
    setLoadingFull(true)
    const text = await fetchFullText(file.url)
    if (!isPresent) return
    // An empty body for a file known to be truncated means a broken/cached
    // response — stay on the retryable button instead of blanking the viewer.
    if (text === undefined || (text.length === 0 && textState.truncated)) {
      setLoadingFull(false)
    } else {
      setTextState({ text, truncated: false, totalBytes: textState.totalBytes })
    }
  }

  const copyText = async () => {
    if (textState.text === undefined) return
    try {
      await navigator.clipboard.writeText(textState.text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // clipboard unavailable (e.g. insecure context) — leave the button unchanged
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 md:p-8"
    >
      <motion.button
        type="button"
        aria-label="Close preview"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/45 backdrop-blur-[2px]"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.15 }}
      />
      <motion.div
        ref={panelRef}
        tabIndex={-1}
        className="relative flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border-200 bg-bg-000 shadow-dialog outline-none"
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={{ duration: reduceMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="flex items-center gap-2 border-b border-border-200/70 px-4 py-3">
          <FileText className="size-4 shrink-0 text-text-300" aria-hidden="true" />
          <ExtensionPreservingFileName
            name={file.name}
            className="min-w-0 flex-1 text-[13px] font-medium text-text-000"
          />
          {isTextKind(kind) && textState.text !== undefined ? (
            <button
              type="button"
              onClick={copyText}
              aria-label="Copy file content"
              title="Copy file content"
              className={iconButtonClassName}
            >
              {copied ? (
                <Check className="size-3.5 text-status-success-foreground" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" aria-hidden="true" />
              )}
            </button>
          ) : null}
          {canOpenInNewTab(file) ? (
            <a
              href={newTabUrl}
              role={newTabUrl ? undefined : 'link'}
              aria-disabled={!newTabUrl || undefined}
              tabIndex={newTabUrl ? undefined : -1}
              target="_blank"
              rel="noreferrer"
              aria-label="Open in a new tab"
              title="Open in a new tab"
              className={`${iconButtonClassName} aria-disabled:opacity-40`}
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          ) : null}
          <FileDownloadLink
            href={file.url}
            download={file.name}
            aria-label="Download the file"
            title="Download the file"
            className={iconButtonClassName}
          >
            <Download className="size-3.5" aria-hidden="true" />
          </FileDownloadLink>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            title="Close preview"
            className={iconButtonClassName}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex min-h-[240px] min-w-0 flex-col overflow-auto p-4">
          {textState.error ? (
            <p role="alert" className="text-sm text-status-failure-foreground">
              Could not load the file: {textState.error}
            </p>
          ) : kind === 'image' ? (
            <FileImageContent file={file} />
          ) : kind === 'pdf' && !textState.pdfUrl ? (
            <p role="status">Loading…</p>
          ) : kind === 'pdf' ? (
            <div className="space-y-2">
              <iframe
                src={textState.pdfUrl}
                title={file.name}
                className="h-[70vh] w-full rounded-md border border-border-200 bg-bg-100"
              />
              <p className="text-[11px] text-text-300">
                If the PDF does not render inline,{' '}
                <a
                  href={textState.pdfUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-2"
                >
                  open it in a new tab
                </a>
                .
              </p>
            </div>
          ) : isTextKind(kind) ? (
            textState.text === undefined ? (
              <div className="flex flex-1 items-center justify-center gap-2 text-text-300">
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                <span className="text-sm">Loading…</span>
              </div>
            ) : (
              <div className="space-y-2">
                {textState.truncated ? (
                  <p role="status" className="text-[11px] text-text-300">
                    Preview truncated — showing the first {formatByteSize(TEXT_PREVIEW_BYTE_LIMIT)}
                    {textState.totalBytes ? ` of ${formatByteSize(textState.totalBytes)}` : ''}.{' '}
                    <button
                      type="button"
                      onClick={loadFullText}
                      disabled={loadingFull}
                      className="inline-flex items-center gap-1 font-medium text-text-100 underline underline-offset-2 transition-colors hover:text-text-000 disabled:opacity-60"
                    >
                      {loadingFull ? (
                        <LoaderCircle
                          className="size-3 animate-spin motion-reduce:animate-none"
                          aria-hidden="true"
                        />
                      ) : null}
                      {loadingFull ? 'Loading…' : 'Load full content'}
                    </button>
                  </p>
                ) : null}
                {jsonInvalid ? (
                  <p role="status" className="text-[11px] text-status-failure-foreground">
                    Invalid JSON — showing the raw file content.
                  </p>
                ) : null}
                <FileTextContent kind={kind} name={file.name} text={textState.text} />
              </div>
            )
          ) : (
            <p className="text-sm text-text-200">This file type cannot be previewed here.</p>
          )}
        </div>
      </motion.div>
    </div>
  )
}

const PreviewContext = createContext<((file: PreviewFile) => void) | null>(null)

/**
 * Preview opener, or null when no FilePreviewProvider is mounted (e.g. the
 * detail page renders SessionMarkdown without one). Callers outside the
 * transcript must degrade to plain links instead of intercepting clicks.
 */
export const useFilePreview = (): ((file: PreviewFile) => void) | null => useContext(PreviewContext)

// One owner per preview session, so overlapping file animations cannot restore each other's lock.
const usePreviewPageState = (open: boolean) => {
  const previousFocus = useRef<HTMLElement | null>(null)
  const captureFocus = useCallback(() => {
    if (!open)
      previousFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
  }, [open])
  // Restore focus after exit animations finish, so a departing panel cannot steal it back.
  const finishExit = () => {
    if (!open) previousFocus.current?.focus()
  }
  useLayoutEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [open])
  useEffect(() => () => previousFocus.current?.focus(), [])
  return { captureFocus, finishExit }
}

export const FilePreviewProvider = ({ children }: { children: ReactNode }) => {
  const [file, setFile] = useState<PreviewFile | null>(null)
  const { captureFocus, finishExit } = usePreviewPageState(file !== null)
  const open = useCallback(
    (next: PreviewFile) => {
      captureFocus()
      setFile(next)
    },
    [captureFocus]
  )
  const close = useCallback(() => setFile(null), [])
  return (
    <PreviewContext.Provider value={open}>
      {children}
      <AnimatePresence onExitComplete={finishExit}>
        {file ? <FilePreviewDialog key={file.url} file={file} onClose={close} /> : null}
      </AnimatePresence>
    </PreviewContext.Provider>
  )
}

// Standalone trigger with its own modal, for server-rendered surfaces like the
// use-case intro page's artifact table.
export const ArtifactPreviewButton = ({ file }: { file: PreviewFile }) => {
  const [open, setOpen] = useState(false)
  const { captureFocus, finishExit } = usePreviewPageState(open)
  const kind = previewKindFor(file.name, file.mimeType)
  if (!kind) {
    return (
      <FileDownloadLink
        href={file.url}
        download={file.name}
        className="inline-flex items-center gap-1 text-xs text-[#6b6b66] underline underline-offset-2"
      >
        <Download className="size-3" aria-hidden="true" />
        Download only
      </FileDownloadLink>
    )
  }
  return (
    <>
      <button
        type="button"
        onClick={() => {
          captureFocus()
          setOpen(true)
        }}
        className="inline-flex items-center gap-1 text-xs text-[#111] underline underline-offset-2"
      >
        <Eye className="size-3" aria-hidden="true" />
        Preview
      </button>
      <AnimatePresence onExitComplete={finishExit}>
        {open ? (
          <div className="osp-session text-left">
            <FilePreviewDialog key={file.url} file={file} onClose={() => setOpen(false)} />
          </div>
        ) : null}
      </AnimatePresence>
    </>
  )
}
