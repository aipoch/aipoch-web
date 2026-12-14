import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test'
import { createUseCaseManifestCache, parseUseCaseManifest } from '../../lib/use-case-manifest'
import manifest from '../../mocks/fixtures/use-case-manifest.json'

const url = 'https://objects.example.test/cases/manifest.json'
const originalFetch = globalThis.fetch
const body = (etag?: string, value: unknown = manifest) =>
  new Response(JSON.stringify(value), { headers: etag ? { ETag: etag } : {} })
const deferred = () => Promise.withResolvers<Response>()
afterEach(() => {
  globalThis.fetch = originalFetch
  mock.restore()
})

describe('use-case manifest normalization', () => {
  test('maps the supplied schema without inventing export dates', () => {
    const cases = parseUseCaseManifest(manifest, url)
    expect(cases).toHaveLength(15)
    expect(cases[0]).toMatchObject({
      slug: manifest[0].name,
      title: manifest[0].title,
      preview: {
        image:
          'https://objects.example.test/cases/can-a-simple-algorithm-beat-ai-at-wordle/Can%20a%20Simple%20Algorithm%20Beat%20AI%20at%20Wordle.png'
      },
      package: { sizeBytes: manifest[0].case.bytes }
    })
    expect(cases[0].exportedAt).toBeUndefined()
    expect(cases[0].introductionUrl).toEndWith('.md')
    expect(cases[3].package.url).toBe(manifest[3].case.release_url)
    expect(cases[3].package.importUrl).toBe(
      'https://objects.example.test/cases/first-flight-vs-evening-flight-which-is-more-reliable/First%20Flight%20vs.%20Evening%20Flight%20-%20Which%20Is%20More%20Reliable.science'
    )
    expect(cases[0].package.importUrl).toBe(cases[0].package.url)
    // Replay metadata always comes from object storage, including GitHub-hosted archives.
    expect(cases[3].package.extractedBaseUrl).toBe(
      'https://objects.example.test/cases/first-flight-vs-evening-flight-which-is-more-reliable/extracted/'
    )
    expect(cases[3].introductionUrl).toBeUndefined()
  })

  test('maps the catalog taxonomy and treats empty strings as uncategorized', () => {
    const cases = parseUseCaseManifest(manifest, url)
    // catalog is the display label, catalog_name the kebab-case key.
    expect(cases[0]).toMatchObject({ catalog: 'Science', catalogKey: 'science' })

    const [uncategorized] = parseUseCaseManifest(
      [{ ...structuredClone(manifest[0]), catalog: '', catalog_name: '' }],
      url
    )
    expect(uncategorized.catalog).toBeUndefined()
    expect(uncategorized.catalogKey).toBeUndefined()

    // A label without a key still filters: the key derives from the label.
    const [labelOnly] = parseUseCaseManifest(
      [{ ...structuredClone(manifest[0]), catalog: 'Curiosity Lab', catalog_name: '' }],
      url
    )
    expect(labelOnly).toMatchObject({ catalog: 'Curiosity Lab', catalogKey: 'curiosity-lab' })

    // Non-kebab keys stay a hard validation error.
    expect(() =>
      parseUseCaseManifest(
        [{ ...structuredClone(manifest[0]), catalog: 'Science', catalog_name: 'Not Kebab' }],
        url
      )
    ).toThrow('catalog_name')
  })

  test('keeps a published Lab without a cover in the normalized catalog', () => {
    const { cover: _cover, ...item } = manifest[0]
    const revision = 'a'.repeat(40)
    const [entry] = parseUseCaseManifest([{ ...item, experience: { revision } }, manifest[1]], url)
    expect(entry.slug).toBe(item.name)
    expect(entry.preview).toBeUndefined()
    expect(entry.labManifestUrl).toBe(
      `https://objects.example.test/cases/${item.name}/experience/${revision}/lab.json`
    )
  })

  test('uses the case name and encodes the file name as one URL segment', () => {
    const [entry] = parseUseCaseManifest(
      [{ ...manifest[0], cover: { ...manifest[0].cover, file_name: '图 #1?100%.png' } }],
      url
    )
    expect(entry.preview?.image).toBe(
      'https://objects.example.test/cases/can-a-simple-algorithm-beat-ai-at-wordle/%E5%9B%BE%20%231%3F100%25.png'
    )
    expect(entry.package.url).toBe(
      'https://objects.example.test/cases/can-a-simple-algorithm-beat-ai-at-wordle/Can%20a%20Simple%20Algorithm%20Beat%20AI%20at%20Wordle.science'
    )
    expect(entry.introductionUrl).toBe(
      'https://objects.example.test/cases/can-a-simple-algorithm-beat-ai-at-wordle/Can%20a%20Simple%20Algorithm%20Beat%20AI%20at%20Wordle.md'
    )
  })

  test('accepts NVDA source paths and encodes published filenames for every resource', () => {
    const title = 'NVDA: ALL AT ONCE OR FOUR WEEKS?'
    const item = structuredClone(manifest[0])
    item.name = 'nvda-all-at-once-or-four-weeks'
    item.title = title
    for (const [key, extension] of [
      ['cover', 'png'],
      ['case', 'science'],
      ['introduction', 'md']
    ] as const) {
      Object.assign(item, {
        [key]: {
          ...item[key],
          file_name: `${title}.${extension}`,
          path: `${title}/${title}.${extension}`
        }
      })
    }
    const [entry] = parseUseCaseManifest([item], url)
    const prefix = 'https://objects.example.test/cases/nvda-all-at-once-or-four-weeks/'
    expect(entry.preview?.image).toBe(
      `${prefix}NVDA%3A%20ALL%20AT%20ONCE%20OR%20FOUR%20WEEKS%3F.png`
    )
    expect(entry.package.url).toBe(
      `${prefix}NVDA%3A%20ALL%20AT%20ONCE%20OR%20FOUR%20WEEKS%3F.science`
    )
    expect(entry.introductionUrl).toBe(
      `${prefix}NVDA%3A%20ALL%20AT%20ONCE%20OR%20FOUR%20WEEKS%3F.md`
    )
  })

  test('ignores missing, non-string and arbitrary source paths for every resource', () => {
    const expected = parseUseCaseManifest([manifest[0]], url)
    for (const key of ['cover', 'case', 'introduction'] as const) {
      for (const path of [
        undefined,
        null,
        42,
        false,
        {},
        [],
        '',
        '../cover.png',
        '/cover.png',
        'https://evil.test/a',
        'a/../b',
        'a\\b',
        'a\u0000b'
      ]) {
        const item = structuredClone(manifest[0])
        // JSON serialization omits undefined, exercising an actually absent field.
        Object.assign(item, { [key]: { ...item[key], path } })
        expect(parseUseCaseManifest(JSON.parse(JSON.stringify([item])), url)).toEqual(expected)
      }
    }
  })

  test('still rejects invalid published filenames for every resource', () => {
    for (const key of ['cover', 'case', 'introduction'] as const) {
      for (const file_name of [
        undefined,
        null,
        42,
        '',
        ' ',
        '.',
        '..',
        '../cover.png',
        'a/b.png',
        'a\\b.png',
        'cover\u0000.png'
      ]) {
        expect(() =>
          parseUseCaseManifest([{ ...manifest[0], [key]: { ...manifest[0][key], file_name } }], url)
        ).toThrow()
      }
    }
  })

  test('accepts an empty manifest and rejects duplicate slugs or invalid resources', () => {
    expect(parseUseCaseManifest([], url)).toEqual([])
    expect(() => parseUseCaseManifest([manifest[0], manifest[0]], url)).toThrow()
    expect(() =>
      parseUseCaseManifest(
        [{ ...manifest[0], case: { ...manifest[0].case, release_url: 'javascript:alert(1)' } }],
        url
      )
    ).toThrow()
    expect(() =>
      parseUseCaseManifest([{ ...manifest[0], cover: { ...manifest[0].cover, bytes: -1 } }], url)
    ).toThrow()
    expect(() => parseUseCaseManifest({}, url)).toThrow()
  })
})

