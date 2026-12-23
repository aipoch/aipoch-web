import { expect, mock, spyOn, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { Header } from 'tar'
import { readArchive, readJson } from '../../lib/science-package/archive'
import {
  AttachmentMismatch,
  attachmentUrl,
  checkAttachmentDiscovery,
  discoverAttachments,
  downloadAttachmentArchive,
  noteReader,
  preflightAttachments,
  previewAttachmentBlob,
  previewAttachmentText,
  refreshAttachmentIndex
} from '../../lib/science-package/attachment-download'
import type { AttachmentFile, AttachmentIndex } from '../../lib/science-package/attachment-index'
import { readVerifiedPackage } from '../../lib/science-package/parse'
import { scienceAttachmentSample } from '../../mocks/fixtures/science-attachments'
import { packScience } from '../../mocks/fixtures/science-package'

const extractedBaseUrl = 'https://example.test/case/extracted/'
const identity = { projectId: 'project', sessionId: 'session' }
const source = {
  extractedBaseUrl,
  base: new URL('../attachment/', extractedBaseUrl).href,
  features: ['attachment'],
  identity
}
const imageBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const file: AttachmentFile = {
  id: 'att_image',
  name: '画像 #1 50%.png',
  originalName: 'image.png',
  size: imageBytes.byteLength,
  sha256: sha256(imageBytes),
  categoryId: null,
  mimeType: 'image/png',
  addedAt: '2026-12-06T00:00:00Z'
}
const index: AttachmentIndex = {
  schemaVersion: 1,
  ...identity,
  revision: 1,
  categories: [],
  files: [file]
}
const manifest = () =>
  Response.json({
    format: 'open-science-session',
    schemaVersion: 1,
    requiredFeatures: source.features,
    source: identity
  })

test('discovery requests only the extracted manifest', async () => {
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(manifest())
  try {
    expect(await discoverAttachments(extractedBaseUrl, new AbortController().signal)).toEqual(
      source
    )
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(String(fetch.mock.calls[0][0])).toBe(`${extractedBaseUrl}manifest.json`)
  } finally {
    fetch.mockRestore()
  }
})

test('preflight returns only a visible index verified for the expected session', async () => {
  const fetch = spyOn(globalThis, 'fetch')
  const check = () => preflightAttachments(extractedBaseUrl, new AbortController().signal, identity)
  try {
    fetch.mockResolvedValueOnce(manifest()).mockResolvedValueOnce(Response.json(index))
    expect(await check()).toEqual({ source, index })
    fetch.mockResolvedValueOnce(manifest())
    expect(
      await preflightAttachments(extractedBaseUrl, new AbortController().signal, {
        ...identity,
        sessionId: 'other'
      })
    ).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(3)
    for (const response of [
      new Response(null, { status: 404 }),
      new Response(null, { status: 503 }),
      new Response('invalid JSON'),
      Response.json({ ...index, sessionId: 'other' }),
      Response.json({ ...index, files: [] })
    ]) {
      fetch.mockResolvedValueOnce(manifest()).mockResolvedValueOnce(response)
      expect(await check()).toBeNull()
    }
    fetch.mockRejectedValueOnce(new TypeError('Network error'))
    expect(await check()).toBeNull()
    fetch
      .mockResolvedValueOnce(manifest())
      .mockRejectedValueOnce(new DOMException('Timeout', 'TimeoutError'))
    expect(await check()).toBeNull()
  } finally {
    fetch.mockRestore()
  }
})

test('preflight reports unexpected failures without exposing response details or logging cancellations', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {})
  const fetch = spyOn(globalThis, 'fetch')
  const check = (signal = new AbortController().signal) =>
    preflightAttachments(extractedBaseUrl, signal)
  try {
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }))
    expect(await check()).toBeNull()
    expect(await check(AbortSignal.abort())).toBeNull()
    fetch.mockRejectedValueOnce(new DOMException('Timeout', 'TimeoutError'))
    expect(await check()).toBeNull()
    expect(warn).not.toHaveBeenCalled()
    fetch
      .mockResolvedValueOnce(manifest())
      .mockRejectedValueOnce(new RangeError('private contents'))
    expect(await check()).toBeNull()
    expect(warn.mock.calls).toEqual([
      ['[use-case-attachments] preflight.failed', { stage: 'index', name: 'RangeError' }]
    ])
  } finally {
    fetch.mockRestore()
    warn.mockRestore()
  }
})

