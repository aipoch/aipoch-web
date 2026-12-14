import { describe, expect, mock, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import type { BlogPostListItem } from '@/service/blog'
import { useInfiniteSkills, useTotalCount } from '@/service/skills'

const posts: BlogPostListItem[] = Array.from({ length: 180 }, (_, index) => ({
  id: index + 1,
  title: `Article ${index + 1}`,
  slug: `article-${index + 1}`,
  description: 'Sample article',
  author: 'AIPOCH',
  tags: [],
  read_time: 2,
  category: { id: 1, name: 'Research', slug: 'research' },
  view_count: 0,
  published_at: '2026-10-01T00:00:00Z'
}))
let total = 32
let failedBatch: number | undefined
const calls: number[] = []
const originalFetch = globalThis.fetch
mock.module('next/navigation', () => ({ useRouter: () => ({ refresh: mock() }) }))
// Exercise the real server pagination and client SSR query, with a deterministic API response.
globalThis.fetch = mock(async (input: RequestInfo | URL) => {
  const url = new URL(String(input), 'https://example.com')
  const page = Number(url.searchParams.get('page'))
  const size = Number(url.searchParams.get('page_size'))
  calls.push(page)
  if (page === failedBatch) return new Response(null, { status: 503 })
  return Response.json({
    code: 20000,
    data: {
      items: posts.slice(0, total).slice((page - 1) * size, page * size),
      page,
      page_size: size,
      total,
      total_pages: Math.ceil(total / size)
    }
  })
}) as unknown as typeof fetch
const { afterAll } = await import('bun:test')
afterAll(() => {
  globalThis.fetch = originalFetch
})
const { default: BlogPage, generateMetadata } = await import('../../app/(commonLayout)/blog/page')
const { getBlogListPage } = await import('../../lib/blog-list-pagination')
const render = async (page?: string | string[]) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      {await BlogPage({ searchParams: Promise.resolve({ page }) })}
    </QueryClientProvider>
  )

describe('crawlable blog pagination', () => {
  test('does not schedule browser cache cleanup timers during SSR', async () => {
    const client = new QueryClient()
    function SkillsQueries() {
      useInfiniteSkills(undefined, undefined)
      useTotalCount()
      return null
    }
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        {await BlogPage({ searchParams: Promise.resolve({ page: '2' }) })}
        <SkillsQueries />
      </QueryClientProvider>
    )
    const queries = client.getQueryCache().getAll()
    expect(queries.map((query) => query.gcTime)).toEqual([Infinity, Infinity, Infinity])
  })

  test('renders every article through consecutive ordinary links without gaps', async () => {
    total = 32
    const seen = new Set<string>()
    for (const [page, count] of [
      ['1', 10],
      ['2', 10],
      ['3', 10],
      ['4', 5]
    ] as const) {
      const html = await render(page)
      const links = [...html.matchAll(/href="\/blog\/(article-\d+)"/g)].map((match) => match[1])
      expect(links).toHaveLength(count)
      expect(new Set(links).size).toBe(count)
      expect(links[0]).toBe('article-1')
      expect(links.slice(1)).toEqual(
        posts
          .slice(1 + 9 * (Number(page) - 1), Math.min(total, 1 + 9 * Number(page)))
          .map((post) => post.slug)
      )
      for (const slug of links) seen.add(slug)
      if (page !== '1') {
        const previous = page === '2' ? '/blog' : `/blog?page=${Number(page) - 1}`
        expect(html).toContain(`href="${previous}"`)
      }
      if (page !== '4') expect(html).toContain(`href="/blog?page=${Number(page) + 1}"`)
      else expect(html).not.toContain('Show more')
      const metadata = await generateMetadata({ searchParams: Promise.resolve({ page }) })
      expect(metadata.alternates?.canonical).toBe(
        `https://aipoch.com/blog${page === '1' ? '' : `?page=${page}`}`
      )
      expect(String(metadata.openGraph?.url)).toBe(String(metadata.alternates?.canonical))
      const schema = JSON.parse(
        html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1] ?? '[]'
      )
      expect(schema[0].itemListElement).toHaveLength(count)
    }
    expect([...seen]).toEqual(posts.slice(0, total).map((post) => post.slug))
  })

  test('bounds the API work and preserves every grid position across offset boundaries', async () => {
    total = posts.length
    for (let page = 1; page <= 20; page++) {
      calls.length = 0
      const html = await render(String(page))
      expect(calls.length).toBeLessThanOrEqual(3)
      expect(new Set(calls).size).toBe(calls.length)
      const schema = JSON.parse(
        html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1] ?? '[]'
      )[0]
      const expected = posts.slice(1 + 9 * (page - 1), 1 + 9 * page)
      expect(schema.itemListElement.map((entry: { position: number }) => entry.position)).toEqual([
        1,
        ...expected.map((post) => post.id)
      ])
      expect([...html.matchAll(/href="\/blog\/(article-\d+)"/g)].map((match) => match[1])).toEqual([
        'article-1',
        ...expected.map((post) => post.slug)
      ])
    }
    expect(calls).toEqual([1, 18])
  })

  test('keeps the requested page for retry when the total is unknown', async () => {
    total = 24
    failedBatch = 1
    try {
      calls.length = 0
      const html = await render('3')
      expect(calls).toEqual([1])
      expect(html).toContain('Unable to load blog posts')
      expect(html).toContain('href="/blog?page=3"')
      expect(html).not.toContain('No blog posts yet')
      expect(html).not.toContain('ItemList')
      const metadata = await generateMetadata({ searchParams: Promise.resolve({ page: '3' }) })
      expect(metadata.alternates?.canonical).toBe('https://aipoch.com/blog?page=3')
    } finally {
      failedBatch = undefined
    }
    const recovered = await render('3')
    expect(recovered).toContain('href="/blog/article-20"')
    expect(recovered).not.toContain('href="/blog/article-2"')
  })

  test('uses the total for navigation when either grid batch fails', async () => {
    try {
      for (failedBatch of [2, 3]) {
        total = 24
        const last = await render('3')
        expect(last).not.toContain('Show more')
        expect(last).toContain('href="/blog?page=2"')
        total = 32
        expect(await render('3')).toContain('href="/blog?page=4"')
      }
    } finally {
      failedBatch = undefined
    }
  })

  test('does not shift later articles into a missing batch or skip it on retry', async () => {
    total = 32
    try {
      failedBatch = 2
      const { initialData } = await getBlogListPage('3')
      expect(initialData?.pageParams).toEqual([2])
      expect(initialData?.pages[0].items).toHaveLength(0)
      failedBatch = 3
      expect((await getBlogListPage('3')).initialData?.pageParams).toEqual([2])
    } finally {
      failedBatch = undefined
    }
  })

  test('normalizes invalid and excessive pages before fetching the requested window', async () => {
    total = 32
    for (const page of ['0', '-1', '2junk', '1.5', 'Infinity', ['2', '3']]) {
      expect((await getBlogListPage(page)).current).toBe(1)
    }
    calls.length = 0
    expect((await getBlogListPage('999999')).current).toBe(4)
    expect(calls).toEqual([1, 3, 4])
  })

  test('does not create empty next pages for empty, single or exact-boundary lists', async () => {
    for (const count of [0, 1, 10, 19]) {
      total = count
      const html = await render('999')
      expect(html).not.toContain('Retry')
      if (count === 0) expect(html).toContain('No blog posts yet')
      expect(html).not.toContain('Show more')
      expect((html.match(/href="\/blog\/article-/g) ?? []).length).toBe(Math.min(10, count))
    }
    total = 32
  })
})
