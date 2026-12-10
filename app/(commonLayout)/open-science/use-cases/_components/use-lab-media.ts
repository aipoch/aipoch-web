'use client'

import { useEffect, useState } from 'react'
import { waitForBrowserMock } from '@/mocks/ready'

type LabMedia = { screenshotUrl?: string; previewUrl?: string }

export function useLabMedia(slug?: string, publishedUrl?: string) {
  const [loaded, setLoaded] = useState(() => new Map<string, LabMedia>())
  const [failed, setFailed] = useState<string>()
  const media = publishedUrl ? loaded.get(publishedUrl) : undefined

  useEffect(() => {
    if (!slug || !publishedUrl || media) return
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      await waitForBrowserMock()
      if (signal.aborted) return
      const response = await fetch(
        `/open-science/use-cases/${encodeURIComponent(slug)}/lab-media`,
        {
          signal
        }
      )
      if (!response.ok) throw new Error('Lab media unavailable')
      const result: LabMedia = await response.json()
      if (!signal.aborted) setLoaded((current) => new Map(current).set(publishedUrl, result))
    }
    void load().catch(() => {
      if (!signal.aborted) setFailed(publishedUrl)
    })
    return () => controller.abort()
  }, [slug, publishedUrl, media])

  // A failed request can be retried on the next interaction while the cover stays visible.
  return media ?? (publishedUrl && failed === publishedUrl ? null : undefined)
}
