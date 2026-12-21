import { expect, test } from 'bun:test'
import {
  attachmentHtmlParts,
  HtmlIntroductionComplexityError
} from '@/app/(commonLayout)/open-science/use-cases/_components/attachment-html-document'
import {
  MAX_HTML_INTRODUCTION_BYTES,
  readHtmlIntroduction
} from '@/lib/science-package/attachment-download'
import { INTRODUCTION_ASSET_READ_CONCURRENCY } from '@/lib/science-package/introduction-assets'
import type { AttachmentFile, AttachmentIndex } from '@/lib/science-package/attachment-index'

const bitmap: AttachmentFile = {
  id: 'att_bitmap',
  name: 'plot.bmp',
  originalName: 'plot.bmp',
  categoryId: null,
  mimeType: 'application/octet-stream',
  size: 1,
  sha256: '0'.repeat(64),
  addedAt: '2026-12-14T00:00:00Z'
}
const index: AttachmentIndex = {
  schemaVersion: 1,
  revision: 1,
  projectId: 'project',
  sessionId: 'session',
  introductionFormat: 'html',
  categories: [],
  files: [bitmap]
}
const signal = new AbortController().signal

test('HTML image preparation preserves authored source and reads equivalent BMP paths once', async () => {
  const sources = ['plot.bmp', './plot.bmp', 'attachment/plot.bmp', './attachment/plot.bmp']
  const prefix =
    '<!doctype html><html lang="en"><script>const sample = \'<img src="plot.bmp">\'</script>'
  const html = `${prefix}${sources.map((src) => `<img src='${src}' alt="Plot">`).join('')}</html>`
  const read: AttachmentFile[] = []
  const parts = await attachmentHtmlParts(
    html,
    index,
    'att_note',
    async (file) => {
      read.push(file)
      return new Blob(['x'])
    },
    signal
  )
  const images = parts.filter((part) => typeof part !== 'string')
  expect(read).toEqual([bitmap])
  expect(images).toHaveLength(4)
  expect(new Set(images).size).toBe(1)
  expect(images[0].blob.type).toBe('image/bmp')
  expect(
    parts.map((part) => (typeof part === 'string' ? part : 'src="blob:example"')).join('')
  ).toBe(`${prefix}${'<img src="blob:example" alt="Plot">'.repeat(sources.length)}</html>`)
})

test('removes unverified srcset candidates from all images, in either attribute order', async () => {
  const candidate = 'https://example.invalid/alternate.bmp 2x'
  const unrelated = `<img src="unlisted.bmp" srcset="${candidate}">`
  const html = `<img srcset="${candidate}" src="plot.bmp"><img src="./plot.bmp" srcset="${candidate}">${unrelated}`
  const parts = await attachmentHtmlParts(
    html,
    index,
    'att_note',
    async () => new Blob(['x']),
    signal
  )
  const rewritten = parts
    .map((part) => (typeof part === 'string' ? part : 'src="blob:verified"'))
    .join('')
  expect(rewritten.match(/src="blob:verified"/g)).toHaveLength(2)
  expect(rewritten).not.toContain('srcset=')
  expect(rewritten).not.toContain(candidate)
})

test('HTML preparation rejects excessive initial width and depth before reading package images', async () => {
  const read = async () => {
    throw new Error('Images must not be read for an over-budget document.')
  }
  for (const html of ['<br>'.repeat(20_001), '<div>'.repeat(65)]) {
    await expect(
      attachmentHtmlParts(`<img src="plot.bmp">${html}`, index, 'att_note', read, signal)
    ).rejects.toBeInstanceOf(HtmlIntroductionComplexityError)
  }
})

test('preserves a full-size inline script and image offsets across parser text runs', async () => {
  const prefix = '<!doctype html><pre>\n猫 &amp; seed</pre><script>const data="'
  const suffix = '"</script><template><img src="plot.bmp"></template><img src="plot.bmp">'
  const html =
    prefix + 'a'.repeat(MAX_HTML_INTRODUCTION_BYTES - Buffer.byteLength(prefix + suffix)) + suffix
  const parts = await attachmentHtmlParts(
    html,
    index,
    'att_note',
    async () => new Blob(['x']),
    signal
  )
  expect(parts).toHaveLength(3)
  expect(parts[0] === html.slice(0, html.lastIndexOf('src='))).toBe(true)
  expect(parts[1]).toMatchObject({ fileId: bitmap.id })
  expect(parts[2]).toBe('>')
})

test('reads HTML as strict UTF-8 at exactly eight MiB and rejects one extra byte', async () => {
  const source = `${'测'.repeat(Math.floor(MAX_HTML_INTRODUCTION_BYTES / 3))}ab`
  const blob = new Blob([source])
  expect(blob.size).toBe(MAX_HTML_INTRODUCTION_BYTES)
  expect(await readHtmlIntroduction(blob, signal)).toBe(source)
  await expect(readHtmlIntroduction(new Blob([blob, '.']), signal)).rejects.toThrow(/8 MiB/)
  await expect(readHtmlIntroduction(new Blob([Uint8Array.of(0xff)]), signal)).rejects.toThrow()
})