test('distinguishes unavailable discovery from a confirmed legacy manifest', async () => {
  const fetch = spyOn(globalThis, 'fetch')
  const check = () => checkAttachmentDiscovery(extractedBaseUrl, new AbortController().signal)
  try {
    fetch.mockResolvedValue(new Response(null, { status: 404 }))
    expect(await check()).toBe('missing')
    fetch.mockResolvedValue(Response.json({ format: 'open-science-session', schemaVersion: 1 }))
    expect(await check()).toBeNull()
    fetch.mockResolvedValue(
      Response.json({
        format: 'open-science-session',
        schemaVersion: 1,
        requiredFeatures: null
      })
    )
    await expect(
      checkAttachmentDiscovery(extractedBaseUrl, new AbortController().signal, true)
    ).rejects.toThrow(/invalid extracted package features/i)
  } finally {
    fetch.mockRestore()
  }
})

test('verifies fetched binary content and encodes the full attachment name', async () => {
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(imageBytes))
  const signal = new AbortController().signal
  const read = () => previewAttachmentBlob(source, file, signal)
  try {
    expect(new Uint8Array(await (await read()).arrayBuffer())).toEqual(imageBytes)
    expect(String(fetch.mock.calls[0][0])).toBe(`${source.base}${encodeURIComponent(file.name)}`)
    fetch.mockResolvedValue(new Response(new Uint8Array(imageBytes.byteLength)))
    await expect(read()).rejects.toBeInstanceOf(AttachmentMismatch)
    fetch.mockResolvedValue(new Response(new Uint8Array(imageBytes.byteLength + 1)))
    await expect(read()).rejects.toBeInstanceOf(AttachmentMismatch)
  } finally {
    fetch.mockRestore()
  }
})

test('cancelling an attachment preview cancels its pending response body', async () => {
  const cancel = mock(() => {})
  const response = new Response(new ReadableStream<Uint8Array>({ cancel }))
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(response)
  const controller = new AbortController()
  try {
    const preview = previewAttachmentBlob(source, file, controller.signal)
    const result = preview.catch((error: unknown) => error)
    await Bun.sleep(0)
    expect(fetch).toHaveBeenCalledTimes(1)
    controller.abort()
    expect(await result).toMatchObject({ name: 'AbortError' })
    expect(cancel).toHaveBeenCalledTimes(1)
  } finally {
    fetch.mockRestore()
  }
})

test('an oversized attachment cancels its body and preserves the mismatch when blob consumption wraps errors', async () => {
  const cancel = mock(() => {})
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(file.size + 1))
    },
    cancel
  })
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(stream))
  const consumeBlob = Response.prototype.blob
  const blob = spyOn(Response.prototype, 'blob').mockImplementation(async function (
    this: Response
  ) {
    try {
      return await consumeBlob.call(this)
    } catch {
      throw new TypeError('Failed to fetch')
    }
  })
  try {
    await expect(
      previewAttachmentBlob(source, file, new AbortController().signal)
    ).rejects.toBeInstanceOf(AttachmentMismatch)
    expect(cancel).toHaveBeenCalledTimes(1)
  } finally {
    blob.mockRestore()
    fetch.mockRestore()
  }
})

