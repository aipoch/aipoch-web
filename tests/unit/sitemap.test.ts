import { describe, expect, mock, test } from 'bun:test'

process.env.INTERNAL_API_URL = 'https://internal.example.test'
process.env.SITE_DOMAIN = 'https://aipoch.com'

const siteDomain = 'https://aipoch.com'
const wikiSitemapUrlPrefix = 'http://openscience-wiki/'
const wikiSitemapUrl = 'http://openscience-wiki/sitemap'

const threeBody = {
  slug: 'three-body-observatory',
  title: 'Three-Body Observatory',
  labManifestUrl: 'https://assets.example/three-body-observatory/lab.json'
}
const celestimo = {
  slug: 'celestimo',
  title: 'CELESTIMO — Interactive Oncology Survival Analysis',
  labManifestUrl: 'https://assets.example/celestimo/lab.json'
}
let celestimoPublished = false
let published = false
mock.module('@/service/open-science-use-cases.server', () => ({
  fetchUseCaseSitemapEntries: async () => [
    ...(celestimoPublished ? [celestimo] : []),
    ...(published ? [threeBody] : []),
    {
      slug: 'interactive-lab',
      title: 'Interactive Lab',
      labManifestUrl: 'https://assets.example/interactive-lab/lab.json'
    },
    {
      slug: 'invariant-subspace-laboratory',
      title: 'Invariant Subspace Problem — Independent Proof Verification',
      labManifestUrl: 'https://assets.example/invariant-subspace-laboratory/lab.json'
    },
    { slug: 'a-million-examples-is-that-a-proof', title: 'A Million Examples - Is That a Proof' },
    { slug: 'how-far-has-ai-drug-discovery-really-gotten', title: 'Drug discovery' },
    { slug: '99-pure-does-molecular-handedness-matter', title: 'Molecular handedness' },
    { slug: 'diet-diversity-does-the-gut-microbiome-differ', title: 'Diet Diversity' },
    { slug: 'nvda-all-at-once-or-four-weeks', title: 'NVDA: ALL AT ONCE OR FOUR WEEKS?' },
    {
      slug: 'first-flight-vs-evening-flight-which-is-more-reliable',
      title: 'First Flight vs. Evening Flight - Which Is More Reliable'
    },
    {
      slug: 'can-a-simple-algorithm-beat-ai-at-wordle',
      title: 'Can a Simple Algorithm Beat AI at Wordle'
    }
  ]
}))

mock.module('@/lib/config', () => ({
  AIPOCH_DESIGN_SYSTEM_URL: 'https://design-system.aipoch.com/',
  AIPOCH_GITHUB_URL: 'https://github.com/aipoch/medical-research-skills',
  API_URL: '/api',
  CLARITY_ID: '',
  COOKIE_POLICY_VERSION: 'v2',
  GOOGLE_ANALYTICS_ID: '',
  INTERNAL_API_URL: 'https://internal.example.test',
  OPENSCIENCE_WIKI_INTERNAL_URL_PREFIX: wikiSitemapUrlPrefix,
  OPENSCIENCE_WIKI_URL_PREFIX: '',
  SITE_DOMAIN: siteDomain,
  STATIC_ASSETS_ORIGIN: 'https://statics.aipoch.com',
  SUPPORT_EMAIL: 'support@aipoch.com'
}))

const fetchBlogSitemap = mock(async () => [
  { url: `${siteDomain}/blog/existing-post`, last_modified: '2026-08-12' },
  { url: `${siteDomain}/blog/project-suncatcher-cooling`, last_modified: '2026-08-12' },
  { url: `${siteDomain}/blog/ai-pubmed-search`, last_modified: '2026-11-26T08:00:00Z' },
  { url: `${siteDomain}/blog/newer-post`, last_modified: '2026-12-15T08:00:00Z' }
])
mock.module('@/service/blog', () => ({ fetchBlogSitemap }))

mock.module('@/service/open-science-download', () => ({
  fetchOpenScienceDownloadManifest: async () => ({
    version: '1.2.3',
    releaseDate: '2026-09-07T01:13:01Z',
    downloads: {
      'mac-arm64': { url: 'https://cdn.example.com/OpenScience-arm64.dmg' }
    }
  })
}))

