import { afterEach, expect, mock, spyOn, test } from 'bun:test'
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
  Reflect.deleteProperty(globalThis, '__aipochGuidedLabProbes')
})

function mockLabUpstream(
  respond: (url: string, init: RequestInit) => Promise<Response>,
  publishedRevision = revision
) {
  globalThis.fetch = ((input: string, init: RequestInit) =>
    input === `${manifestBase}manifest.json`
      ? Promise.resolve(
          Response.json([
            {
              ...guidedLabFixtures[0],
              name: slug,
              experience: { ...guidedLabFixtures[0].experience, revision: publishedRevision }
            },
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

test('a non-OK HEAD with blocking headers falls back to the detail', async () => {
  const { GET } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/open-lab/route'
  )
  mockLabUpstream(
    async () => new Response(null, { status: 503, headers: { 'x-frame-options': 'DENY' } })
  )

  const response = await GET(new Request(`${siteOrigin}${casePath}/open-lab`), {
    params: Promise.resolve({ id: slug })
  })
  expect(response.status).toBe(307)
  expect(response.headers.get('location')).toBe(casePath)
})

test('lab media fetches only published descriptor metadata without probing the entry', async () => {
  const { GET } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/lab-media/route'
  )
  const upstream = mock(async (_url: string, _init: RequestInit) =>
    Response.json({ ...labDescriptor, assets: [labPreviewAsset] })
  )
  mockLabUpstream(upstream)
  const response = await GET(
    new Request(`${siteOrigin}${casePath}/lab-media?revision=${revision}`),
    {
      params: Promise.resolve({ id: slug })
    }
  )
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    revision,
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
  expect(await (await fetchMedia()).json()).toEqual({ revision })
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

test.each([
  'lab-media',
  'open-lab'
] as const)('%s distinguishes a cold catalog outage from a missing Lab', async (endpoint) => {
  const { GET } =
    endpoint === 'lab-media'
      ? await import('../../app/(commonLayout)/open-science/use-cases/[id]/lab-media/route')
      : await import('../../app/(commonLayout)/open-science/use-cases/[id]/open-lab/route')
  const upstream = mock(async () => new Response(null, { status: 503 }))
  globalThis.fetch = upstream as unknown as typeof fetch

  const response = await GET(new Request(`${siteOrigin}${casePath}/${endpoint}`), {
    params: Promise.resolve({ id: slug })
  })
  expect(response.status).toBe(503)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(response.headers.get('location')).toBeNull()
  if (endpoint === 'open-lab') expect(await response.text()).toMatch(/try again/i)
  expect(upstream).toHaveBeenCalledTimes(1)
})

test('two consecutive Explore and detail requests share the revision probe', async () => {
  const { GET } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/open-lab/route'
  )
  const { fetchUseCaseDetail } = await import('../../service/open-science-use-cases.server')
  const upstream = mock(async (_url: string, init: RequestInit) =>
    init.method === 'HEAD' ? new Response() : Response.json(labDescriptor)
  )
  mockLabUpstream(upstream)

  for (let visit = 0; visit < 2; visit++) {
    const response = await GET(
      new Request(`${siteOrigin}${casePath}/open-lab?revision=${revision}`),
      { params: Promise.resolve({ id: slug }) }
    )
    expect(response.headers.get('location')).toBe(`${casePath}?labRevision=${revision}`)
    expect((await fetchUseCaseDetail(slug))?.lab).toMatchObject({
      entryUrl,
      standalone: false
    })
  }
  expect(upstream.mock.calls.filter(([, init]) => init.method === 'HEAD')).toHaveLength(1)
})

test('the detail reuses a timed-out Explore probe and the same revision retries later', async () => {
  const { GET } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/open-lab/route'
  )
  const { fetchUseCaseDetail } = await import('../../service/open-science-use-cases.server')
  const timedOut = new AbortController()
  const started = Promise.withResolvers<void>()
  const originalTimeout = AbortSignal.timeout
  const timeout = spyOn(AbortSignal, 'timeout')
    .mockImplementationOnce(originalTimeout)
    .mockReturnValueOnce(timedOut.signal)
  const now = spyOn(Date, 'now').mockReturnValue(1000)
  let headRequests = 0
  mockLabUpstream(async (_url, init) => {
    if (init.method !== 'HEAD') return Response.json(labDescriptor)
    if (++headRequests > 1) {
      return new Response(null, { headers: { 'x-frame-options': 'DENY' } })
    }
    const signal = init.signal
    if (!signal) throw new Error('Missing HEAD timeout signal')
    started.resolve()
    return new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
  })

  const openLab = () =>
    GET(new Request(`${siteOrigin}${casePath}/open-lab`), {
      params: Promise.resolve({ id: slug })
    })

  try {
    const pending = openLab()
    await started.promise
    timedOut.abort(new DOMException('Lab entry check timed out', 'TimeoutError'))
    expect((await pending).headers.get('location')).toBe(casePath)
    expect((await fetchUseCaseDetail(slug))?.lab?.standalone).toBe(false)
    expect(headRequests).toBe(1)

    now.mockReturnValue(11000)
    expect((await openLab()).headers.get('location')).toBe(entryUrl)
    expect(headRequests).toBe(2)
  } finally {
    timeout.mockRestore()
    now.mockRestore()
  }
})

test('aborting one Explore request does not cancel the probe for a second caller', async () => {
  const { GET } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/open-lab/route'
  )
  const started = Promise.withResolvers<void>()
  const completed = Promise.withResolvers<Response>()
  const upstream = mock(async (_url: string, init: RequestInit) => {
    started.resolve()
    return new Promise<Response>((resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
      completed.promise.then(resolve, reject)
    })
  })
  mockLabUpstream(upstream)
  const controller = new AbortController()
  const openLab = (signal?: AbortSignal) =>
    GET(new Request(`${siteOrigin}${casePath}/open-lab`, { signal }), {
      params: Promise.resolve({ id: slug })
    })

  const first = openLab(controller.signal)
  await started.promise
  controller.abort()
  const second = openLab()
  completed.resolve(new Response(null, { headers: { 'x-frame-options': 'DENY' } }))

  expect((await second).headers.get('location')).toBe(entryUrl)
  await first
  expect(upstream).toHaveBeenCalledTimes(1)
  expect(upstream.mock.calls[0][1].signal?.aborted).toBe(false)
})

test('rejects stale explicit revisions before fetching media or probing the newer Lab', async () => {
  const { GET: open } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/open-lab/route'
  )
  const { GET: media } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/lab-media/route'
  )
  const { fetchUseCaseList } = await import('../../service/open-science-use-cases.server')
  const nextRevision = 'b'.repeat(40)
  const upstream = mock(async () => new Response(null, { headers: { 'x-frame-options': 'DENY' } }))
  const openLab = (query = '') =>
    open(new Request(`${siteOrigin}${casePath}/open-lab${query}`), {
      params: Promise.resolve({ id: slug })
    })

  mockLabUpstream(upstream)
  expect((await openLab(`?revision=${revision}`)).headers.get('location')).toBe(entryUrl)
  upstream.mockClear()

  mockLabUpstream(upstream, nextRevision)
  await fetchUseCaseList()
  await Promise.all(afterResponse.mock.calls.map(([task]) => task()))
  afterResponse.mockClear()

  const launch = await openLab(`?revision=${revision}`)
  expect(launch.status).toBe(409)
  expect(launch.headers.get('location')).toBeNull()
  expect(await launch.text()).toContain(`href="${casePath}"`)
  const staleMedia = await media(
    new Request(`${siteOrigin}${casePath}/lab-media?revision=${revision}`),
    { params: Promise.resolve({ id: slug }) }
  )
  expect(staleMedia.status).toBe(409)
  expect(upstream).not.toHaveBeenCalled()

  expect((await openLab()).headers.get('location')).toBe(entryUrl.replace(revision, nextRevision))
  expect(upstream).toHaveBeenCalledTimes(1)
})

