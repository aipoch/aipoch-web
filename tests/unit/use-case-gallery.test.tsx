import { expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseUseCaseManifest } from '../../lib/use-case-manifest'
import type { UseCaseIndexEntry } from '../../lib/use-case-types'
import { guidedLabFixtures } from '../../mocks/fixtures/guided-labs'

const entries: UseCaseIndexEntry[] = Array.from({ length: 15 }, (_, index) => ({
  slug: `research-${index + 1}`,
  title: `Research case ${index + 1}`,
  preview: { image: `/case-${index + 1}.png` }
}))
let result: UseCaseIndexEntry[] | null = entries
const fetchGuidedLab = mock(async () => ({ screenshotUrl: '/original-opening.png' }))
mock.module('@/service/open-science-use-cases.server', () => ({
  fetchGuidedLab,
  fetchUseCaseList: async () => result
}))
const { default: UseCasesPage, generateMetadata } = await import(
  '../../app/(commonLayout)/open-science/use-cases/page'
)
const render = async (page?: string, category?: string) =>
  renderToStaticMarkup(await UseCasesPage({ searchParams: Promise.resolve({ page, category }) }))

test('server-renders gallery structured data from visible page content', async () => {
  result = entries
  const html = await render()
  const json = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1]
  expect(json).toBeDefined()
  expect(JSON.parse(json ?? '{}')).toMatchObject({
    '@type': 'CollectionPage',
    url: 'https://aipoch.com/open-science/use-cases',
    name: 'Use Case Gallery',
    description:
      'Explore AIPOCH Open-Science use cases and see how a .science research handoff package can share selected records and evidence behind a result.'
  })
})

test('server-renders the first six cases in published order without mutating the source snapshot', async () => {
  result = entries
  const html = await render()
  expect(html).toContain('href="/open-science/use-cases/research-1"')
  expect(html).toContain('href="/open-science/use-cases/research-6"')
  expect(html).not.toContain('href="/open-science/use-cases/research-7"')
  expect(html.indexOf('title="Research case 1"')).toBeLessThan(
    html.indexOf('title="Research case 2"')
  )
  expect(result.map((entry) => entry.slug)).toEqual(
    Array.from({ length: 15 }, (_, index) => `research-${index + 1}`)
  )
  expect(await render()).toBe(html)
  expect(html).toContain('href="/open-science/use-cases?page=2#use-case-grid"')
  expect(html).toContain('Showing 6 of 15 use cases')
  expect(html).not.toContain('Use case pages')
  expect(html).not.toContain('View use case in AIPOCH Lab')
})

test('old page links reveal cumulative batches and clamp invalid or excessive page numbers', async () => {
  result = entries
  expect(await render('2')).toContain('Showing 12 of 15 use cases')
  expect(await render('999')).toContain('Showing 15 of 15 use cases')
  for (const page of ['-2', 'invalid', '0']) {
    expect(await render(page)).toContain('Showing 6 of 15 use cases')
  }
  const last = await render('3')
  const titles = [...last.matchAll(/title="Research case (\d+)"/g)].map((match) => Number(match[1]))
  expect(titles).toEqual(Array.from({ length: 15 }, (_, index) => index + 1))
  expect(last).toContain('All use cases loaded')
  expect(last).not.toContain('Load more use cases')
  expect(last).toContain('href="/open-science/use-cases/research-1"')
  expect(last).toContain('href="/open-science/use-cases/research-15"')
})

test('keeps full long titles in accessible links even when their visible text is clamped', async () => {
  const title =
    'A long research title about scientific evidence, reproducible analysis, and sharing research records across projects and computers'
  result = [{ slug: 'long-title', title }]
  const html = await render()
  expect(html).toContain(`title="${title}"`)
  expect(html).toContain(title)
  expect(html).toContain('line-clamp-2')
})

