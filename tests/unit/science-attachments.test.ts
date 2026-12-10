import { expect, spyOn, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { Header, Pax } from 'tar'
import { readArchive } from '../../lib/science-package/archive'
import {
  discoverAttachments,
  loadAttachmentIndex,
  previewAttachmentText
} from '../../lib/science-package/attachment-download'
import {
  type AttachmentFile,
  type AttachmentIndex,
  parseAttachmentIndex
} from '../../lib/science-package/attachment-index'
import { readVerifiedPackage } from '../../lib/science-package/parse'
import { scienceAttachmentSample } from '../../mocks/fixtures/science-attachments'
import { packScience } from '../../mocks/fixtures/science-package'

const sample = new URL('../../mocks/fixtures/science-attachments/v1.science', import.meta.url)
const attachmentPath = 'attachment/测量 #1 50%.csv'

const attachmentFeatures = [
  'attachment',
  'attachment-resources-v1',
  'attachment-folders-v1',
  'attachment-capacity-v1'
]
const addedAt = '2026-12-07T12:00:00Z'
const payload = Buffer.from('Supplemental contents')
const sha256 = createHash('sha256').update(payload).digest('hex')

const attachment = (
  id: string,
  name: string,
  categoryId: string | null = null
): AttachmentFile => ({
  id: `att_${id}`,
  name,
  originalName: name,
  categoryId,
  size: payload.length,
  sha256,
  mimeType: 'text/plain',
  addedAt
})

const folders = [
  { id: 'cat_root', name: 'Evidence', createdAt: addedAt },
  { id: 'cat_branch', name: 'Evidence', createdAt: addedAt, parentId: 'cat_root' },
  { id: 'cat_sub', name: 'Sources', createdAt: addedAt, parentId: 'cat_branch' },
  { id: 'cat_leaf', name: 'Sources', createdAt: addedAt, parentId: 'cat_sub' }
]

const currentIndex = (projectId: string, sessionId: string) => ({
  schemaVersion: 1 as const,
  projectId,
  sessionId,
  revision: 1,
  categories: folders,
  files: [
    attachment('note', 'introduction.md'),
    attachment('legacy-name', 'attachment.md', 'cat_leaf'),
    ...Array.from({ length: 49 }, (_, i) => attachment(String(i), `source-${i}.txt`)),
    {
      ...attachment('resource', 'resource.zip'),
      resource: { kind: 'skill' as const, id: 'example-skill', name: 'Example skill' },
      resourceContentSha256: 'a'.repeat(64)
    }
  ]
})

test('verifies four-level folders, 51 ordinary files and resource digests in an archive', async () => {
  const sample = await scienceAttachmentSample(1)
  const files = Object.fromEntries(
    [...sample.files].filter(([path]) => !path.startsWith('attachment/'))
  )
  const manifest = JSON.parse(files['manifest.json'].toString())
  const index = currentIndex(manifest.source.projectId, manifest.source.sessionId)
  manifest.requiredFeatures = attachmentFeatures
  files['manifest.json'] = Buffer.from(JSON.stringify(manifest))
  files['attachment/attachment.json'] = Buffer.from(JSON.stringify(index))
  for (const file of index.files) files[`attachment/${file.name}`] = payload

  const { attachments } = await readVerifiedPackage(new Blob([packScience(files) as BlobPart]))
  expect(attachments?.index).toEqual(index)
  expect(await attachments?.files['att_legacy-name'].text()).toBe(payload.toString())
})

test('discovers a current extracted package and reads its index and flat payload on demand', async () => {
  const index = currentIndex('project', 'session')
  const base = 'https://example.test/case/extracted/'
  const fetch = spyOn(globalThis, 'fetch')
  fetch
    .mockResolvedValueOnce(
      Response.json({
        format: 'open-science-session',
        schemaVersion: 1,
        requiredFeatures: attachmentFeatures
      })
    )
    .mockResolvedValueOnce(Response.json(index))
    .mockResolvedValueOnce(new Response(payload))
  try {
    const signal = new AbortController().signal
    const source = await discoverAttachments(base, signal)
    if (!source) throw new Error('Expected extracted attachments')
    expect(fetch).toHaveBeenCalledTimes(1)
    const parsed = await loadAttachmentIndex(source.base, source.features, signal)
    expect(parsed).toEqual(index)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(await previewAttachmentText(source.base, parsed.files[1], signal)).toBe(
      payload.toString()
    )
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      `${base}manifest.json`,
      'https://example.test/case/attachment/attachment.json',
      'https://example.test/case/attachment/attachment.md'
    ])
  } finally {
    fetch.mockRestore()
  }
})