describe('use-case manifest cache', () => {
  // Diagnostics must identify the broken field without disclosing its value.
  test.each([
    [{}, '$', 'array'],
    [[null], '$[0]', 'object'],
    [[{ ...manifest[0], title: '' }], '$[0].title', 'non-empty string'],
    [[{ ...manifest[0], name: 'PRIVATE NAME' }], '$[0].name', 'lowercase kebab-case slug'],
    [[manifest[0], manifest[0]], '$[1].name', 'unique slug'],
    [[{ ...manifest[0], cover: null }], '$[0].cover', 'object'],
    [
      [{ ...manifest[0], cover: { ...manifest[0].cover, bytes: -1 } }],
      '$[0].cover.bytes',
      'non-negative safe integer'
    ],
    [
      [{ ...manifest[0], cover: { ...manifest[0].cover, sha256: 'PRIVATE HASH' } }],
      '$[0].cover.sha256',
      '64 hexadecimal characters'
    ],
    [
      [{ ...manifest[0], case: { ...manifest[0].case, file_name: '../PRIVATE' } }],
      '$[0].case.file_name',
      'safe non-empty file name'
    ],
    [
      [{ ...manifest[0], case: { ...manifest[0].case, release_url: null } }],
      '$[0].case.release_url',
      'string'
    ],
    [
      [{ ...manifest[0], case: { ...manifest[0].case, release_url: 'PRIVATE URL' } }],
      '$[0].case.release_url',
      'HTTP(S) URL without credentials'
    ],
    [
      [
        {
          ...manifest[0],
          case: { ...manifest[0].case, release_url: 'https://user:PRIVATE@host.test/file' }
        }
      ],
      '$[0].case.release_url',
      'HTTP(S) URL without credentials'
    ]
  ])('logs the validation path for invalid manifest %#', async (value, fieldPath, expected) => {
    spyOn(console, 'info').mockImplementation(() => {})
    const error = spyOn(console, 'error').mockImplementation(() => {})
    globalThis.fetch = mock(async () => body('"invalid"', value)) as unknown as typeof fetch
    await expect(
      createUseCaseManifestCache(`${url}?signature=PRIVATE`).read(() => {})
    ).rejects.toThrow()
    const details = JSON.parse(error.mock.calls[0][2])
    expect(details).toMatchObject({
      failureStage: 'validation',
      httpStatus: 200,
      fieldPath,
      expected,
      errorMessage: expect.stringContaining(fieldPath as string),
      actualType: expect.any(String),
      retainedCache: false
    })
    const logs = JSON.stringify(error.mock.calls)
    expect(logs).not.toContain('PRIVATE')
    expect(logs).not.toContain(manifest[0].name)
    expect(logs).not.toContain(manifest[0].title)
    expect(logs).not.toContain(url)
  })

  test('distinguishes JSON, HTTP, network and timeout failures without logging raw errors', async () => {
    spyOn(console, 'info').mockImplementation(() => {})
    const error = spyOn(console, 'error').mockImplementation(() => {})
    const networkError = new TypeError(`Failed to fetch ${url}?signature=PRIVATE`, {
      cause: Object.assign(new Error('PRIVATE connection details'), { code: 'ECONNRESET' })
    })
    const cases = [
      {
        result: () => new Response('{"PRIVATE":bad}'),
        stage: 'json',
        message: 'Manifest response is not valid JSON'
      },
      {
        result: () => new Response('PRIVATE', { status: 503 }),
        stage: 'http',
        message: 'Manifest HTTP 503'
      },
      {
        result: () => new Response(null, { status: 304 }),
        stage: 'http',
        message: 'Unexpected 304 without a cached validator'
      },
      {
        result: () => {
          throw networkError
        },
        stage: 'request',
        message: 'Manifest request failed',
        code: 'ECONNRESET'
      },
      {
        result: () => {
          throw new DOMException('PRIVATE', 'TimeoutError')
        },
        stage: 'request',
        message: 'Manifest request timed out'
      },
      {
        result: () => {
          throw 'PRIVATE'
        },
        stage: 'request',
        message: 'Manifest request failed'
      }
    ]
    for (const scenario of cases) {
      globalThis.fetch = mock(async () => scenario.result()) as unknown as typeof fetch
      await expect(createUseCaseManifestCache(url).read(() => {})).rejects.toBeDefined()
      const details = JSON.parse(error.mock.calls.at(-1)?.[2])
      expect(details).toMatchObject({
        failureStage: scenario.stage,
        errorMessage: scenario.message
      })
      expect(details.errorCode).toBe(scenario.code)
    }
    expect(JSON.stringify(error.mock.calls)).not.toContain('PRIVATE')
    expect(JSON.stringify(error.mock.calls)).not.toContain(url)
  })

  test('coalesces cold loads, returns stale data immediately, and sends the exact ETag after response', async () => {
    const first = deferred()
    const next = deferred()
    const fetcher = mock()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => next.promise)
      .mockResolvedValueOnce(new Response(null, { status: 304 }))
    globalThis.fetch = fetcher as unknown as typeof fetch
    const cache = createUseCaseManifestCache(url)
    const tasks: Array<() => Promise<void>> = []
    const schedule = (task: () => Promise<void>) => tasks.push(task)
    const a = cache.read(schedule)
    const b = cache.read(schedule)
    expect(fetcher).toHaveBeenCalledTimes(1)
    first.resolve(body('"v1"'))
    const original = await a
    expect(await b).toBe(original)
    expect(tasks).toHaveLength(0)
    expect(await cache.read(schedule)).toBe(original)
    expect(await cache.read(schedule)).toBe(original)
    expect(tasks).toHaveLength(1)
    expect(fetcher).toHaveBeenCalledTimes(1)
    const refresh = tasks[0]()
    const finished = mock(() => {})
    void refresh.then(finished)
    expect(await cache.read(schedule)).toBe(original)
    expect(tasks).toHaveLength(1)
    expect(finished).not.toHaveBeenCalled()
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls[1][1]).toMatchObject({
      cache: 'no-store',
      headers: { 'If-None-Match': '"v1"' }
    })
    next.resolve(body('"v2"', [{ ...manifest[0], title: 'Updated title' }]))
    await refresh
    const updated = await cache.read(schedule)
    expect(updated[0].title).toBe('Updated title')
    expect(original[0].title).toBe(manifest[0].title)
    await tasks[1]()
  })

  test('shares pending reads across returning to a source and releases each source separately', async () => {
    const sourceA = `${url}?source=a`
    const sourceB = `${url}?source=b`
    const firstA = deferred()
    const refreshA = deferred()
    const fetcher = mock()
      .mockImplementationOnce(() => firstA.promise)
      .mockResolvedValueOnce(body('"b"'))
      .mockImplementationOnce(() => refreshA.promise)
      .mockResolvedValueOnce(new Response(null, { status: 304 }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }))
    globalThis.fetch = fetcher as unknown as typeof fetch
    const tasks: Array<() => Promise<void>> = []
    const schedule = (task: () => Promise<void>) => tasks.push(task)
    const first = createUseCaseManifestCache(sourceA)
    const firstRead = first.read(schedule)
    const other = createUseCaseManifestCache(sourceB)
    const otherEntries = await other.read(schedule)
    const returning = createUseCaseManifestCache(sourceA)
    const returningRead = returning.read(schedule)
    expect(fetcher.mock.calls.map(([input]) => input)).toEqual([sourceA, sourceB])
    firstA.resolve(body('"a"'))
    const firstEntries = await firstRead
    expect(await returningRead).toBe(firstEntries)
    expect(tasks).toHaveLength(0)

    const whileQueued = createUseCaseManifestCache(sourceA)
    let readDuringRegistration: ReturnType<typeof first.read> | undefined
    await first.read((task) => {
      readDuringRegistration = whileQueued.read(schedule)
      schedule(task)
    })
    expect(await readDuringRegistration).toBe(firstEntries)
    await other.read(schedule)
    expect(await whileQueued.read(schedule)).toBe(firstEntries)
    expect(tasks).toHaveLength(2)
    const runningA = tasks[0]()
    await tasks[1]()
    expect(await returning.read(schedule)).toBe(firstEntries)
    expect(tasks).toHaveLength(2)

    refreshA.resolve(body('"a2"', []))
    await runningA
    expect(await whileQueued.read(schedule)).toEqual([])
    expect(otherEntries).toHaveLength(15)
    expect(tasks).toHaveLength(3)
    await tasks[2]()
  })

  test('replaces an abandoned refresh while preserving ownership of the replacement', async () => {
    const clock = spyOn(performance, 'now').mockReturnValue(0)
    const next = deferred()
    const fetcher = mock()
      .mockResolvedValueOnce(body('"v1"'))
      .mockImplementationOnce(() => next.promise)
      .mockResolvedValueOnce(new Response(null, { status: 304 }))
    globalThis.fetch = fetcher as unknown as typeof fetch
    const source = `${url}?abandoned-refresh`
    const first = createUseCaseManifestCache(source)
    const tasks: Array<() => Promise<void>> = []
    const schedule = (task: () => Promise<void>) => tasks.push(task)
    const original = await first.read(schedule)
    expect(await first.read(schedule)).toBe(original)

    const replacement = createUseCaseManifestCache(source)
    clock.mockReturnValue(29_999)
    expect(await replacement.read(schedule)).toBe(original)
    expect(tasks).toHaveLength(1)

    clock.mockReturnValue(30_000)
    expect(await replacement.read(schedule)).toBe(original)
    expect(tasks).toHaveLength(2)
    const stale = tasks[0]()
    expect(fetcher).toHaveBeenCalledTimes(1)
    await stale
    expect(await first.read(schedule)).toBe(original)
    expect(tasks).toHaveLength(2)

    const refresh = tasks[1]()
    clock.mockReturnValue(90_000)
    expect(await createUseCaseManifestCache(source).read(schedule)).toBe(original)
    expect(tasks).toHaveLength(2)
    await tasks[1]()
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls[1][1].headers['If-None-Match']).toBe('"v1"')

    next.resolve(body('"v2"', []))
    await refresh
    expect(await first.read(schedule)).toEqual([])
    expect(tasks).toHaveLength(3)
    await tasks[2]()
  })

  test('allows the next request to schedule a refresh after registration throws', async () => {
    const fetcher = mock()
      .mockResolvedValueOnce(body('"v1"'))
      .mockResolvedValueOnce(new Response(null, { status: 304 }))
    globalThis.fetch = fetcher as unknown as typeof fetch
    const cache = createUseCaseManifestCache(`${url}?registration`)
    const rejected: Array<() => Promise<void>> = []
    const tasks: Array<() => Promise<void>> = []
    const schedule = (task: () => Promise<void>) => tasks.push(task)
    const original = await cache.read(schedule)
    await expect(
      cache.read((task) => {
        rejected.push(task)
        throw new Error('No active response')
      })
    ).rejects.toThrow('No active response')
    expect(await cache.read(schedule)).toBe(original)
    expect(tasks).toHaveLength(1)
    await rejected[0]()
    expect(fetcher).toHaveBeenCalledTimes(1)
    await tasks[0]()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  test('checks on every later request without a TTL and retains the snapshot on 304', async () => {
    const fetcher = mock()
      .mockResolvedValueOnce(body('W/"v1"'))
      .mockImplementation(() => Promise.resolve(new Response(null, { status: 304 })))
    globalThis.fetch = fetcher as unknown as typeof fetch
    const cache = createUseCaseManifestCache(url)
    const tasks: Array<() => Promise<void>> = []
    const schedule = (task: () => Promise<void>) => tasks.push(task)
    const original = await cache.read(schedule)
    for (let i = 0; i < 3; i++) {
      expect(await cache.read(schedule)).toBe(original)
      await tasks.shift()?.()
    }
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(fetcher.mock.calls[3][1].headers['If-None-Match']).toBe('W/"v1"')
  })

  test('keeps data and ETag on failed refreshes and retries on the next request', async () => {
    spyOn(console, 'error').mockImplementation(() => {})
    const responses = [
      body('"good"'),
      new Response('bad json'),
      body('"bad"', {}),
      new Response(null, { status: 503 }),
      new DOMException('timed out', 'TimeoutError'),
      body('"recovered"', []),
      new Response(null, { status: 304 })
    ]
    const fetcher = mock(async (_input: unknown, _options?: RequestInit) => {
      const response = responses.shift()
      if (response instanceof DOMException) throw response
      if (!response) throw new Error('Unexpected request')
      return response
    })
    globalThis.fetch = fetcher as unknown as typeof fetch
    const cache = createUseCaseManifestCache(url)
    const tasks: Array<() => Promise<void>> = []
    const schedule = (task: () => Promise<void>) => tasks.push(task)
    const original = await cache.read(schedule)
    for (let i = 0; i < 5; i++) {
      expect(await cache.read(schedule)).toBe(original)
      await tasks.shift()?.()
      expect(new Headers(fetcher.mock.calls.at(-1)?.[1]?.headers).get('If-None-Match')).toBe(
        '"good"'
      )
    }
    expect(await cache.read(schedule)).toEqual([])
    await tasks.shift()?.()
  })

  test('rejects a failed cold load then permits retry; a response without ETag uses unconditional GET', async () => {
    spyOn(console, 'error').mockImplementation(() => {})
    const fetcher = mock()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(body())
      .mockResolvedValueOnce(body('"new"'))
    globalThis.fetch = fetcher as unknown as typeof fetch
    const cache = createUseCaseManifestCache(url)
    const tasks: Array<() => Promise<void>> = []
    const schedule = (task: () => Promise<void>) => tasks.push(task)
    await expect(cache.read(schedule)).rejects.toThrow()
    await cache.read(schedule)
    await cache.read(schedule)
    await tasks.shift()?.()
    expect(fetcher.mock.calls[2][1].headers).toEqual({})
  })

  test('logs cache states and counts without manifest or resource contents', async () => {
    const info = spyOn(console, 'info').mockImplementation(() => {})
    const error = spyOn(console, 'error').mockImplementation(() => {})
    globalThis.fetch = mock()
      .mockResolvedValueOnce(body('"v1"'))
      .mockResolvedValueOnce(new Response(null, { status: 304 }))
      .mockResolvedValueOnce(body('"v2"', [manifest[0]]))
      .mockResolvedValueOnce(body('"invalid"', {}))
      .mockResolvedValueOnce(new Response(null, { status: 304 })) as unknown as typeof fetch
    const cache = createUseCaseManifestCache(`${url}?signature=secret`)
    const tasks: Array<() => Promise<void>> = []
    const schedule = (task: () => Promise<void>) => tasks.push(task)
    const records = (event: string) =>
      [...info.mock.calls, ...error.mock.calls]
        .filter((call) => call[0] === '[use-case-manifest]' && call[1] === event)
        .map((call) => JSON.parse(call[2]))

    await cache.read(schedule)
    expect(records('cache.miss')).toEqual([{ cacheStatus: 'miss', etag: null, count: 0 }])
    expect(records('fetch.start')[0]).toMatchObject({ cacheStatus: 'miss', conditional: false })
    expect(records('cache.updated')[0]).toMatchObject({
      cacheStatus: 'updated',
      reason: 'initial-load',
      previousEtag: null,
      etag: '"v1"',
      count: 15,
      httpStatus: 200,
      durationMs: expect.any(Number)
    })

    await cache.read(schedule)
    expect(records('cache.hit')[0]).toMatchObject({ cacheStatus: 'hit', etag: '"v1"', count: 15 })
    await tasks.shift()?.()
    expect(records('fetch.start')[1]).toMatchObject({ cacheStatus: 'hit', conditional: true })
    expect(records('cache.unchanged')[0]).toMatchObject({
      cacheStatus: 'unchanged',
      etag: '"v1"',
      count: 15,
      httpStatus: 304,
      durationMs: expect.any(Number)
    })
    await cache.read(schedule)
    await tasks.shift()?.()
    expect(records('cache.updated')[1]).toMatchObject({
      cacheStatus: 'updated',
      reason: 'refresh',
      previousEtag: '"v1"',
      etag: '"v2"',
      count: 1,
      httpStatus: 200,
      durationMs: expect.any(Number)
    })

    await cache.read(schedule)
    await tasks.shift()?.()
    // Rejected data must retain the previous entries and validator in subsequent logs.
    expect(records('fetch.failed')[0]).toMatchObject({
      cacheStatus: 'retained',
      retainedCache: true,
      etag: '"v2"',
      count: 1
    })
    await cache.read(schedule)
    expect(records('cache.hit').at(-1)).toMatchObject({
      cacheStatus: 'hit',
      etag: '"v2"',
      count: 1
    })
    expect(records('cache.updated')).toHaveLength(2)
    expect(records('cache.hit')).toHaveLength(4)
    const logs = JSON.stringify([...info.mock.calls, ...error.mock.calls])
    expect(logs).not.toContain(url)
    expect(logs).not.toContain('signature=secret')
    expect(logs).not.toContain('[Object]')
    for (const call of [...info.mock.calls, ...error.mock.calls]) {
      expect(JSON.parse(call[2])).not.toHaveProperty('entries')
    }
    for (const item of manifest) {
      expect(logs).not.toContain(item.name)
      expect(logs).not.toContain(item.title)
      expect(logs).not.toContain(item.cover.file_name)
      expect(logs).not.toContain(item.case.file_name)
      expect(logs).not.toContain(item.case.sha256)
    }
    await tasks.shift()?.()
  })

  test('rejects an unsolicited 304 and logs cache events only through console', async () => {
    const info = spyOn(console, 'info').mockImplementation(() => {})
    const error = spyOn(console, 'error').mockImplementation(() => {})
    globalThis.fetch = mock(
      async () => new Response(null, { status: 304 })
    ) as unknown as typeof fetch
    await expect(createUseCaseManifestCache(url).read(() => {})).rejects.toThrow()
    expect(info).toHaveBeenCalled()
    expect(error).toHaveBeenCalled()
    expect(JSON.parse(error.mock.calls[0][2])).toMatchObject({
      cacheStatus: 'miss',
      retainedCache: false,
      count: 0,
      httpStatus: 304
    })
    expect(JSON.stringify(error.mock.calls)).not.toContain(url)
  })
})

