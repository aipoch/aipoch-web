import { afterEach, expect, mock, test } from 'bun:test'
import { guidedLabFixtures, labDescriptor, labPreviewAsset } from '../../mocks/fixtures/guided-labs'

const slug = 'published-lab'
const casePath = '/open-science/use-cases/published-lab'
const manifestBase = 'https://assets.example.test/open-science/usecases/'
const revision = 'a'.repeat(40)
const assetPath = `${manifestBase}published-lab/experience/${revision}/`
const descriptorUrl = `${assetPath}lab.json`
const entryUrl = `${assetPath}index.html`
const siteOrigin = 'https://aipoch.com'

mock.module('server-only', () => ({}))
mock.module('@/lib/config', () => ({
  API_URL: 'https://api.example.test',
  STATIC_ASSETS_ORIGIN: 'https://assets.example.test'
}))
const afterResponse = mock((_task: () => Promise<void>) => {})
mock.module('next/server', () => ({ after: afterResponse }))
const originalFetch = globalThis.fetch
afterEach(async () => {
  await Promise.all(afterResponse.mock.calls.map(([task]) => task()))
  afterResponse.mockClear()
  globalThis.fetch = originalFetch
  Reflect.deleteProperty(globalThis, '__aipochUseCaseManifest')
})

function mockLabUpstream(respond: (url: string, init: RequestInit) => Promise<Response>) {
  globalThis.fetch = ((input: string, init: RequestInit) =>
    input === `${manifestBase}manifest.json`
      ? Promise.resolve(
          Response.json([
            { ...guidedLabFixtures[0], name: slug },
            { ...guidedLabFixtures[1], name: 'ordinary-case', experience: undefined }
          ])
        )
      : respond(input, init)) as typeof fetch
}

test.each([
  ['absent restrictions', {}, casePath],
  ['XFO deny', { 'x-frame-options': 'DENY' }, entryUrl],
  ['XFO same origin', { 'x-frame-options': 'SAMEORIGIN' }, entryUrl],
  [
    'CSP takes precedence',
    {
      'content-security-policy': "default-src 'self'; frame-ancestors https://aipoch.com",
      'x-frame-options': 'DENY'
    },
    casePath
  ],
  [
    'CSP without frame restrictions retains XFO',
    { 'content-security-policy': "default-src 'self'", 'x-frame-options': 'SAMEORIGIN' },
    entryUrl
  ],
  [
    'report-only policy retains XFO',
    {
      'content-security-policy-report-only': 'frame-ancestors https://aipoch.com',
      'x-frame-options': 'DENY'
    },
    entryUrl
  ]
] as const)('opens the published Lab or its detail on first click with %s', async (_, headers, expected) => {
  const { GET } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/open-lab/route'
  )
  const upstream = mock(async (_url: string, _init: RequestInit) => new Response(null, { headers }))
  mockLabUpstream(upstream)
  const response = await GET(
    new Request(`${siteOrigin}${casePath}/open-lab?url=https://untrusted.example/`),
    {
      params: Promise.resolve({ id: slug })
    }
  )
  expect(response.status).toBe(307)
  expect(response.headers.get('location')).toBe(expected)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(upstream).toHaveBeenCalledTimes(1)
  expect(upstream).toHaveBeenCalledWith(entryUrl, expect.objectContaining({ method: 'HEAD' }))
  expect(upstream.mock.calls[0][1].redirect).toBeUndefined()
})

test('falls back to the detail when the entry check fails', async () => {
  const { GET } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/open-lab/route'
  )
  const request = new Request(`${siteOrigin}${casePath}/open-lab`)
  for (const upstream of [
    async () => new Response(null, { status: 503 }),
    async () => {
      throw new TypeError('network unavailable')
    }
  ]) {
    mockLabUpstream(upstream)
    const response = await GET(request, { params: Promise.resolve({ id: slug }) })
    expect(response.headers.get('location')).toBe(casePath)
  }
})

test('lab media fetches only published descriptor metadata without probing the entry', async () => {
  const { GET } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/lab-media/route'
  )
  const upstream = mock(async (_url: string, _init: RequestInit) =>
    Response.json({ ...labDescriptor, assets: [labPreviewAsset] })
  )
  mockLabUpstream(upstream)
  const response = await GET(new Request(`${siteOrigin}${casePath}/lab-media`), {
    params: Promise.resolve({ id: slug })
  })
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    screenshotUrl: `${assetPath}lab-opening.svg`,
    previewUrl: `${assetPath}introduction-preview.mp4`
  })
  expect(upstream).toHaveBeenCalledTimes(1)
  expect(upstream).toHaveBeenCalledWith(
    descriptorUrl,
    expect.objectContaining({ cache: 'no-store' })
  )
  expect(upstream.mock.calls[0][1].method).toBeUndefined()
  expect(upstream.mock.calls[0][1].redirect).toBeUndefined()
})

test('returns unavailable media on descriptor failure and serves older descriptors without previews', async () => {
  const { GET } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/lab-media/route'
  )
  const fetchMedia = () =>
    GET(new Request(`${siteOrigin}${casePath}/lab-media`), {
      params: Promise.resolve({ id: slug })
    })
  mockLabUpstream(async () => new Response(null, { status: 503 }))
  expect((await fetchMedia()).status).toBe(503)
  mockLabUpstream(async () => Response.json({ entry: labDescriptor.entry }))
  expect(await (await fetchMedia()).json()).toEqual({})
})

test('lab routes reject unpublished Lab IDs without fetching an externally supplied URL', async () => {
  const { GET: open } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/open-lab/route'
  )
  const { GET: media } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/lab-media/route'
  )
  const upstream = mock(async () => Response.json({}))
  mockLabUpstream(upstream)
  for (const id of ['unknown', 'ordinary-case', 'https://untrusted.example/entry']) {
    for (const [get, endpoint] of [
      [open, 'open-lab'],
      [media, 'lab-media']
    ] as const) {
      const request = new Request(
        `${siteOrigin}/open-science/use-cases/${encodeURIComponent(id)}/${endpoint}?url=https://untrusted.example/entry`
      )
      const response = await get(request, { params: Promise.resolve({ id }) })
      expect(response.status).toBe(404)
      expect(response.headers.get('location')).toBeNull()
    }
  }
  expect(upstream).not.toHaveBeenCalled()
})