test('accepts legacy notes and allows attachment.md as a current resource file', () => {
  const legacy: AttachmentIndex = {
    schemaVersion: 1,
    projectId: 'project',
    sessionId: 'session',
    revision: 1,
    categories: folders,
    files: [
      attachment('old-note', 'attachment.md'),
      attachment('ordinary', 'introduction.md', 'cat_leaf')
    ]
  }
  expect(parseAttachmentIndex(legacy, ['attachment', 'attachment-folders-v1'])).toEqual(legacy)
  const current: AttachmentIndex = {
    ...legacy,
    categories: [],
    files: [
      attachment('new-note', 'introduction.md'),
      {
        ...attachment('resource', 'attachment.md'),
        resource: { kind: 'connector', id: 'example', name: 'Example connector' }
      }
    ]
  }
  expect(parseAttachmentIndex(current, attachmentFeatures.slice(0, 2))).toEqual(current)
})

test('requires an explicit legacy note before treating the new note name as ordinary', () => {
  const index = { ...currentIndex('project', 'session'), categories: [folders[0]] }
  for (const file of [
    attachment('mixed-case', 'Introduction.MD'),
    attachment('categorized', 'introduction.md', 'cat_root'),
    {
      ...attachment('resource', 'introduction.md'),
      resource: { kind: 'skill' as const, id: 'sample', name: 'Sample' }
    }
  ]) {
    const read = (files: AttachmentFile[]) =>
      parseAttachmentIndex(
        { ...index, files },
        'resource' in file ? attachmentFeatures.slice(0, 2) : ['attachment']
      )
    expect(() => read([file])).toThrow(/attachment index note/i)
    expect(() =>
      read([file, attachment('categorized-legacy', 'attachment.md', 'cat_root')])
    ).toThrow(/attachment index note/i)
    const files = [file, attachment('legacy-note', 'attachment.md')]
    expect(read(files).files).toEqual(files)
  }
})

test('only reads decomposed filenames in a legacy package and uses the original object key', async () => {
  const file = attachment('decomposed', 'café.csv'.normalize('NFD'))
  const index = { ...currentIndex('project', 'session'), categories: [], files: [file] }
  expect(() => parseAttachmentIndex(index, ['attachment'])).toThrow(/attachment index filename/i)

  const fetch = spyOn(globalThis, 'fetch')
  fetch
    .mockResolvedValueOnce(
      Response.json({
        ...index,
        files: [...index.files, attachment('legacy-note', 'attachment.md')]
      })
    )
    .mockResolvedValueOnce(new Response(payload))
  try {
    const base = 'https://example.test/case/attachment/'
    const signal = new AbortController().signal
    const parsed = await loadAttachmentIndex(base, ['attachment'], signal)
    expect(await previewAttachmentText(base, parsed.files[0], signal)).toBe(payload.toString())
    expect(String(fetch.mock.calls[1][0])).toBe(`${base}cafe%CC%81.csv`)
  } finally {
    fetch.mockRestore()
  }
})