test('normalizes optional YouTube video and retains covers for malformed media', () => {
  const [entry] = parseUseCaseManifest(manifest, url)
  expect(entry.video).toEqual({ type: 'youtube', id: 'p8qhSTLUpw0', title: manifest[0].title })
  for (const video of [
    null,
    {},
    { type: 'vimeo', file_path: 'https://youtu.be/p8qhSTLUpw0' },
    { type: 'youtube', file_path: 'https://youtube.com.evil.test/watch?v=p8qhSTLUpw0' },
    { type: 'youtube', file_path: 'javascript:alert(1)' },
    { type: 'youtube', file_path: 'https://youtu.be/invalid' }
  ]) {
    const [item] = parseUseCaseManifest([{ ...manifest[0], video }], url)
    expect(item.video).toBeUndefined()
    expect(item.preview?.image).toBe(entry.preview?.image)
  }
  for (const file_path of [
    'https://www.youtube.com/watch?v=p8qhSTLUpw0',
    'https://youtu.be/p8qhSTLUpw0?si=example',
    'https://youtube.com/shorts/p8qhSTLUpw0'
  ]) {
    expect(
      parseUseCaseManifest([{ ...manifest[0], video: { type: 'youtube', file_path } }], url)[0]
        .video?.id
    ).toBe('p8qhSTLUpw0')
  }
})

