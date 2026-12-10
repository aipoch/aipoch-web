'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { guidedLabActionPath, guidedLabRevision } from '@/lib/use-case-lab-url'
import { waitForBrowserMock } from '@/mocks/ready'

type LabMedia = { screenshotUrl?: string; previewUrl?: string; outdated?: true }
type Selection = { slug: string; publishedUrl: string }

async function fetchLabMedia(
  { slug, publishedUrl }: Selection,
  signal: AbortSignal
): Promise<LabMedia> {
  await waitForBrowserMock()
  const response = await fetch(guidedLabActionPath(slug, 'lab-media', publishedUrl), { signal })
  if (response.status === 409) return { outdated: true }
  if (!response.ok) throw new Error('Lab media unavailable')
  const media = await response.json()
  if (media.revision !== guidedLabRevision(publishedUrl)) return { outdated: true }
  return { screenshotUrl: media.screenshotUrl, previewUrl: media.previewUrl }
}

export function useLabMedia(slug?: string, publishedUrl?: string, finishOnSlideChange = false) {
  const selection = useMemo(
    () => (slug && publishedUrl ? { slug, publishedUrl } : undefined),
    [slug, publishedUrl]
  )
  const [loaded, setLoaded] = useState(() => new Map<string, LabMedia>())
  const [failed, setFailed] = useState<Selection>()
  const pending = useRef(new Map<string, AbortController>())
  const media = selection && loaded.get(selection.publishedUrl)
  useEffect(() => {
    const requests = pending.current
    return () => {
      for (const controller of requests.values()) controller.abort()
      requests.clear()
    }
  }, [])

  useEffect(() => {
    if (!selection || loaded.has(selection.publishedUrl) || selection === failed) return
    const requests = pending.current
    const key = selection.publishedUrl
    // One slow slide can finish offscreen while the current slide gets its own slot.
    // Completion wakes the latest selection. Intermediate slides never form a queue.
    if (requests.has(key) || requests.size >= 2) return
    const controller = new AbortController()
    requests.set(key, controller)
    void fetchLabMedia(selection, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return
        requests.delete(key)
        setLoaded((current) => new Map(current).set(key, result))
      },
      () => {
        if (controller.signal.aborted) return
        requests.delete(key)
        setFailed(selection)
      }
    )
    return () => {
      if (!finishOnSlideChange) {
        controller.abort()
        requests.delete(key)
      }
    }
  }, [selection, loaded, failed, finishOnSlideChange])

  return media ?? (selection && selection === failed ? null : undefined)
}
