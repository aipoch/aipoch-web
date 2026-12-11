import { expect, spyOn, test } from 'bun:test'
import { loadAttachmentTarget } from '../../lib/science-package/attachment-target'

const identity = { projectId: 'project', sessionId: 'session' }
const file = {
  id: 'att_report',
  name: 'report.pdf',
  originalName: 'report.pdf',
  categoryId: null,
  size: 4,
  sha256: 'f'.repeat(64),
  mimeType: 'application/pdf',
  addedAt: '2026-12-01T00:00:00Z'
}
const info = {
  url: 'https://example.test/case/pkg.science',
  filename: 'pkg.science',
  sizeBytes: 1,
  sha256: 'a'.repeat(64),
  extractedBaseUrl: 'https://example.test/case/extracted/'
}
const target = { ...identity, id: file.id, sha256: file.sha256 }

test('binds an independent attachment tab to the case session, file id and exact revision', async () => {
  const fetcher = spyOn(globalThis, 'fetch')
  try {
    for (const request of [
      target,
      { ...target, sessionId: 'other' },
      { ...target, sha256: 'b'.repeat(64) }
    ]) {
      fetcher.mockResolvedValueOnce(
        Response.json({
          format: 'open-science-session',
          schemaVersion: 1,
          requiredFeatures: ['attachment'],
          source: identity
        })
      )
      fetcher.mockResolvedValueOnce(
        Response.json({ ...identity, schemaVersion: 1, revision: 1, categories: [], files: [file] })
      )
      const pending = loadAttachmentTarget(info, request, new AbortController().signal)
      if (request === target) expect((await pending).file).toEqual(file)
      else await expect(pending).rejects.toThrow()
    }
    expect(fetcher).toHaveBeenCalledTimes(6)
  } finally {
    fetcher.mockRestore()
  }
})

test('opens an archive-only case on direct navigation and refresh', async () => {
  const { scienceAttachmentSample } = await import('../../mocks/fixtures/science-attachments')
  const archive = await scienceAttachmentSample(1)
  const indexBytes = archive.files.get('attachment/attachment.json')
  if (!indexBytes) throw new Error('Missing test index')
  const index = JSON.parse(indexBytes.toString())
  const file = index.files[0]
  const expected = archive.files.get(`attachment/${file.name}`)
  if (!expected) throw new Error('Missing test file')
  const locator = {
    projectId: index.projectId,
    sessionId: index.sessionId,
    id: file.id,
    sha256: file.sha256
  }
  const signal = new AbortController().signal
  const fetcher = spyOn(globalThis, 'fetch')
  try {
    for (const status of [404, 403]) {
      fetcher.mockResolvedValueOnce(new Response(null, { status }))
      fetcher.mockResolvedValueOnce(new Response(archive.bytes))
      const result = await loadAttachmentTarget(
        { ...info, sizeBytes: archive.sizeBytes, sha256: archive.sha256 },
        locator,
        signal
      )
      expect(await (await result.download(signal)).arrayBuffer()).toEqual(
        Uint8Array.from(expected).buffer
      )
    }
  } finally {
    fetcher.mockRestore()
  }
})

test('checks the downloaded content against the target digest on demand', async () => {
  const fetcher = spyOn(globalThis, 'fetch')
  const signal = new AbortController().signal
  try {
    fetcher.mockResolvedValueOnce(
      Response.json({
        format: 'open-science-session',
        schemaVersion: 1,
        requiredFeatures: ['attachment'],
        source: identity
      })
    )
    fetcher.mockResolvedValueOnce(
      Response.json({ ...identity, schemaVersion: 1, revision: 1, categories: [], files: [file] })
    )
    const loaded = await loadAttachmentTarget(info, target, signal)
    expect(fetcher).toHaveBeenCalledTimes(2)
    fetcher.mockResolvedValueOnce(new Response('oops'))
    await expect(loaded.download(signal)).rejects.toThrow('SHA-256')
  } finally {
    fetcher.mockRestore()
  }
})
