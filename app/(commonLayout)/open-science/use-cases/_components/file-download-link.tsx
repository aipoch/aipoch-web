'use client'

import { type ComponentProps, useState } from 'react'
import { waitForBrowserMock } from '@/mocks/ready'

export function downloadFileBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob.slice(0, blob.size, 'application/octet-stream'))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // Keep the URL alive until the browser has accepted the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Fetch only on download: cross-origin hash URLs cannot honor an anchor's filename. */
export const FileDownloadLink = ({
  href,
  download,
  children,
  ...props
}: Omit<ComponentProps<'a'>, 'href' | 'download' | 'onClick'> & {
  href: string
  download: string
}) => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <>
      <a
        {...props}
        href={href}
        download={download}
        aria-busy={busy}
        onClick={async (event) => {
          if (!/^https?:/.test(href)) return
          event.preventDefault()
          if (busy) return
          setBusy(true)
          setError(undefined)
          try {
            await waitForBrowserMock()
            const response = await fetch(href, {
              credentials: 'omit',
              signal: AbortSignal.timeout(120_000)
            })
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            downloadFileBlob(await response.blob(), download)
          } catch (error) {
            setError(error instanceof Error ? error.message : 'Failed to download')
          } finally {
            setBusy(false)
          }
        }}
      >
        {children}
      </a>
      {error ? (
        <span role="alert" className="text-xs text-status-failure-foreground">
          Could not download the file: {error}. Try again.
        </span>
      ) : null}
    </>
  )
}
