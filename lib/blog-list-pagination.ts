import { cache } from 'react'
import { BLOG_LIST_INITIAL_VISIBLE, getPostsForListPage } from './blog'

/** A public page shows the featured article and nine grid items. API batches contain ten. */
export const getBlogListPage = cache(async (value?: string | string[]) => {
  const pageSize = BLOG_LIST_INITIAL_VISIBLE + 1
  const firstPage = await getPostsForListPage(1, pageSize)
  const pageCount = Math.max(1, Math.ceil((firstPage.total - 1) / BLOG_LIST_INITIAL_VISIBLE))
  const requested = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 1
  const current = Number.isSafeInteger(requested) ? Math.min(Math.max(1, requested), pageCount) : 1

  // Keep only the contiguous API batches intersecting the requested grid (at most two).
  const start = 1 + (current - 1) * BLOG_LIST_INITIAL_VISIBLE
  const end = Math.min(firstPage.total, start + BLOG_LIST_INITIAL_VISIBLE)
  const firstBatch = Math.floor(start / pageSize) + 1
  const lastBatch = Math.ceil(end / pageSize)
  const [batch, next] = await Promise.all([
    current === 1 ? firstPage : getPostsForListPage(firstBatch, pageSize),
    lastBatch > firstBatch ? getPostsForListPage(lastBatch, pageSize) : null
  ])
  // Never seed a gap. React Query must retry the missing batch before it can append later rows.
  const pages = batch.items.length && next?.items.length ? [batch, next] : [batch]

  return {
    current,
    total: firstPage.total,
    featured: current > 1 ? firstPage.items[0] : undefined,
    gridOffset: start % pageSize,
    initialData: { pages, pageParams: pages.map((page) => page.page) }
  }
})