test('maps video metadata independently for any case without affecting cases without video', () => {
  const entries = parseUseCaseManifest(
    [
      manifest[0],
      {
        ...manifest[1],
        video: {
          type: 'youtube',
          file_path: 'https://youtu.be/abcdefghijk',
          file_name: 'Another case video'
        }
      },
      manifest[2]
    ],
    url
  )
  expect(entries[0].video?.id).toBe('p8qhSTLUpw0')
  expect(entries[1].video).toEqual({
    type: 'youtube',
    id: 'abcdefghijk',
    title: 'Another case video'
  })
  expect(entries[2].video).toBeUndefined()
  expect(entries.every((entry) => Boolean(entry.preview?.image))).toBe(true)
})

test('discovers versioned experiences across catalogs and resolves their published resource filenames', async () => {
  const { parseGuidedLab, parseUseCaseManifest } = await import('../../lib/use-case-manifest')
  const entries = (await import('../../mocks/fixtures/guided-labs')).guidedLabFixtures
  const base = 'https://example.test/public/manifest.json'
  const [entry] = parseUseCaseManifest(entries, base)
  const prefix = `https://example.test/public/${entry.slug}/experience/${entries[0].experience?.revision}`
  expect(entry.labManifestUrl).toBe(`${prefix}/lab.json`)
  const ordinary = { ...entries[0], catalog: 'Other', catalog_name: 'other' }
  expect(parseUseCaseManifest([ordinary], base)[0].labManifestUrl).toBe(entry.labManifestUrl)
  for (const experience of [undefined, { revision: '../escape' }, { revision: 1 }]) {
    expect(
      parseUseCaseManifest([{ ...entries[0], experience }], base)[0].labManifestUrl
    ).toBeUndefined()
  }
  const res = { bytes: 1, sha256: 'a'.repeat(64) }
  const descriptor = {
    entry: { ...res, file_name: 'Start here.html' },
    prompt: { ...res, file_name: 'brief.txt' }
  }
  if (!entry.labManifestUrl) throw new Error('Missing lab descriptor URL')
  expect(
    parseGuidedLab(
      {
        ...descriptor,
        assets: [{ ...res, file_name: 'introduction-preview.mp4' }]
      },
      entry.labManifestUrl
    ).previewUrl
  ).toBe(`${prefix}/introduction-preview.mp4`)
  expect(parseGuidedLab(descriptor, entry.labManifestUrl)).toEqual({
    entryUrl: `${prefix}/Start%20here.html`
  })
  expect(
    parseGuidedLab(
      {
        ...descriptor,
        screenshot: { ...res, file_name: 'Lab opening.png' }
      },
      entry.labManifestUrl
    ).screenshotUrl
  ).toBe(`${prefix}/Lab%20opening.png`)
  expect(() =>
    parseGuidedLab({ ...descriptor, entry: { ...res, file_name: '../outside.html' } }, base)
  ).toThrow()
  expect(parseGuidedLab({ entry: descriptor.entry }, base).entryUrl).toBe(
    'https://example.test/public/Start%20here.html'
  )
  expect(() => parseGuidedLab({}, base)).toThrow()
})
