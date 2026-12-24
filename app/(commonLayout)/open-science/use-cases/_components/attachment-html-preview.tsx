'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import type { AttachmentFile, AttachmentIndex } from '@/lib/science-package/attachment-index'
import {
  INTRODUCTION_ASSET_READ_CONCURRENCY,
  introductionPreviewReader
} from '@/lib/science-package/introduction-assets'
import {
  INTRODUCTION_PROTOCOL,
  introductionOpens,
  supportsIntroduction
} from '@/lib/science-package/introduction-bootstrap'
import { introductionRequests } from '@/lib/science-package/introduction-runtime'
import { attachmentHtmlParts, HtmlIntroductionComplexityError } from './attachment-html-document'
import type { ReadNoteImage } from './attachment-note-images'
import { attachmentTabHref, resolveNoteTarget } from './attachment-note-target'

type PreviewProps = {
  text: string
  file: AttachmentFile
  slug: string
  index: AttachmentIndex
  readImage: ReadNoteImage
}

const INTRODUCTION_PREVIEW_TIMEOUT_MS = 30_000
const INTRODUCTION_PREVIEW_TIMEOUT_MAX_MS = 5 * 60_000

function introductionPreviewTimeoutMs(assetCount: number): number {
  const batches = Math.ceil(assetCount / INTRODUCTION_ASSET_READ_CONCURRENCY)
  return Math.min(
    INTRODUCTION_PREVIEW_TIMEOUT_MAX_MS,
    INTRODUCTION_PREVIEW_TIMEOUT_MS + batches * 20_000
  )
}

export function AttachmentHtmlPreview(props: PreviewProps) {
  const { text, file, slug, index, readImage } = props
  const [current, setCurrent] = useState({ text, file, slug, index, readImage, generation: 0 })
  if (
    current.text !== text ||
    current.file !== file ||
    current.slug !== slug ||
    current.index !== index ||
    current.readImage !== readImage
  ) {
    setCurrent({ text, file, slug, index, readImage, generation: current.generation + 1 })
    return null
  }
  return <HtmlSandbox key={current.generation} {...props} />
}

function HtmlSandbox({ text, file, slug, index, readImage }: PreviewProps) {
  const request = useRef<{ controller: AbortController; port: MessagePort }>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState('Could not display the HTML introduction.')

  useLayoutEffect(
    () => () => {
      request.current?.controller.abort()
      request.current?.port.close()
      request.current = null
    },
    []
  )

  const load = (frame: HTMLIFrameElement) => {
    if (!frame.contentWindow || request.current) return
    const controller = new AbortController()
    const channel = new MessageChannel()
    const { signal } = controller
    request.current = { controller, port: channel.port1 }
    const fail = (error?: unknown) => {
      if (!signal.aborted) {
        if (error instanceof HtmlIntroductionComplexityError) setError(error.message)
        setStatus('error')
      }
      controller.abort()
      channel.port1.close()
    }
    const nonce = crypto.randomUUID()
    const acceptOpen = introductionOpens(nonce)
    let state: 'init' | 'loading' | 'ready' = 'init'
    const readAsset = introductionPreviewReader(readImage)
    const requestAsset = introductionRequests(nonce, signal, readAsset)
    let timeout = window.setTimeout(() => fail(), introductionPreviewTimeoutMs(0))
    const budget = (count: number) => {
      window.clearTimeout(timeout)
      timeout = window.setTimeout(() => fail(), introductionPreviewTimeoutMs(count))
    }
    signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true })
    channel.port1.onmessage = ({ data: message }) => {
      if (signal.aborted) return
      if (state !== 'init' && requestAsset(message, channel.port1)) return
      if (state === 'init') {
        if (message?.nonce !== nonce || !supportsIntroduction(message)) return fail()
        state = 'loading'
        budget(0)
        void attachmentHtmlParts(text, index, file.id, readImage, signal, budget, readAsset)
          .then((parts) => {
            if (signal.aborted) return
            budget(0)
            channel.port1.postMessage({ parts, nonce })
          })
          .catch(fail)
        return
      }
      if (state === 'loading') {
        if (message?.introductionReady !== INTRODUCTION_PROTOCOL.version || message.nonce !== nonce)
          return fail()
        state = 'ready'
        window.clearTimeout(timeout)
        setStatus('ready')
        return
      }
      const data = acceptOpen(message)
      if (!data) return
      const target =
        typeof data?.href === 'string' ? resolveNoteTarget(data.href, index, file.id) : undefined
      const attachment =
        target?.type === 'file'
          ? target.file
          : typeof data?.fileId === 'string'
            ? index.files.find(({ id }) => id === data.fileId && id !== file.id)
            : undefined
      if (attachment)
        window.open(attachmentTabHref(slug, index, attachment), '_blank', 'noopener,noreferrer')
      else setUnavailable(true)
    }

    // The host transfers the port to its fixed boot document. There is no window-message handler
    // in the host for author scripts to call, and no token stored in the authored document.
    frame.contentWindow.postMessage({ type: 'open-science:introduction', nonce }, '*', [
      channel.port2
    ])
  }

  return (
    <>
      {status === 'loading' && <p role="status">Loading HTML introduction…</p>}
      {status === 'error' && <p role="alert">{error}</p>}
      {unavailable && (
        <div role="alert" className="mb-2 flex flex-wrap items-center gap-2">
          This link does not point to an available package attachment.
          <button type="button" className="underline" onClick={() => setUnavailable(false)}>
            Dismiss
          </button>
        </div>
      )}
      {status !== 'error' && (
        <iframe
          title={`Preview of ${file.name}`}
          className="h-[min(64vh,44rem)] min-h-72 w-full rounded-sm border-0 bg-white"
          src="/open-science/introduction-sandbox"
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          onLoad={(event) => load(event.currentTarget)}
        />
      )}
    </>
  )
}