test('keeps empty and failed catalog states distinct without a loading control', async () => {
  result = []
  const empty = await render()
  expect(empty).toContain('No published use cases yet.')
  expect(empty).not.toContain('Load more use cases')
  result = null
  const failed = await render()
  expect(failed).toContain('Use cases could not be loaded right now.')
  expect(failed).not.toContain('No published use cases yet.')
  expect(failed).not.toContain('Load more use cases')
})

test('derives the category strip from catalog fields and filters by URL param', async () => {
  result = [
    { slug: 'a', title: 'Alpha', catalog: 'Science', catalogKey: 'science' },
    { slug: 'b', title: 'Beta', catalog: 'Science', catalogKey: 'science' },
    { slug: 'c', title: 'Gamma', catalog: 'Health & Climate', catalogKey: 'health-climate' },
    { slug: 'd', title: 'Delta' }
  ]
  const html = await render()
  expect(html).toContain('aria-label="Use case categories"')
  // Counts come from the manifest catalog fields; All areas is the live total.
  expect(html).toContain('All areas')
  expect(html).toContain('>4</span>')
  expect(html).toContain('>2</span>')
  expect(html).toContain('Health &amp; Climate')
  // Category pills are filter links; the active one carries aria-current.
  expect(html).toContain('href="/open-science/use-cases?category=science"')
  expect(html).toContain('aria-current="true"')
  expect(html.match(/aria-current="true"/g)?.length).toBe(1)
  // V4 pills are rectangular — no rounding utility anywhere in the strip.
  const strip = html.slice(html.indexOf('Use case categories'))
  expect(strip.slice(0, 3000)).not.toContain('rounded')

  // The URL param filters the grid; unknown values fall back to everything.
  const filtered = await render(undefined, 'science')
  expect(filtered).toContain('href="/open-science/use-cases/a"')
  expect(filtered).toContain('href="/open-science/use-cases/b"')
  expect(filtered.indexOf('title="Alpha"')).toBeLessThan(filtered.indexOf('title="Beta"'))
  expect(filtered).not.toContain('href="/open-science/use-cases/c"')
  expect(filtered).not.toContain('href="/open-science/use-cases/d"')
  // The gallery counter describes the filtered view.
  expect(filtered).toContain('Showing 2 of 2 use cases')
  expect(await render(undefined, 'unknown-catalog')).toContain('href="/open-science/use-cases/d"')
})

test('keeps the category filter on pagination links', async () => {
  result = Array.from({ length: 8 }, (_, index) => ({
    slug: `sci-${index + 1}`,
    title: `Science case ${index + 1}`,
    catalog: 'Science',
    catalogKey: 'science'
  }))
  const filtered = await render(undefined, 'science')
  expect(filtered).toContain('Showing 6 of 8 use cases')
  expect(filtered).toContain('page=2&amp;category=science#use-case-grid')
})

test('passes optional video metadata into gallery cards without eagerly loading a player', async () => {
  result = [{ ...entries[0], video: { type: 'youtube', id: 'p8qhSTLUpw0' } }, entries[1]]
  const html = await render()
  expect(html.match(/data-testid="video-play-indicator"/g)).toHaveLength(1)
  expect(html).toContain('/case-1.png')
  expect(html).not.toContain('<iframe')
})