test('explicit revisions must be a single canonical SHA', async () => {
  const { GET: open } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/open-lab/route'
  )
  const { GET: media } = await import(
    '../../app/(commonLayout)/open-science/use-cases/[id]/lab-media/route'
  )
  const upstream = mock(async () => Response.json({}))
  mockLabUpstream(upstream)

  for (const [get, endpoint] of [
    [open, 'open-lab'],
    [media, 'lab-media']
  ] as const) {
    for (const query of [
      'revision=',
      'revision=abc',
      `revision=${revision}&revision=${revision}`
    ]) {
      const response = await get(new Request(`${siteOrigin}${casePath}/${endpoint}?${query}`), {
        params: Promise.resolve({ id: slug })
      })
      expect(response.status).toBe(400)
    }
  }
  expect(upstream).not.toHaveBeenCalled()
})

test('completed probes cannot evict an ongoing probe for another revision', async () => {
  const { fetchGuidedLabStandalone } = await import('../../service/open-science-use-cases.server')
  const slow = Promise.withResolvers<Response>()
  let slowRequests = 0
  mockLabUpstream(async (url) => {
    if (url !== entryUrl) return new Response()
    slowRequests++
    return slow.promise
  })
  const first = fetchGuidedLabStandalone(entryUrl)
  try {
    for (let index = 0; index < 128; index++) {
      await fetchGuidedLabStandalone(
        entryUrl.replace(revision, index.toString(16).padStart(40, '0'))
      )
    }
    const second = fetchGuidedLabStandalone(entryUrl)
    expect(second).toBe(first)
    expect(slowRequests).toBe(1)
  } finally {
    slow.resolve(new Response())
    await first
  }
})
