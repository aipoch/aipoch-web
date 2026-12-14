import { describe, expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

const getPostMock = mock()

const fetchBlogSitemap = mock(async () => [])
mock.module('@/service/blog', () => ({ fetchBlogSitemap }))

mock.module('@/lib/blog', () => ({
  extractVideosFromContent: () => [],
  getPost: getPostMock
}))

mock.module('@/components/blog-sidebar', () => ({
  BlogSidebarCTA: () => null
}))

mock.module('@/components/markdown', () => ({
  MarkdownRenderer: () => null,
  BlogArticleQuote: () => null
}))

mock.module('@/components/markdown/toc', () => ({
  TableOfContents: () => null
}))

const FIGMA_CARD_HOVER_SHADOW =
  'hover:shadow-[0_0_0_1px_rgba(23,23,23,0.08),0_14px_40px_rgba(23,23,23,0.14)]'

const createPost = (lastModified?: string | null) => ({
  slug: 'current-post',
  frontmatter: {
    title: 'Current Post',
    description: 'Current description.',
    category: 'Research',
    author: 'AIPOCH',
    date: '2026-05-12',
    lastModified,
    readTime: '5 min read',
    seo: {
      title: 'Current Post',
      description: 'Current description.'
    }
  },
  content: 'Demo content.',
  previousPost: { slug: 'previous-post', title: 'Previous Article Title' },
  nextPost: { slug: 'next-post', title: 'Next Article Title' }
})

const renderBlogDetail = async (post = createPost()) => {
  getPostMock.mockResolvedValue(post)
  const { default: BlogPostPage } = await import('../../app/(commonLayout)/blog/[slug]/page')
  const page = await BlogPostPage({
    params: Promise.resolve({ slug: 'current-post' })
  })
  return renderToStaticMarkup(page)
}

describe('blog detail navigation', () => {
  test('links back to the blog list from the detail page', async () => {
    const html = await renderBlogDetail()

    expect(html).toContain('Back to Blog')
    expect(html).toContain('href="/blog"')
  })

  test('keeps the list scroll position when returning from the detail page', async () => {
    const source = await Bun.file(
      new URL('../../app/(commonLayout)/blog/[slug]/page.tsx', import.meta.url)
    ).text()

    expect(source).toMatch(/href="\/blog"[\s\S]*?scroll=\{false\}/)
  })

  test('rests adjacent article cards on a transparent surface and lifts them on hover', async () => {
    const html = await renderBlogDetail()

    expect(html).toContain('Previous Article')
    expect(html).toContain('Next Article')
    expect(html).toContain('href="/blog/previous-post"')
    expect(html).toContain('href="/blog/next-post"')
    expect(html).toContain('bg-transparent')
    expect(html).toContain('hover:bg-white')
    expect(html).toContain(FIGMA_CARD_HOVER_SHADOW)
    expect(html).not.toContain('0_14px_20px_rgba(23,23,23,0.14)')
  })

  test('separates adjacent article cards from the body with a top rule', async () => {
    const html = await renderBlogDetail()

    expect(html).toMatch(/border-t[^"]*border-\[#d1d1cc\]/)
  })

  test('points the previous card left and the next card right', async () => {
    const html = await renderBlogDetail()
    const previousCard = html.match(/href="\/blog\/previous-post"[^>]*>[\s\S]*?<\/a>/)?.[0]
    const nextCard = html.match(/href="\/blog\/next-post"[^>]*>[\s\S]*?<\/a>/)?.[0]

    expect(previousCard).toContain('lucide-arrow-left')
    expect(nextCard).toContain('lucide-arrow-right')
    expect(nextCard).toContain('text-right')
    expect(nextCard).toContain('items-end')
    expect(previousCard).not.toContain('text-right')
  })
})

const articleSchemas = (html: string) =>
  [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/g)].flatMap(
    (match) => JSON.parse(match[1])
  )

describe('blog detail publication metadata', () => {
  test('uses the detail edit date without reading the sitemap', async () => {
    fetchBlogSitemap.mockClear()
    const html = await renderBlogDetail(createPost('2026-12-08'))
    expect(fetchBlogSitemap).not.toHaveBeenCalled()
    expect(html).toContain('Updated <time dateTime="2026-12-08">Dec 8, 2026</time>')
    expect(articleSchemas(html).find((schema) => schema['@type'] === 'BlogPosting')).toMatchObject({
      datePublished: '2026-05-12',
      dateModified: '2026-12-08'
    })
  })

  for (const date of [
    undefined,
    null,
    '2026-05-12',
    '2026-05-11',
    '2026-06-31',
    '2026-07-01Tbad',
    'bad'
  ]) {
    test(`omits invalid or non-later edit dates without a sitemap fallback: ${date}`, async () => {
      fetchBlogSitemap.mockClear()
      const html = await renderBlogDetail(createPost(date))
      expect(fetchBlogSitemap).not.toHaveBeenCalled()
      expect(html).not.toContain('Updated')
      expect(html).toContain('<time dateTime="2026-05-12">May 12, 2026</time>')
      const article = articleSchemas(html).find((schema) => schema['@type'] === 'BlogPosting')
      expect(article.dateModified).toBeUndefined()
    })
  }

  for (const date of ['2026-05-12', '', '2026-02-30', 'not-a-date']) {
    test(`keeps validated publication dates separate from the template date: ${date}`, async () => {
      const post = createPost()
      post.frontmatter.date = date
      const html = await renderBlogDetail(post)
      const schemas = articleSchemas(html)
      const webpage = schemas.find((schema) => schema['@type'] === 'WebPage')
      expect(webpage.dateModified).toBe('2026-12-14T00:00:00.000Z')
      for (const schema of schemas.filter((schema) =>
        ['WebPage', 'Article', 'BlogPosting'].includes(schema['@type'])
      )) {
        if (date === '2026-05-12') expect(schema.datePublished).toBe(date)
        else expect(schema.datePublished).toBeUndefined()
      }
      if (date === '2026-05-12')
        expect(html).toContain('<time dateTime="2026-05-12">May 12, 2026</time>')
      else expect(html).not.toContain('<time')
    })
  }
})
