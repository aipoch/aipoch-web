'use client'

import { type ReactNode, useEffect, useRef, useState } from 'react'
import { downloadFileBlob } from './file-download-link'

export function VerifiedAttachmentDownload({
  name,
  read,
  children,
  className,
  label
}: {
  name: string
  read: (signal: AbortSignal) => Promise<Blob>
  children: ReactNode
  className?: string
  label?: string
}) {
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => () => active.current?.abort(), [])

  const download = async () => {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError(undefined)
    try {
      const blob = await read(controller.signal)
      controller.signal.throwIfAborted()
      downloadFileBlob(blob, name)
    } catch {
      if (!controller.signal.aborted)
        setError('Could not verify or download this attachment. Try again.')
    } finally {
      active.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <span>
      <button
        type="button"
        onClick={download}
        disabled={busy}
        aria-busy={busy}
        aria-label={label}
        className={className}
      >
        {children}
      </button>
      {error && (
        <span className="ml-2" role="alert">
          {error}
        </span>
      )}
    </span>
  )
}