test('attachment preview preserves cancellation and other response body failures', async () => {
  const controller = new AbortController()
  const reason = new DOMException('Preview cancelled', 'AbortError')
  const networkError = new TypeError('The response body disconnected.')
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(imageBytes))
  const consumeBlob = Response.prototype.blob
  const consume = spyOn(Response.prototype, 'blob')
  const preview = () => previewAttachmentBlob(source, file, controller.signal)
  try {
    consume.mockImplementationOnce(async function (this: Response) {
      await consumeBlob.call(this)
      throw networkError
    })
    await expect(preview()).rejects.toBe(networkError)
    fetch.mockResolvedValue(new Response(new Uint8Array(file.size + 1)))
    consume.mockImplementationOnce(async function (this: Response) {
      try {
        return await consumeBlob.call(this)
      } catch {
        controller.abort(reason)
        throw networkError
      }
    })
    await expect(preview()).rejects.toBe(reason)
  } finally {
    consume.mockRestore()
    fetch.mockRestore()
  }
})

test('an aborted text preview discards the result of pending text decoding', async () => {
  const controller = new AbortController()
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(imageBytes))
  const text = spyOn(Blob.prototype, 'text').mockImplementation(async () => {
    controller.abort()
    return 'decoded'
  })
  try {
    await expect(previewAttachmentText(source, file, controller.signal)).rejects.toMatchObject({
      name: 'AbortError'
    })
  } finally {
    text.mockRestore()
    fetch.mockRestore()
  }
})

test('refresh keeps the same attachment ID even across renames and rejects another session', async () => {
  const fetch = spyOn(globalThis, 'fetch')
  const signal = new AbortController().signal
  const byName = { ...file, id: 'att_replacement' }
  const renamed = { ...file, name: 'renamed.png' }
  const next = { ...index, revision: 2, files: [byName, renamed] }
  try {
    fetch.mockResolvedValueOnce(manifest()).mockResolvedValueOnce(Response.json(next))
    const current = await refreshAttachmentIndex(source, index, signal)
    expect(current?.index?.files.find(({ id }) => id === file.id)).toEqual(renamed)
    expect(fetch.mock.calls.map((call) => call[1]?.cache)).toEqual(['reload', 'reload'])

    fetch
      .mockResolvedValueOnce(manifest())
      .mockResolvedValueOnce(Response.json({ ...next, sessionId: 'another-session' }))
    await expect(refreshAttachmentIndex(source, index, signal)).rejects.toThrow(/session/i)
  } finally {
    fetch.mockRestore()
  }
})

test('explicit archive fallback verifies published archive size, digest, and attachments', async () => {
  const archive = new Uint8Array(
    await Bun.file(
      new URL('../../mocks/fixtures/science-attachments/v1.science', import.meta.url)
    ).arrayBuffer()
  )
  const info = {
    url: 'https://example.test/release/example.science',
    importUrl: 'https://example.test/case/example.science',
    filename: 'example.science',
    sizeBytes: archive.length,
    sha256: sha256(archive)
  }
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(archive))
  const read = (expected = info, signal = new AbortController().signal) =>
    downloadAttachmentArchive(expected, signal)
  try {
    const result = await read()
    expect(
      result.attachments?.index.files.find(({ name }) => name === 'introduction.md')
    ).toMatchObject({ categoryId: null })
    expect(result.identity).toMatchObject({
      projectId: result.attachments?.index.projectId,
      sessionId: result.attachments?.index.sessionId
    })
    expect(fetch.mock.calls[0][0]).toBe(info.importUrl)
    fetch.mockResolvedValue(new Response(archive))
    await expect(read({ ...info, sha256: '0'.repeat(64) })).rejects.toThrow(/SHA-256 verification/)
    const controller = new AbortController()
    controller.abort()
    await expect(read(info, controller.signal)).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(2)
  } finally {
    fetch.mockRestore()
  }
})