globalThis.fetch = mock(async (input) => {
  if (input.toString() === wikiSitemapUrl) {
    return new Response(`<urlset>
      <url>
        <loc>https://www.aipoch.com/docs/getting-started</loc>
        <lastmod>2026-08-17T08:30:00.000Z</lastmod>
        <changefreq>daily</changefreq>
        <priority>0.9</priority>
      </url>
    </urlset>`)
  }

  if (input.toString().includes('/v1/skills/sitmap')) {
    return new Response(
      JSON.stringify({
        code: 0,
        msg: 'ok',
        data: [
          {
            url: `${siteDomain}/agent-skills/demo-skill`,
            last_modified: '2026-08-01',
            change_frequency: 'weekly',
            priority: 0.8
          },
          { url: `${siteDomain}/agent-skills/newer-skill`, last_modified: '2026-10-21T08:00:00Z' },
          { url: `${siteDomain}/agent-skills/undated-skill`, last_modified: 'invalid' }
        ]
      })
    )
  }

  return new Response(JSON.stringify({ code: 0, msg: 'ok', data: [] }))
}) as unknown as typeof fetch

describe('sitemap', () => {
  test('includes detail and replay routes for every manifest case with their page dates', async () => {
    const { default: sitemap } = await import('../../app/sitemap')
    const routes = await sitemap()
    expect(routes.some((route) => route.url.includes('/replay/dot-science'))).toBe(false)
    expect(routes.some((route) => /\/(open-lab|lab-media)$/.test(route.url))).toBe(false)
    // Track gallery and overview media changes independently from replay pages.
    for (const [path, date] of [
      ['/open-science/use-cases/how-far-has-ai-drug-discovery-really-gotten', '2026-12-24'],
      ['/open-science/use-cases/99-pure-does-molecular-handedness-matter', '2026-12-24'],
      ['/open-science/use-cases/99-pure-does-molecular-handedness-matter/replay', '2026-12-24'],
      ['/open-science/use-cases', '2026-12-10'],
      ['/open-science/use-cases/invariant-subspace-laboratory', '2026-12-10'],
      ['/open-science/use-cases/invariant-subspace-laboratory/replay', '2026-12-24'],
      ['/open-science/use-cases/a-million-examples-is-that-a-proof', '2026-12-24'],
      ['/open-science/use-cases/a-million-examples-is-that-a-proof/replay', '2026-12-24'],
      ['/open-science/use-cases/interactive-lab', '2026-12-10'],
      ['/open-science/use-cases/interactive-lab/replay', '2026-12-24'],
      ['/open-science/use-cases/diet-diversity-does-the-gut-microbiome-differ', '2026-12-24'],
      ['/open-science/use-cases/nvda-all-at-once-or-four-weeks', '2026-12-24'],
      [
        '/open-science/use-cases/first-flight-vs-evening-flight-which-is-more-reliable',
        '2026-12-24'
      ],
      ['/open-science/use-cases/can-a-simple-algorithm-beat-ai-at-wordle', '2026-12-24']
    ]) {
      expect(routes.find((route) => route.url === `${siteDomain}${path}`)?.lastModified).toEqual(
        new Date(date)
      )
    }
    // The attachment panel also ships on media-rich case replays.
    for (const path of [
      '/open-science/use-cases/diet-diversity-does-the-gut-microbiome-differ/replay',
      '/open-science/use-cases/nvda-all-at-once-or-four-weeks/replay',
      '/open-science/use-cases/first-flight-vs-evening-flight-which-is-more-reliable/replay',
      '/open-science/use-cases/can-a-simple-algorithm-beat-ai-at-wordle/replay'
    ]) {
      expect(routes.find((route) => route.url === `${siteDomain}${path}`)?.lastModified).toEqual(
        new Date('2026-12-24')
      )
    }
  })
  test('dates the gallery, Three-Body and changed recommendations only after publication', async () => {
    const { default: sitemap } = await import('../../app/sitemap')
    const root = `${siteDomain}/open-science/use-cases`
    const before = await sitemap()
    expect(before.some(({ url }) => url.startsWith(`${root}/three-body-observatory`))).toBe(false)
    try {
      published = true
      const routes = await sitemap()
      const changed = routes.filter(
        (route) =>
          route.url.startsWith(root) &&
          route.lastModified?.valueOf() === new Date('2026-12-22').valueOf()
      )
      expect(changed.map((route) => route.url.slice(root.length)).sort()).toEqual([
        '',
        '/three-body-observatory'
      ])
      expect(
        routes.find(({ url }) => url === `${root}/three-body-observatory/replay`)?.lastModified
      ).toEqual(new Date('2026-12-24'))
      for (const route of before.filter(({ url }) => url.startsWith(root))) {
        if (!changed.some(({ url }) => url === route.url)) expect(routes).toContainEqual(route)
      }
    } finally {
      published = false
    }
  })

  test('publishes one CELESTIMO case and dates just the affected pages', async () => {
    const { default: sitemap } = await import('../../app/sitemap')
    const root = `${siteDomain}/open-science/use-cases`
    try {
      published = true
      const before = await sitemap()
      expect(before.some(({ url }) => url.includes('/celestimo'))).toBe(false)
      celestimoPublished = true
      const routes = await sitemap()
      const changed = routes
        .filter(
          ({ url, lastModified }) =>
            url.startsWith(root) && lastModified?.valueOf() === Date.parse('2026-12-28')
        )
        .map(({ url }) => url.slice(root.length))
        .sort()
      expect(changed).toEqual([
        '',
        '/99-pure-does-molecular-handedness-matter',
        '/celestimo',
        '/celestimo/replay',
        '/diet-diversity-does-the-gut-microbiome-differ',
        '/nvda-all-at-once-or-four-weeks'
      ])
      expect(routes.filter(({ url }) => url.includes('/celestimo'))).toHaveLength(2)
      for (const route of before.filter(({ url }) => url.startsWith(root))) {
        if (!changed.includes(route.url.slice(root.length))) expect(routes).toContainEqual(route)
      }
    } finally {
      celestimoPublished = false
      published = false
    }
  })

  test('merges Wiki entries under the canonical non-www origin', async () => {
    const { default: sitemap } = await import('../../app/sitemap')

    const routes = await sitemap()

    expect(routes).toContainEqual({
      url: `${siteDomain}/docs/getting-started`,
      lastModified: new Date('2026-08-17T08:30:00.000Z'),
      changeFrequency: 'daily',
      priority: 0.9
    })
  })

  test('includes campaign pages as static routes', async () => {
    const { default: sitemap } = await import('../../app/sitemap')

    const routes = await sitemap()
    const homepageRoute = routes.find((route) => route.url === siteDomain)
    const openScienceRoute = routes.find((route) => route.url === `${siteDomain}/open-science`)
    const openScienceDownloadRoute = routes.find(
      (route) => route.url === `${siteDomain}/open-science/download`
    )
    const medFlowRoute = routes.find((route) => route.url === `${siteDomain}/medflow`)
    const agentSkillsRoute = routes.find((route) => route.url === `${siteDomain}/agent-skills`)
    const medSkillAuditRoute = routes.find(
      (route) => route.url === `${siteDomain}/benchmark/medskillaudit`
    )
    const skillsListRoute = routes.find((route) => route.url === `${siteDomain}/agent-skills/list`)
    const skillDetailRoute = routes.find(
      (route) => route.url === `${siteDomain}/agent-skills/demo-skill`
    )
    const blogRoute = routes.find((route) => route.url === `${siteDomain}/blog`)
    const guidesIndexRoute = routes.find((route) => route.url === `${siteDomain}/guides`)
    const guideDetailRoute = routes.find(
      (route) => route.url === `${siteDomain}/guides/what-is-a-skill`
    )

    expect((homepageRoute?.lastModified as Date).toISOString()).toBe('2026-12-25T00:00:00.000Z')

    expect(openScienceRoute).toMatchObject({
      changeFrequency: 'weekly',
      priority: 0.8
    })
    expect((openScienceRoute?.lastModified as Date).toISOString()).toBe('2026-11-13T00:00:00.000Z')

    expect(openScienceDownloadRoute).toMatchObject({
      changeFrequency: 'weekly',
      priority: 0.8
    })
    expect((openScienceDownloadRoute?.lastModified as Date).toISOString()).toBe(
      '2026-11-25T00:00:00.000Z'
    )

    expect(medFlowRoute).toMatchObject({
      changeFrequency: 'monthly',
      priority: 0.8
    })
    expect((medFlowRoute?.lastModified as Date).toISOString()).toBe('2026-11-18T00:00:00.000Z')

    expect(agentSkillsRoute).toMatchObject({
      changeFrequency: 'weekly',
      priority: 0.8
    })
    expect((agentSkillsRoute?.lastModified as Date).toISOString()).toBe('2026-10-20T00:00:00.000Z')

    expect(medSkillAuditRoute).toMatchObject({
      changeFrequency: 'monthly',
      priority: 0.8
    })
    expect((medSkillAuditRoute?.lastModified as Date).toISOString()).toBe(
      '2026-10-21T00:00:00.000Z'
    )
    expect((skillsListRoute?.lastModified as Date).toISOString()).toBe('2026-10-20T00:00:00.000Z')
    expect((skillDetailRoute?.lastModified as Date).toISOString()).toBe('2026-10-20T00:00:00.000Z')
    expect((blogRoute?.lastModified as Date).toISOString()).toBe('2026-12-14T00:00:00.000Z')
    expect(guidesIndexRoute).toBeUndefined()
    expect(guideDetailRoute).toMatchObject({
      url: `${siteDomain}/guides/what-is-a-skill`,
      changeFrequency: 'weekly',
      priority: 0.7
    })
    expect((guideDetailRoute?.lastModified as Date).toISOString()).toBe('2026-10-20T00:00:00.000Z')
    expect(routes.some((route) => route.url === `${siteDomain}/community`)).toBe(false)
    expect(routes.some((route) => route.url === `${siteDomain}/medflow-redesign`)).toBe(false)
  })

  test('lists only the three active guides with their content and navigation update date', async () => {
    const { default: sitemap } = await import('../../app/sitemap')
    const routes = await sitemap()
    const guideRoutes = routes.filter((route) => route.url.startsWith(`${siteDomain}/guides/`))

    expect(guideRoutes.map((route) => route.url)).toEqual([
      `${siteDomain}/guides/what-is-a-skill`,
      `${siteDomain}/guides/get-started-with-skills`,
      `${siteDomain}/guides/build-your-own-skill`
    ])
    for (const route of guideRoutes) {
      expect((route.lastModified as Date).toISOString()).toBe('2026-10-20T00:00:00.000Z')
    }
  })

  test('updates shared-layout pages while preserving newer content and Wiki dates', async () => {
    const { default: sitemap } = await import('../../app/sitemap')
    fetchBlogSitemap.mockClear()
    const routes = await sitemap()
    expect(fetchBlogSitemap).toHaveBeenCalledTimes(1)
    const routeDate = (url: string) =>
      (routes.find((route) => route.url === url)?.lastModified as Date)?.toISOString()

    expect(routeDate(`${siteDomain}/blog`)).toBe('2026-12-14T00:00:00.000Z')
    expect(routeDate(`${siteDomain}/agent-skills/list`)).toBe('2026-10-20T00:00:00.000Z')
    expect(routeDate(`${siteDomain}/blog/existing-post`)).toBe('2026-12-14T00:00:00.000Z')
    expect(routeDate(`${siteDomain}/blog/project-suncatcher-cooling`)).toBe(
      '2026-12-14T00:00:00.000Z'
    )
    expect(routeDate(`${siteDomain}/blog/ai-pubmed-search`)).toBe('2026-12-14T00:00:00.000Z')
    expect(routeDate(`${siteDomain}/blog/newer-post`)).toBe('2026-12-15T08:00:00.000Z')
    expect(routeDate(`${siteDomain}/docs/getting-started`)).toBe('2026-08-17T08:30:00.000Z')
    for (const route of routes.filter((route) => !route.url.startsWith(`${siteDomain}/docs/`))) {
      expect(new Date(route.lastModified as Date).getTime()).toBeGreaterThanOrEqual(
        Date.parse('2026-10-20')
      )
    }
    expect(routeDate(`${siteDomain}/benchmark/open-science`)).toBe('2026-12-16T00:00:00.000Z')
    expect(routeDate(`${siteDomain}/benchmark/medskillaudit`)).toBe('2026-10-21T00:00:00.000Z')
    for (const excluded of [
      '/medskillaudit',
      '/benchmark',
      '/guides',
      '/community',
      '/claim/private-token'
    ]) {
      expect(routes.some((route) => route.url === `${siteDomain}${excluded}`)).toBe(false)
    }
  })

  test('records the skill template date, preserves newer API dates and keeps leaderboards excluded', async () => {
    const { default: sitemap } = await import('../../app/sitemap')
    const routes = await sitemap()
    const date = (slug: string) =>
      (
        routes.find((route) => route.url === `${siteDomain}/agent-skills/${slug}`)
          ?.lastModified as Date
      )?.toISOString()
    expect(date('demo-skill')).toBe('2026-10-20T00:00:00.000Z')
    expect(date('newer-skill')).toBe('2026-10-21T08:00:00.000Z')
    expect(date('undated-skill')).toBe('2026-10-20T00:00:00.000Z')
    expect(date('list')).toBe('2026-10-20T00:00:00.000Z')
    expect(routes.some((route) => route.url.includes('/leaderboard'))).toBe(false)
  })

  test('keeps standalone presentations outside the sitemap', async () => {
    const { default: sitemap } = await import('../../app/sitemap')
    const routes = await sitemap()
    expect(routes.some((route) => route.url.includes('/open-science/overview'))).toBe(false)
  })

  test('allows the site in robots metadata', async () => {
    const { default: robots } = await import('../../app/robots')

    const metadata = robots()

    expect(metadata.rules).toMatchObject({
      userAgent: '*',
      allow: '/'
    })
    expect(metadata.sitemap).toBe(`${siteDomain}/sitemap.xml`)
  })
})