test('rejects inconsistent declarations, invalid folder trees and bad resource digests', () => {
  const index = currentIndex('project', 'session')
  for (const feature of attachmentFeatures.slice(1)) {
    expect(() =>
      parseAttachmentIndex(
        index,
        attachmentFeatures.filter((value) => value !== feature)
      )
    ).toThrow(/declaration/i)
  }
  const changeFolders = (categories: typeof folders) =>
    parseAttachmentIndex({ ...index, categories }, attachmentFeatures)
  expect(() =>
    changeFolders([{ ...folders[0], parentId: 'cat_leaf' }, ...folders.slice(1)])
  ).toThrow(/attachment index/i)
  expect(() =>
    changeFolders([folders[0], { ...folders[1], parentId: 'cat_missing' }, ...folders.slice(2)])
  ).toThrow(/attachment index/i)
  expect(() =>
    changeFolders([...folders, { ...folders[3], id: 'cat_extra', parentId: 'cat_leaf' }])
  ).toThrow(/attachment index/i)
  expect(() =>
    changeFolders([...folders, { ...folders[3], id: 'cat_extra', name: 'sources' }])
  ).toThrow(/attachment index/i)
  expect(() =>
    parseAttachmentIndex(
      {
        ...index,
        files: [{ ...index.files[0], resourceContentSha256: 'bad' }, ...index.files.slice(1)]
      },
      attachmentFeatures
    )
  ).toThrow(/attachment index/i)
})

test('requires the extended-capacity flag only for 51–100 ordinary files', () => {
  const { projectId, sessionId, revision, schemaVersion } = currentIndex('project', 'session')
  const ordinary = Array.from({ length: 101 }, (_, i) => attachment(String(i), `file-${i}.txt`))
  const resources = Array.from({ length: 50 }, (_, i) => ({
    ...attachment(`resource-${i}`, `resource-${i}.zip`),
    resource: { kind: 'skill' as const, id: String(i), name: `Skill ${i}` }
  }))
  const read = (count: number, extended: boolean) =>
    parseAttachmentIndex(
      {
        projectId,
        sessionId,
        revision,
        schemaVersion,
        categories: [],
        files: [...ordinary.slice(0, count), ...resources]
      },
      extended
        ? ['attachment', 'attachment-resources-v1', 'attachment-capacity-v1']
        : attachmentFeatures.slice(0, 2)
    )
  expect(read(50, false).files).toHaveLength(100)
  expect(() => read(50, true)).toThrow(/capacity declaration/i)
  expect(() => read(51, false)).toThrow(/capacity declaration/i)
  expect(read(100, true).files).toHaveLength(150)
  expect(() => read(101, true)).toThrow(/attachment index/i)
})

test('rejects attachment subfeatures without attachment in either transport', async () => {
  const sample = await scienceAttachmentSample(1)
  const files = Object.fromEntries(
    [...sample.files].filter(([path]) => !path.startsWith('attachment/'))
  )
  const manifest = JSON.parse(files['manifest.json'].toString())
  const fetch = spyOn(globalThis, 'fetch')
  try {
    for (const feature of attachmentFeatures.slice(1)) {
      manifest.requiredFeatures = [feature]
      files['manifest.json'] = Buffer.from(JSON.stringify(manifest))
      fetch.mockResolvedValue(Response.json(manifest))
      await expect(
        discoverAttachments('https://example.test/case/extracted/', new AbortController().signal)
      ).rejects.toThrow(/attachment feature declaration/i)
      await expect(readVerifiedPackage(new Blob([packScience(files) as BlobPart]))).rejects.toThrow(
        /attachment feature declaration/i
      )
    }
  } finally {
    fetch.mockRestore()
  }
})

test('verifies Science attachments and preserves the UTF-8 PAX filename', async () => {
  const result = await readVerifiedPackage(Bun.file(sample))
  expect(await result.objects.get(attachmentPath)?.blob.text()).toContain('A,17')
  expect(result.objects.has('attachment/attachment.json')).toBe(true)
})

