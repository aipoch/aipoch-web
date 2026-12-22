import { expect, test } from 'bun:test'
import { HttpResponse, http } from 'msw'
import { indexNowFixture } from '../../mocks/fixtures'
import { mockIndexNow } from '../indexnow'

const sitemap = 'https://aipoch.com/sitemap.xml'
const keyFile = 'https://aipoch.com/indexnow.txt'
const endpoint = 'https://api.indexnow.org/indexnow'
const blog = 'https://aipoch.com/blog/news'
const page = (url: string, date = '') => `<url><loc>${url}</loc><lastmod>${date}</lastmod></url>`
const xml = (body: string) => http.get(sitemap, () => HttpResponse.xml(body))
const updated = xml(`<urlset>${page(blog)}</urlset>`)

test('baseline and unchanged runs only fetch the sitemap and log normally', async () => {
  using job = mockIndexNow()
  for (const message of ['Recorded 2', 'No new']) {
    const result = await job.run()
    expect(result).toMatchObject({ code: 0, requests: [sitemap], error: '' })
    expect(result.log).toStartWith(message)
  }
})

test('submits only new and newer public URLs and retains temporarily missing entries', async () => {
  using job = mockIndexNow()
  await job.run()
  const benchmark = indexNowFixture.pages[1].loc
  const changes = xml(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    ${page(benchmark, '2026-12-16T01:00:00+08:00')}${page(benchmark, '2026-11-16')}
    ${page(blog)}${page(blog)}${page('https://aipoch.com.evil.test/private')}
    ${page('https://user@aipoch.com/private')}${page(`${blog}?preview=1`)}${page(`${blog}#anchor`)}
  </urlset>`)
  const result = await job.run(changes)
  expect(result).toMatchObject({
    code: 0,
    error: '',
    requests: [sitemap, keyFile, endpoint],
    submissions: [[benchmark, blog]]
  })
  expect(result.log).toContain('HTTP 200')
  expect((await job.run(changes)).requests).toEqual([sitemap])
  expect((await job.run()).requests).toEqual([sitemap])
  expect(await Bun.file(job.snapshot).text()).not.toContain(indexNowFixture.key)
})

test('failures report an error, retain the snapshot and retry until accepted', async () => {
  using job = mockIndexNow()
  await job.run()
  const original = await Bun.file(job.snapshot).text()
  for (const override of [
    xml('<urlset>'),
    xml('<urlset/>'),
    http.get(keyFile, () => new HttpResponse(null, { status: 404 })),
    http.get(keyFile, () => HttpResponse.text('<html>bad key</html>')),
    http.post(endpoint, () => new HttpResponse(null, { status: 403 })),
    http.post(endpoint, () => new HttpResponse(null, { status: 429 }))
  ]) {
    const result = await job.run(override, updated)
    expect(result.code).toBe(1)
    expect(result.error).toStartWith('::error')
    expect(result.error).not.toContain(indexNowFixture.key)
    expect(await Bun.file(job.snapshot).text()).toBe(original)
  }
  const accepted = await job.run(
    updated,
    http.post(endpoint, () => new HttpResponse(null, { status: 202 }))
  )
  expect(accepted).toMatchObject({ code: 0, error: '', submissions: [[blog]] })
  expect(accepted.log).toContain('HTTP 202')
  expect((await job.run(updated)).requests).toEqual([sitemap])
}, 15000)

test('checkpoints accepted batches and retries just the remaining URLs', async () => {
  using job = mockIndexNow()
  await job.run()
  const many = xml(
    `<urlset>${Array.from({ length: 10001 }, (_, i) => page(`${blog}-${i}`)).join('')}</urlset>`
  )
  let calls = 0
  const partial = await job.run(
    many,
    http.post(endpoint, () => new HttpResponse(null, { status: ++calls === 1 ? 200 : 500 }))
  )
  expect(partial.code).toBe(1)
  expect(partial.submissions.map((batch) => batch.length)).toEqual([10000, 1])
  expect((await job.run(many)).submissions).toEqual([[`${blog}-10000`]])
}, 15000)
