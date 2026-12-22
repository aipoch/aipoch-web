import { expect, test } from 'bun:test'
import { introductionPreviewTimeoutMs } from '@/app/(commonLayout)/open-science/use-cases/_components/attachment-html-preview'
import { INTRODUCTION_ASSET_READ_CONCURRENCY } from '@/lib/science-package/introduction-assets'

test('allocates preview time for every batched introduction asset read', () => {
  expect(introductionPreviewTimeoutMs(0)).toBe(30_000)
  expect(introductionPreviewTimeoutMs(INTRODUCTION_ASSET_READ_CONCURRENCY)).toBe(50_000)
  expect(introductionPreviewTimeoutMs(INTRODUCTION_ASSET_READ_CONCURRENCY * 20)).toBe(300_000)
})