test('rejects modified or undeclared attachment bytes in the archive', async () => {
  const { objects } = await readVerifiedPackage(Bun.file(sample))
  const files = Object.fromEntries(
    await Promise.all(
      [...objects].map(async ([path, { blob }]) => [path, new Uint8Array(await blob.arrayBuffer())])
    )
  )
  const read = (entries: typeof files) =>
    readVerifiedPackage(new Blob([packScience(entries) as BlobPart]))
  await expect(read({ ...files, [attachmentPath]: new Uint8Array(23) })).rejects.toThrow(
    /attachment.*verification/i
  )
  await expect(read({ ...files, 'attachment/extra.txt': new Uint8Array() })).rejects.toThrow(
    /unverified archive entry/i
  )
})

test('reads long attachment names with the desktop tar writer’s ustar prefix and PAX encoding', async () => {
  const names = [`${'a'.repeat(95)}.txt`, `${'文'.repeat(80)} #%.txt`]
  const data = Buffer.from('Attachment')
  const members = names.map((name) => {
    const path = `attachment/${name}`
    const block = Buffer.alloc(512)
    const header = new Header({ path, type: 'File', size: data.length, mode: 0o644 })
    const extended = header.encode(block)
      ? new Pax({ path, size: data.length }).encode()
      : undefined
    return Buffer.concat([
      extended ?? Buffer.alloc(0),
      block,
      data,
      Buffer.alloc(512 - data.length)
    ])
  })
  const archive = gzipSync(Buffer.concat([...members, Buffer.alloc(1024)]))
  const entries = await readArchive(new Blob([archive]))
  expect([...entries.keys()]).toEqual(names.map((name) => `attachment/${name}`))
})

test('keeps a known attachment source retryable when its discovery document is unavailable', async () => {
  const request = spyOn(globalThis, 'fetch')
  const signal = new AbortController().signal
  const base = 'https://example.test/case/extracted/'
  try {
    for (const status of [403, 404]) {
      request.mockResolvedValue(new Response(null, { status }))
      expect(await discoverAttachments(base, signal)).toBeNull()
      await expect(discoverAttachments(base, signal, true)).rejects.toThrow(`HTTP ${status}`)
    }
    request.mockResolvedValue(Response.json({ format: 'open-science-session', schemaVersion: 1 }))
    expect(await discoverAttachments(base, signal, true)).toBeNull()
  } finally {
    request.mockRestore()
  }
})

test('replays attachments alongside inventory-backed film and log evidence', async () => {
  const sample = await scienceAttachmentSample(1)
  const files = Object.fromEntries(sample.files)
  const manifest = JSON.parse(files['manifest.json'].toString())
  const contents = Buffer.from('example evidence')
  const checksum = createHash('sha256').update(contents).digest('hex')
  const path = `objects/${checksum}`
  manifest.inventory.push({
    path,
    storageKey: 'execution-file-evidence/p/s/log.txt',
    kind: 'file',
    sizeBytes: contents.length,
    checksum
  })
  manifest.requiredFeatures.push('research-film', 'log-evidence', 'compute-log-evidence')
  files[path] = contents
  const read = () => {
    files['manifest.json'] = Buffer.from(JSON.stringify(manifest))
    return readVerifiedPackage(new Blob([packScience(files) as BlobPart]))
  }
  expect((await read()).attachments?.index.resourceReferences).toHaveLength(1)
  files[path] = Buffer.alloc(contents.length)
  await expect(read()).rejects.toThrow(/inventory verification failed/i)
  files[path] = contents
  for (const unsupported of [
    'scene-video-film',
    'web-evidence-v2',
    'web-restricted-result-v1',
    'web-search-operations-v1',
    'future-feature'
  ]) {
    manifest.requiredFeatures.push(unsupported)
    await expect(read()).rejects.toThrow(`Unsupported required feature: ${unsupported}`)
    manifest.requiredFeatures.pop()
  }
})
