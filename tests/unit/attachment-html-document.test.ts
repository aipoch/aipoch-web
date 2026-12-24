import { expect, test } from 'bun:test'
import {
  attachmentHtmlParts,
  HtmlIntroductionComplexityError
} from '@/app/(commonLayout)/open-science/use-cases/_components/attachment-html-document'
import { createNoteImages } from '@/app/(commonLayout)/open-science/use-cases/_components/attachment-note-images'
import {
  MAX_HTML_INTRODUCTION_BYTES,
  noteReader,
  readHtmlIntroduction
} from '@/lib/science-package/attachment-download'
import type { AttachmentFile, AttachmentIndex } from '@/lib/science-package/attachment-index'
import {
  INTRODUCTION_ASSET_READ_CONCURRENCY,
  introductionPreviewReader
} from '@/lib/science-package/introduction-assets'
import { introductionRequests } from '@/lib/science-package/introduction-runtime'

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
      if (typeof file !== 'string') read.push(file)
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
  const files = [{ ...bitmap, name: 'plot.png' }]
  const contents: Record<string, string> = {
    'images/plot.png': 'mark',
    'styles/main.css':
      'b{background:url(../images/plot.png)}@font-face{src:url(../fonts/inter.woff2)}',
    'fonts/inter.woff2': 'font',
    'scripts/main.js': 'void 0',
    'plot.png': 'data'
  }
  const prepare = (html: string) =>
    attachmentHtmlParts(
      html,
      { ...index, files },
      'att_note',
      async (file) => {
        const name = typeof file === 'string' ? file : file.name
        if (!contents[name]) throw new Error('Missing dependency')
        return new Blob([contents[name]])
      },
      signal
    )
  const parts = await prepare(
    '<link rel="stylesheet" href="./styles/main.css"><script defer src="./scripts/main.js"></script><img src="./images/plot.png"><img src="./plot.png">'
  )
  const members = parts.filter((p) => typeof p !== 'string')
  expect(members).toMatchObject([
    { asset: 'images/plot.png', as: 'image' },
    { asset: 'fonts/inter.woff2', as: 'font' },
    {
      asset: 'styles/main.css',
      as: 'href',
      css: [
        'b{background:',
        { path: 'images/plot.png' },
        '}@font-face{src:',
        { path: 'fonts/inter.woff2' },
        '}'
      ]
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
  const assets = Array.from(
    { length: INTRODUCTION_ASSET_READ_CONCURRENCY * 4 },
    (_, i) => `assets/${i}.png`
  )
  let active = 0
  let peak = 0
  const parts = await attachmentHtmlParts(
    assets.map((path) => `<img src="${path}">`).join(''),
    index,
    'att_note',
    async (file) => {
      active++
      peak = Math.max(peak, active)
      await Bun.sleep(10)
      active--
      return new Blob([String(file)])
    },
    new AbortController().signal
  )
  expect(peak).toBeGreaterThan(1)
  expect(peak).toBeLessThanOrEqual(INTRODUCTION_ASSET_READ_CONCURRENCY)
  expect(
    parts.flatMap((part) =>
      typeof part !== 'string' && 'as' in part && part.as === 'image' ? [part.asset] : []
    )
  ).toEqual(assets)
})

test('does not start more introduction reads after cancellation', async () => {
  const assets = Array.from(
    { length: INTRODUCTION_ASSET_READ_CONCURRENCY * 2 },
    (_, i) => `assets/${i}.png`
  )
  const controller = new AbortController()
  const pending: Array<() => void> = []
  let calls = 0
  const task = attachmentHtmlParts(
    assets.map((path) => `<img src="${path}">`).join(''),
    index,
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

test('queues dynamic reads, delivers every reply and preserves inert legacy styles', async () => {
  let active = 0,
    peak = 0
  const replies = new Map<number, string>()
  const { promise, resolve } = Promise.withResolvers<void>()
  const request = introductionRequests(
    'preview',
    signal,
    introductionPreviewReader(async (path) => {
      peak = Math.max(peak, ++active)
      await Bun.sleep(2)
      active--
      return new Blob([path])
    })
  )
  const port = {
    postMessage: ({ serial, value }: { serial: number; value: string }) => {
      replies.set(serial, value)
      if (replies.size === 20) resolve()
    }
  } as MessagePort
  for (let serial = 1; serial <= 20; serial++)
    request(
      { type: 'asset', serial, nonce: 'preview', path: `data/${serial}.json`, image: false },
      port
    )
  await promise
  expect(peak).toBe(INTRODUCTION_ASSET_READ_CONCURRENCY)
  for (let i = 1; i <= 20; i++) expect(replies.get(i)).toBe(`data/${i}.json`)
  const content = '<style>@import "legacy.css";body{background:url(./logo.png)}</style><p>Notes</p>'
  expect(await attachmentHtmlParts(content, index, 'att_note', noteReader({}), signal)).toEqual([
    content
  ])
})

function directoryImages() {
  const image = new Blob([new Uint8Array(16 * 1024 ** 2)])
  const paths = Array.from({ length: 9 }, (_, i) => `img/${i}.png`)
  const read = noteReader({
    ...Object.fromEntries(paths.map((path) => [`attachment/introduction/${path}`, image])),
    [bitmap.id]: new Blob(['x'])
  })
  return { paths, read }
}

test('caps directory assets per HTML preview and starts a fresh budget for each document', async () => {
  const { paths, read } = directoryImages()
  const render = (names: string[]) =>
    attachmentHtmlParts(
      names.map((path) => `<img src="${path}">`).join(''),
      index,
      'att_note',
      read,
      signal
    )
  await expect(render(paths)).rejects.toThrow(/budget/)
  await render([...paths.slice(0, 8), paths[0]])
})

test('Markdown directory images share one budget, independent of business files and the next note', async () => {
  const { paths, read } = directoryImages()
  const images = createNoteImages(read)
  try {
    await Promise.all(paths.slice(0, 8).map(images.url))
    await images.url(paths[0])
    await expect(images.url(paths[8])).rejects.toThrow(/budget/)
    expect((await images.blob(bitmap))?.size).toBe(1)
    images.clear()
    await images.url(paths[8])
  } finally {
    images.clear()
  }
})

test('a failed dynamic decode releases its bytes before retrying in a full preview', async () => {
  const image = new Blob([new Uint8Array(16 * 1024 ** 2)])
  let invalid = true
  const source = async (path: string | AttachmentFile) => {
    if (path === 'img/7.png') return image.slice(1)
    if (path !== 'data/a.txt') return image
    const blob = new Blob([invalid ? Uint8Array.of(255) : 'a'])
    invalid = false
    return blob
  }
  const read = introductionPreviewReader(source)
  const request = introductionRequests('preview', signal, read)
  const text = (serial: number) =>
    new Promise<string | undefined>((resolve) => {
      request({ type: 'asset', serial, nonce: 'preview', path: 'data/a.txt', image: false }, {
        postMessage: ({ value }: { value?: string }) => resolve(value)
      } as MessagePort)
    })
  expect(await text(1)).toBeUndefined()
  await attachmentHtmlParts(
    Array.from({ length: 8 }, (_, i) => `<img src="img/${i}.png">`).join(''),
    index,
    'att_note',
    source,
    signal,
    undefined,
    read
  )
  expect(await text(2)).toBe('a')
  expect(await text(3)).toBeUndefined()
})

test('a failed Markdown resource can be retried without clearing the note', async () => {
  let attempts = 0
  const images = createNoteImages(async () => {
    if (!attempts++) throw new Error('interrupted')
    return new Blob(['x'])
  })
  try {
    await expect(images.url('img/a.png')).rejects.toThrow('interrupted')
    await images.url('img/a.png')
  } finally {
    images.clear()
  }
})