test('prepares stylesheet dependencies, data and scripts separately from same-name business images', async () => {
  const asset = (path: string, mimeType: string): AttachmentFile => ({
    ...bitmap,
    id: `att_${path.split('/')[0]}`,
    name: path,
    introductionPath: path,
    mimeType
  })
  const assets = [
    asset('images/plot.png', 'image/png'),
    asset('styles/main.css', 'text/css'),
    asset('data/series.json', 'application/json'),
    asset('scripts/main.js', 'text/javascript')
  ]
  const files = [{ ...bitmap, name: 'plot.png' }]
  const contents: Record<string, string> = {
    'images/plot.png': 'mark',
    'styles/main.css': 'b{background:url(../images/plot.png)}',
    'data/series.json': '[1,2]',
    'scripts/main.js': 'void 0',
    'plot.png': 'data'
  }
  const prepare = (html: string) =>
    attachmentHtmlParts(
      html,
      { ...index, files, introductionAssets: assets },
      'att_note',
      async (file) => new Blob([contents[file.name]]),
      signal
    )
  const parts = await prepare(
    '<link rel="stylesheet" href="./styles/main.css"><script defer src="./scripts/main.js"></script><img src="./images/plot.png"><img src="./plot.png">'
  )
  const members = parts.filter((p) => typeof p !== 'string')
  expect(members).toMatchObject([
    { asset: 'images/plot.png', as: 'image' },
    { asset: 'data/series.json', as: 'text', text: '[1,2]' },
    {
      asset: 'styles/main.css',
      as: 'href',
      css: ['b{background:', { path: 'images/plot.png' }, '}']
    },
    { asset: 'scripts/main.js', as: 'src' },
    { asset: 'images/plot.png', as: 'src' },
    { fileId: bitmap.id }
  ])
  expect(await members[4].blob.text()).toBe('mark')
  expect(await members[5].blob.text()).toBe('data')
  await expect(prepare('<script src="./plot.png"></script>')).rejects.toThrow(/dependency/)
  await expect(prepare('<img src="./images/missing.png">')).rejects.toThrow(/dependency/)
})

test('reads many introduction assets with bounded concurrency and preserves order', async () => {
  const assets = Array.from({ length: INTRODUCTION_ASSET_READ_CONCURRENCY * 4 }, (_, index) => ({
    ...bitmap,
    id: `att_asset_${index}`,
    name: `data/${index}.json`,
    originalName: `${index}.json`,
    mimeType: 'application/json' as const,
    size: 2,
    introductionPath: `data/${index}.json`
  }))
  let active = 0
  let peak = 0
  const parts = await attachmentHtmlParts(
    '<p>slow assets</p>',
    { ...index, introductionAssets: assets },
    'att_note',
    async (file) => {
      active++
      peak = Math.max(peak, active)
      await Bun.sleep(10)
      active--
      return new Blob([file.name])
    },
    new AbortController().signal
  )
  expect(peak).toBeGreaterThan(1)
  expect(peak).toBeLessThanOrEqual(INTRODUCTION_ASSET_READ_CONCURRENCY)
  expect(
    parts
      .filter(
        (part): part is { asset: string; blob: Blob; as: 'text'; text: string } =>
          typeof part !== 'string' &&
          'as' in part &&
          part.as === 'text' &&
          typeof part.text === 'string'
      )
      .map((part) => part.text)
  ).toEqual(assets.map((asset) => asset.name))
})

test('does not start more introduction reads after cancellation', async () => {
  const assets = Array.from({ length: INTRODUCTION_ASSET_READ_CONCURRENCY * 2 }, (_, index) => ({
    ...bitmap,
    id: `att_cancel_${index}`,
    name: `data/cancel-${index}.json`,
    originalName: `cancel-${index}.json`,
    mimeType: 'application/json' as const,
    size: 2,
    introductionPath: `data/cancel-${index}.json`
  }))
  const controller = new AbortController()
  const pending: Array<() => void> = []
  let calls = 0
  const task = attachmentHtmlParts(
    '<p>cancel</p>',
    { ...index, introductionAssets: assets },
    'att_note',
    async () => {
      calls++
      await new Promise<void>((resolve) => pending.push(resolve))
      return new Blob(['{}'])
    },
    controller.signal
  )
  for (let attempt = 0; calls < INTRODUCTION_ASSET_READ_CONCURRENCY && attempt < 100; attempt++)
    await Bun.sleep(0)
  expect(calls).toBe(INTRODUCTION_ASSET_READ_CONCURRENCY)
  controller.abort()
  pending.forEach((resolve) => {
    resolve()
  })
  await expect(task).rejects.toThrow()
  expect(calls).toBe(INTRODUCTION_ASSET_READ_CONCURRENCY)
})
