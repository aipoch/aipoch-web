import { expect, test } from 'bun:test'
import { attachmentHtmlParts } from '@/app/(commonLayout)/open-science/use-cases/_components/attachment-html-document'
import { INTRODUCTION_ASSET_READ_CONCURRENCY } from '@/lib/science-package/introduction-assets'

const signal = new AbortController().signal
const bitmap = {
  id: 'att_img',
  name: 'img.png',
  originalName: 'img.png',
  mimeType: 'image/png',
  size: 3,
  categoryId: null,
  sha256: '0'.repeat(64),
  addedAt: '2026-12-23T00:00:00Z'
}
const index = {
  schemaVersion: 1 as const,
  projectId: 'project',
  sessionId: 'session',
  revision: 1,
  categories: [],
  files: [bitmap]
}
test('keeps a flat archive readable when an old image is absent', async () => {
  const { noteReader } = await import('@/lib/science-package/attachment-download')
  const parts = await attachmentHtmlParts(
    '<p>Body</p><img src="images/absent.png">',
    index,
    'att_note',
    noteReader({}),
    signal
  )
  expect(parts.join('')).toContain('<p>Body</p>')
})
test('loads distinct indexed images concurrently in source order and budgets their reads', async () => {
  const files = Array.from({ length: 16 }, (_, n) => ({
    ...bitmap,
    id: `att_img${n}`,
    name: `${n}.png`
  }))
  let active = 0,
    peak = 0,
    budget = 0
  const parts = await attachmentHtmlParts(
    files.map((f) => `<img src="${f.name}">`).join(''),
    { ...index, files },
    'att_note',
    async () => {
      peak = Math.max(peak, ++active)
      await Bun.sleep(2)
      active--
      return new Blob(['pic'])
    },
    signal,
    (n) => {
      budget = n
    }
  )
  expect(peak).toBeGreaterThan(1)
  expect(peak).toBeLessThanOrEqual(INTRODUCTION_ASSET_READ_CONCURRENCY)
  expect(budget).toBe(16)
  expect(parts.flatMap((p) => (typeof p !== 'string' && 'fileId' in p ? [p.fileId] : []))).toEqual(
    files.map((f) => f.id)
  )
})