test('rejects an archive index belonging to a different project or session', async () => {
  const sample = await scienceAttachmentSample(1)
  const files = Object.fromEntries(sample.files)
  const indexPath = 'attachment/attachment.json'
  const storedIndex = JSON.parse(files[indexPath].toString())
  const read = (changed: typeof files) =>
    readVerifiedPackage(new Blob([packScience(changed) as BlobPart]))

  for (const field of ['projectId', 'sessionId']) {
    await expect(
      read({
        ...files,
        [indexPath]: Buffer.from(JSON.stringify({ ...storedIndex, [field]: 'different' }))
      })
    ).rejects.toThrow(/attachment index belongs to a different session/i)
  }

  const storedSession = JSON.parse(files['session.json'].toString())
  const session = Buffer.from(
    JSON.stringify({ ...storedSession, session: { ...storedSession.session, id: 'different' } })
  )
  const manifest = JSON.parse(files['manifest.json'].toString())
  const entry = manifest.inventory.find(({ path }: { path: string }) => path === 'session.json')
  entry.sizeBytes = session.byteLength
  entry.checksum = sha256(session)
  await expect(
    read({
      ...files,
      'session.json': session,
      'manifest.json': Buffer.from(JSON.stringify(manifest))
    })
  ).rejects.toThrow(/package source identity mismatch/i)
})

test('rejects an oversized archive index at its header', async () => {
  const path = 'attachment/attachment.json'
  const header = Buffer.alloc(512)
  new Header({ path, type: 'File', size: 128 * 1024 ** 2 + 1 }).encode(header)

  await expect(readArchive(new Blob([gzipSync(header)]))).rejects.toThrow(
    /attachment.json exceeds the 128 MiB JSON limit/
  )
})

test('aborting archive metadata parsing cancels the pending JSON stream', async () => {
  const controller = new AbortController()
  const reason = new DOMException('Cancelled archive metadata', 'AbortError')
  const blob = new Blob(['{'])
  const cancel = mock(() => {})
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({ cancel })
  const open = spyOn(blob, 'stream').mockReturnValue(stream)
  try {
    const result = readJson({ blob, checksum: '' }, 'manifest.json', controller.signal).catch(
      (error: unknown) => error
    )
    await Bun.sleep(0)
    controller.abort(reason)
    expect(await Promise.race([result, Bun.sleep(100)])).toBe(reason)
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(stream.locked).toBe(false)
  } finally {
    open.mockRestore()
  }
})

test('uses the declared directory for the selected entry and leaves business URLs flat', () => {
  for (const name of ['introduction.html', 'introduction.md']) {
    const features = ['attachment-introduction-directory-v1']
    if (name.endsWith('.html')) features.push('attachment-introduction-html-v1')
    const directory = { ...source, features }
    expect(attachmentUrl(directory, file)).toBe(source.base + encodeURIComponent(file.name))
    expect(attachmentUrl(directory, { ...file, name })).toBe(`${source.base}introduction/${name}`)
    expect(attachmentUrl(source, { ...file, name })).toBe(`${source.base}${name}`)
  }
})

test('only a directory declaration enables relative CDN resources', async () => {
  const doc = await manifest().json()
  const fetch = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(manifest())
    .mockResolvedValueOnce(
      Response.json({
        ...doc,
        requiredFeatures: ['attachment', 'attachment-introduction-directory-v1']
      })
    )
    .mockResolvedValueOnce(new Response('image'))
  const signal = new AbortController().signal
  try {
    for (const enabled of [false, true]) {
      const result = await discoverAttachments(extractedBaseUrl, signal)
      if (!result) throw new Error('Missing attachment source')
      const read = noteReader(result.base, result.features)
      expect(read.hasDirectory).toBe(enabled)
      if (enabled) expect(await (await read('assets/logo.png', signal)).text()).toBe('image')
      else
        await expect(read('assets/logo.png', signal)).rejects.toThrow(
          'Missing introduction directory'
        )
    }
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(String(fetch.mock.calls[2][0])).toBe(`${source.base}introduction/assets/logo.png`)
  } finally {
    fetch.mockRestore()
  }
})