test('server-renders the carousel from the catalog with covers and a slot for missing covers', async () => {
  fetchGuidedLab.mockClear()
  const { cover: _cover, ...publishedLab } = guidedLabFixtures[0]
  const [uncovered] = parseUseCaseManifest(
    [{ ...publishedLab, name: 'no-cover', title: 'No cover lab' }],
    'https://assets.example/labs/manifest.json'
  )
  result = [
    {
      ...entries[0],
      labManifestUrl: `https://assets.example/labs/first/experience/${'b'.repeat(40)}/lab.json`
    },
    entries[1],
    uncovered
  ]
  const html = await render()
  const [carousel, gallery] = html.split('aria-label="Use case gallery"')
  expect(fetchGuidedLab).not.toHaveBeenCalled()
  expect(carousel).toContain('/case-1.png')
  expect(carousel).not.toContain('/original-opening.png')
  expect(carousel).toContain(
    `href="/open-science/use-cases/research-1/open-lab?revision=${'b'.repeat(40)}"`
  )
  expect(carousel).toContain(
    `href="https://assets.example/labs/no-cover/experience/${'a'.repeat(40)}/video.html"`
  )
  expect(carousel).toContain('aria-label="Select No cover lab"')
  expect(
    carousel.match(/<a[^>]*aria-label="Select No cover lab"[^>]*>[\s\S]*?<\/a>/)?.[0]
  ).not.toContain('<img')
  expect(carousel.indexOf('aria-label="Guided 3D labs"')).toBeLessThan(
    carousel.indexOf('aria-label="Use case categories"')
  )
  expect(gallery).toContain('/case-1.png')
  expect(gallery).not.toContain('/original-opening.png')
  const links = [...gallery.matchAll(/<a [^>]*>/g)].map(([tag]) => tag)
  expect(links.find((tag) => tag.includes('/research-1"'))).toContain('target="_blank"')
  expect(links.find((tag) => tag.includes('/research-2"'))).not.toContain('target="_blank"')
})

test('links 3D Lab covers, captions and grid cards to the matching film in every gallery view', async () => {
  const base = 'https://assets.example/labs'
  const labs = entries.slice(0, 8).map((item) => ({
    ...item,
    catalogKey: '3-d-lab',
    labManifestUrl: `${base}/${item.slug}/experience/${'c'.repeat(40)}/lab.json`
  }))
  result = [
    ...labs,
    { ...entries[8], catalogKey: '3-d-lab' },
    { ...entries[9], catalogKey: 'ai-research', labManifestUrl: `${base}/other/lab.json` },
    { ...entries[10], catalogKey: 'ai-research' }
  ]
  for (const category of [undefined, '3-d-lab']) {
    const [carousel, grid] = (await render('2', category)).split('aria-label="Use case gallery"')
    expect(grid.match(/data-testid="video-play-indicator"/g)).toHaveLength(labs.length)
    expect(grid).not.toContain('<video')
    expect(grid).not.toContain('/ipad.html')
    expect(grid).not.toContain('/index.html')
    for (const lab of labs) {
      const href = `href="${base}/${lab.slug}/experience/${'c'.repeat(40)}/video.html"`
      expect(grid).toContain(href)
      expect(carousel).toContain(href)
    }
    expect(carousel.match(/research-1\/experience\/[a-f0-9]{40}\/video\.html/g)).toHaveLength(2)
    expect(grid).toContain('href="/open-science/use-cases/research-9"')
    if (!category) {
      expect(grid).toContain('href="/open-science/use-cases/research-10"')
      expect(grid).toContain('href="/open-science/use-cases/research-11"')
      expect(grid).not.toContain(`${base}/other/video.html`)
    }
  }
})

test('canonicalizes unfiltered batches to their normalized page and preserves category policy', async () => {
  result = entries
  for (const [page, suffix] of [
    [undefined, ''],
    ['1', ''],
    ['2', '?page=2'],
    ['3', '?page=3'],
    ['999', '?page=3'],
    ['0', ''],
    ['-2', ''],
    ['invalid', ''],
    ['2junk', ''],
    ['1.5', '']
  ]) {
    const metadata = await generateMetadata({ searchParams: Promise.resolve({ page }) })
    expect(metadata.alternates?.canonical).toBe(
      `https://aipoch.com/open-science/use-cases${suffix}`
    )
    expect(String(metadata.openGraph?.url)).toBe(String(metadata.alternates?.canonical))
  }
  const filtered = await generateMetadata({
    searchParams: Promise.resolve({ page: '2', category: 'science' })
  })
  expect(filtered.alternates?.canonical).toBe('https://aipoch.com/open-science/use-cases')
  result = []
  const empty = await generateMetadata({ searchParams: Promise.resolve({ page: '2' }) })
  expect(empty.alternates?.canonical).toBe('https://aipoch.com/open-science/use-cases')
})
