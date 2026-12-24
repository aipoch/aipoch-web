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
  parseAttachmentIndex
} from '../../lib/science-package/attachment-index'
import { parsePackage, readVerifiedPackage } from '../../lib/science-package/parse'
import {
  readScienceFixture,
  scienceAttachmentSample
} from '../../mocks/fixtures/science-attachments'
import { digest, packScience } from '../../mocks/fixtures/science-package'

const sample = new URL('../../mocks/fixtures/science-attachments/v1.science', import.meta.url)
const attachmentPath = 'attachment/测量 #1 50%.csv'

const attachmentFeatures = [
  'attachment',
  'attachment-resources-v1',
  'attachment-folders-v1',
  'attachment-capacity-v1'
]
const directoryFeature = 'attachment-introduction-directory-v1'
const htmlFeature = 'attachment-introduction-html-v1'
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
    attachment('markdown-file', 'attachment.md', 'cat_leaf'),
    ...Array.from({ length: 49 }, (_, i) => attachment(String(i), `source-${i}.txt`)),
    {
      ...attachment('resource', 'resource.zip'),
      resource: { kind: 'skill' as const, id: 'example-skill', name: 'Example skill' },
      resourceContentSha256: 'a'.repeat(64)
    }
  ]
})

function fullIndex(projectId: string, sessionId: string) {
  const index = currentIndex(projectId, sessionId)
  for (let n = 51; n < 1000; n++) index.files.push(attachment(String(n), `source-${n}.txt`))
  return index
}

test('verifies four-level folders, 1,000 ordinary files and resource digests in an archive', async () => {
  const sample = await scienceAttachmentSample(1)
  const files = Object.fromEntries(
    [...sample.files].filter(([path]) => !path.startsWith('attachment/'))
  )
  const manifest = JSON.parse(files['manifest.json'].toString())
  const index = fullIndex(manifest.source.projectId, manifest.source.sessionId)
  const zip = Buffer.from(
    await Bun.file('mocks/fixtures/science-detail-attachments/demo.zip').bytes()
  )
  index.files.push({
    ...attachment('demo', 'bundle.bin'),
    originalName: 'Demo.ZIP',
    size: zip.length,
    sha256: digest(zip),
    resource: { kind: 'connector', id: 'demo', name: 'Demo' }
  })
  manifest.requiredFeatures = [...attachmentFeatures, 'attachment-connector-zip-v1']
  files['manifest.json'] = Buffer.from(JSON.stringify(manifest))
  files['attachment/attachment.json'] = Buffer.from(JSON.stringify(index))
  for (const file of index.files) files[`attachment/${file.name}`] = payload

  files['attachment/bundle.bin'] = zip
  const read = () => readVerifiedPackage(new Blob([packScience(files) as BlobPart]))
  const { attachments } = await read()
  expect(attachments?.index).toEqual(index)
  expect(await attachments?.files['att_markdown-file'].text()).toBe(payload.toString())
  files['attachment/bundle.bin'] = Buffer.alloc(zip.length)
  await expect(read()).rejects.toThrow('Attachment verification failed: attachment/bundle.bin')
})

test('discovers a current extracted package and reads its index and flat payload on demand', async () => {
  const index = fullIndex('project', 'session')
  const base = 'https://example.test/case/extracted/'
  const fetch = spyOn(globalThis, 'fetch')
  fetch
    .mockResolvedValueOnce(
      Response.json({
        format: 'open-science-session',
        schemaVersion: 1,
        requiredFeatures: attachmentFeatures,
        source: { projectId: index.projectId, sessionId: index.sessionId }
      })
    )
    .mockResolvedValueOnce(Response.json(index))
    .mockResolvedValueOnce(new Response(payload))
  try {
    const signal = new AbortController().signal
    const source = await discoverAttachments(base, signal)
    if (!source) throw new Error('Expected extracted attachments')
    expect(fetch).toHaveBeenCalledTimes(1)
    const parsed = await loadAttachmentIndex(source, signal)
    expect(parsed).toEqual(index)
    if (!parsed) throw new Error('Expected a visible attachment index')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(await previewAttachmentText(source, parsed.files[1], signal)).toBe(payload.toString())
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      `${base}manifest.json`,
      'https://example.test/case/attachment/attachment.json',
      'https://example.test/case/attachment/attachment.md'
    ])
  } finally {
    fetch.mockRestore()
  }
})

test('checks the Connector ZIP feature against the original resource before projection', async () => {
  const index = currentIndex('project', 'session')
  const connector = {
    ...attachment('connector', 'Introduction.HTML'),
    originalName: 'Bundle.ZIP',
    resource: { kind: 'connector' as const, id: 'demo', name: 'Demo' }
  }
  const raw = { ...index, files: [...index.files, connector] }
  const features = [...attachmentFeatures, 'attachment-connector-zip-v1']
  expect(() => parseAttachmentIndex(index, features)).toThrow(/Connector/)
  expect(() => parseAttachmentIndex(raw, attachmentFeatures)).toThrow(/Connector/)
  const source = {
    identity: index,
    features,
    base: 'https://example.test/attachment/',
    extractedBaseUrl: 'https://example.test/extracted/'
  }
  const fetch = spyOn(globalThis, 'fetch')
  try {
    fetch.mockResolvedValueOnce(Response.json(raw)).mockResolvedValueOnce(Response.json(raw))
    const signal = new AbortController().signal
    expect(await loadAttachmentIndex(source, signal)).toEqual(index)
    await expect(
      loadAttachmentIndex({ ...source, features: attachmentFeatures }, signal)
    ).rejects.toThrow(/Connector/)
  } finally {
    fetch.mockRestore()
  }
})

test('allows attachment.md as a regular file or resource', () => {
  const raw = { ...currentIndex('project', 'session'), categories: [] }
  const note = attachment('note', 'introduction.md')
  const file = attachment('ordinary', 'attachment.md')
  for (const files of [[file], [note, file]]) {
    const index = { ...raw, files }
    expect(parseAttachmentIndex(index, ['attachment'])).toEqual(index)
  }
  const resource = {
    ...file,
    resource: { kind: 'connector' as const, id: 'example', name: 'Example connector' }
  }
  const index = { ...raw, files: [note, resource] }
  expect(parseAttachmentIndex(index, attachmentFeatures.slice(0, 2))).toEqual(index)
})

test.each([
  ['mixed case', attachment('mixed-case', 'Introduction.MD')],
  ['categorized', attachment('categorized', 'introduction.md', 'cat_root')],
  [
    'resource',
    {
      ...attachment('resource', 'introduction.md'),
      resource: { kind: 'skill' as const, id: 'sample', name: 'Sample' }
    }
  ]
] as const)('rejects invalid introduction entries even with a root attachment.md (%s)', (_, file) => {
  const index = {
    ...currentIndex('project', 'session'),
    categories: [folders[0]],
    files: [file, attachment('ordinary', 'attachment.md')]
  }
  const features = 'resource' in file ? attachmentFeatures.slice(0, 2) : ['attachment']
  expect(() => parseAttachmentIndex(index, features)).toThrow(/invalid attachment index/i)
})

test('rejects decomposed filenames even with a root attachment.md', async () => {
  const file = attachment('decomposed', 'café.csv'.normalize('NFD'))
  const index = {
    ...currentIndex('project', 'session'),
    categories: [],
    files: [file, attachment('ordinary', 'attachment.md')]
  }
  expect(() => parseAttachmentIndex(index, ['attachment'])).toThrow(/invalid attachment index/i)

  const archive = packScience({ [`attachment/${file.name}`]: payload })
  await expect(readArchive(new Blob([archive as BlobPart]))).rejects.toThrow(/attachment/i)
})

test.each([
  '2026-12-07T12:00Z',
  '2026-12-07T12:00:00+0230',
  '2026-02-29T12:00:00Z',
  '2026-12-07T24:00:00Z'
])('rejects non-native timestamps in files and categories (%s)', (value) => {
  const file = attachment('ordinary', 'file.txt')
  const index = { ...currentIndex('project', 'session'), categories: [folders[0]], files: [file] }
  for (const invalid of [
    { ...index, files: [{ ...file, addedAt: value }] },
    { ...index, files: [{ ...file, updatedAt: value }] },
    { ...index, categories: [{ ...folders[0], createdAt: value }] }
  ]) {
    expect(() => parseAttachmentIndex(invalid, ['attachment'])).toThrow(/invalid attachment index/i)
  }
})

test('accepts native timestamps with a leap day, fractional seconds and an offset', () => {
  const file = {
    ...attachment('ordinary', 'file.txt'),
    addedAt: '0000-02-29T12:00:00Z',
    updatedAt: '2024-02-29T12:00:00.123456+23:59'
  }
  const index = { ...currentIndex('project', 'session'), categories: [], files: [file] }
  expect(parseAttachmentIndex(index, ['attachment'])).toEqual(index)
})

test('counts resource identifiers and names by Unicode code point', () => {
  const index = { ...currentIndex('project', 'session'), categories: [], files: [] }
  const valid = { kind: 'skill' as const, id: '😃'.repeat(512), name: '🔬'.repeat(512) }
  const read = (resource: unknown) =>
    parseAttachmentIndex(
      { ...index, resourceReferences: [resource] },
      attachmentFeatures.slice(0, 2)
    )

  expect(read(valid).resourceReferences).toEqual([valid])
  expect(() => read({ ...valid, id: `${valid.id}😃` })).toThrow(/invalid attachment index/i)
  expect(() => read({ ...valid, name: `${valid.name}🔬` })).toThrow(/invalid attachment index/i)
})

test('requires the exact resource fields and unique kind/id across files and references', () => {
  const resource = { kind: 'connector' as const, id: 'catalog', name: 'Example catalog' }
  const index = {
    ...currentIndex('project', 'session'),
    categories: [],
    files: [{ ...attachment('resource', 'catalog.json'), resource }]
  }
  const features = attachmentFeatures.slice(0, 2)
  for (const reference of [
    { ...resource, referenceOnly: true },
    { ...resource, name: 'Alias' }
  ]) {
    expect(() =>
      parseAttachmentIndex({ ...index, resourceReferences: [reference] }, features)
    ).toThrow(/invalid attachment/i)
  }
  const reference = { ...resource, kind: 'skill' }
  expect(
    parseAttachmentIndex({ ...index, resourceReferences: [reference] }, features)
  ).toMatchObject({
    resourceReferences: [reference]
  })
})

test('requires valid source identity for extracted manifests declaring attachments', async () => {
  const base = 'https://example.test/case/extracted/'
  const signal = new AbortController().signal
  const fetch = spyOn(globalThis, 'fetch')
  try {
    for (const source of [
      undefined,
      { projectId: '', sessionId: 'session' },
      { projectId: 'project', sessionId: '../session' }
    ]) {
      fetch.mockResolvedValueOnce(
        Response.json({
          format: 'open-science-session',
          schemaVersion: 1,
          requiredFeatures: ['attachment'],
          source
        })
      )
      await expect(discoverAttachments(base, signal)).rejects.toThrow(/source identity/i)
    }
  } finally {
    fetch.mockRestore()
  }
})

test('rejects an extracted index whose identity differs from its manifest', async () => {
  const index = {
    ...currentIndex('project', 'session'),
    categories: [],
    files: [attachment('note', 'introduction.md')]
  }
  const base = 'https://example.test/case/extracted/'
  const signal = new AbortController().signal
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Response.json({
      format: 'open-science-session',
      schemaVersion: 1,
      source: { projectId: index.projectId, sessionId: index.sessionId },
      requiredFeatures: ['attachment']
    })
  )
  try {
    const source = await discoverAttachments(base, signal)
    if (!source) throw new Error('Expected extracted attachments')
    for (const field of ['projectId', 'sessionId']) {
      fetch.mockResolvedValueOnce(Response.json({ ...index, [field]: 'different' }))
      await expect(loadAttachmentIndex(source, signal)).rejects.toThrow(/different session/i)
    }
  } finally {
    fetch.mockRestore()
  }
})

test('rejects unsupported required features in extracted attachment discovery', async () => {
  const base = 'https://example.test/case/extracted/'
  const signal = new AbortController().signal
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      format: 'open-science-session',
      schemaVersion: 1,
      source: { projectId: 'project', sessionId: 'session' },
      requiredFeatures: ['attachment', 'future-feature']
    })
  )
  try {
    await expect(discoverAttachments(base, signal)).rejects.toThrow(
      'Unsupported required feature: future-feature'
    )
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

test('requires the extended-capacity flag only for 51–1,000 ordinary files including the introduction', () => {
  const { projectId, sessionId, revision, schemaVersion } = currentIndex('project', 'session')
  const ordinary = Array.from({ length: 1001 }, (_, i) =>
    attachment(String(i), i === 0 ? 'introduction.html' : `file-${i}.txt`)
  )
  const resources = Array.from({ length: 50 }, (_, i) => ({
    ...attachment(`resource-${i}`, `resource-${i}.zip`),
    resource: { kind: 'skill' as const, id: String(i), name: `Skill ${i}` }
  }))
  const read = (count: number, extended: boolean, stored = resources) =>
    parseAttachmentIndex(
      {
        projectId,
        sessionId,
        revision,
        schemaVersion,
        categories: [],
        introductionFormat: 'html',
        files: [...ordinary.slice(0, count), ...stored]
      },
      [
        'attachment',
        'attachment-resources-v1',
        htmlFeature,
        ...(extended ? ['attachment-capacity-v1'] : [])
      ]
    )
  expect(read(50, false).files).toHaveLength(100)
  expect(() => read(50, true)).toThrow(/capacity declaration/i)
  expect(() => read(51, false)).toThrow(/capacity declaration/i)
  expect(read(100, true).files).toHaveLength(150)
  expect(read(101, true).files).toHaveLength(151)
  expect(read(1000, true).files).toHaveLength(1050)
  expect(() => read(1001, true, resources.slice(0, 1))).toThrow(/resource declaration/i)
  const extra = {
    ...resources[0],
    id: 'att_extra',
    name: 'extra.zip',
    resource: { ...resources[0].resource, id: 'extra' }
  }
  expect(() => read(1, false, [...resources, extra])).toThrow(/resource declaration/i)
})

test('rejects attachment subfeatures without attachment in either transport', async () => {
  const sample = await scienceAttachmentSample(1)
  const files = Object.fromEntries(
    [...sample.files].filter(([path]) => !path.startsWith('attachment/'))
  )
  const manifest = JSON.parse(files['manifest.json'].toString())
  const fetch = spyOn(globalThis, 'fetch')
  try {
    for (const feature of [
      ...attachmentFeatures.slice(1),
      'attachment-connector-zip-v1',
      htmlFeature
    ]) {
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

test('enforces native archive member and inventory ceilings', async () => {
  const members = Object.fromEntries(
    Array.from({ length: 11_056 }, (_, i) => [`attachment/${i}`, Buffer.alloc(0)])
  )
  await expect(readArchive(new Blob([packScience(members) as BlobPart]))).rejects.toThrow(
    /too many files/i
  )
  const files = Object.fromEntries((await scienceAttachmentSample(1)).files)
  const manifest = JSON.parse(files['manifest.json'].toString())
  manifest.inventory = Array(10_001).fill(manifest.inventory[0])
  files['manifest.json'] = Buffer.from(JSON.stringify(manifest))
  await expect(readVerifiedPackage(new Blob([packScience(files) as BlobPart]))).rejects.toThrow(
    'Invalid package manifest.'
  )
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

test('selects a single introduction from the verified archive index', async () => {
  const sample = await scienceAttachmentSample(1)
  const source = Object.fromEntries(sample.files)
  const index = JSON.parse(source['attachment/attachment.json'].toString())
  const note = index.files.find((file: { name: string }) => file.name === 'introduction.md')
  index.files.push({ ...note, id: 'att_html', name: 'introduction.html', mimeType: 'text/html' })
  source['attachment/introduction.html'] = source['attachment/introduction.md']
  const manifest = JSON.parse(source['manifest.json'].toString())
  const read = (declared: boolean) => {
    const requiredFeatures = [...manifest.requiredFeatures, ...(declared ? [htmlFeature] : [])]
    source['manifest.json'] = Buffer.from(JSON.stringify({ ...manifest, requiredFeatures }))
    source['attachment/attachment.json'] = Buffer.from(JSON.stringify(index))
    return readVerifiedPackage(new Blob([packScience(source) as BlobPart]))
  }
  for (const format of [undefined, 'md', 'html']) {
    index.introductionFormat = format
    await expect(read(format !== 'html')).rejects.toThrow(/HTML introduction declaration/)
    const { attachments } = await read(format === 'html')
    expect(
      attachments?.index.files.filter((f) => f.name.startsWith('introduction.')).map((f) => f.name)
    ).toEqual([`introduction.${format ?? 'md'}`])
    expect(Boolean(attachments?.files.att_html)).toBe(format === 'html')
  }
  delete source['attachment/introduction.html']
  await expect(read(true)).rejects.toThrow(/Attachment verification failed/)
  index.files.pop()
  await expect(read(true)).rejects.toThrow(/HTML introduction declaration/)
  expect((await read(false)).attachments?.index.introductionFormat).toBe('html')
  for (const format of ['mixed', null]) {
    expect(() =>
      parseAttachmentIndex({ ...index, introductionFormat: format }, attachmentFeatures)
    ).toThrow()
  }
})

test('verifies the inactive legacy HTML entry before omitting the empty Replay attachment list', async () => {
  const fixture = new URL(
    '../../mocks/fixtures/science-detail-attachments/legacy-html.science',
    import.meta.url
  )
  const { files, bytes } = await readScienceFixture(fixture)
  const archive = new Blob([bytes])
  const { attachments } = await readVerifiedPackage(archive)
  expect(attachments).toBeUndefined()
  expect((await parsePackage(archive, 'legacy-html')).session.attachments).toBeUndefined()

  const path = 'attachment/introduction.html'
  const original = files.get(path)
  if (!original) throw new Error(`Missing fixture entry: ${path}`)
  const damaged = Buffer.from(original)
  damaged[0] ^= 1
  const repack = (changes: Record<string, Uint8Array>) =>
    new Blob([packScience({ ...Object.fromEntries(files), ...changes }) as BlobPart])
  await expect(readVerifiedPackage(repack({ [path]: damaged }))).rejects.toThrow(
    `Attachment verification failed: ${path}`
  )

  const session = files.get('session.json')
  const originalManifest = files.get('manifest.json')
  if (!session || !originalManifest) throw new Error('Fixture is missing package metadata')
  const manifest = JSON.parse(originalManifest.toString())
  const scopedSession = JSON.parse(session.toString())
  scopedSession.session.projectId = 'other-project'
  const sessionBytes = Buffer.from(JSON.stringify(scopedSession))
  await expect(readVerifiedPackage(repack({ 'session.json': sessionBytes }))).rejects.toThrow(
    'Package inventory verification failed: session.json'
  )

  const inventoryEntry = manifest.inventory.find(
    ({ path }: { path: string }) => path === 'session.json'
  )
  inventoryEntry.sizeBytes = sessionBytes.length
  inventoryEntry.checksum = digest(sessionBytes)
  await expect(
    readVerifiedPackage(
      repack({
        'session.json': sessionBytes,
        'manifest.json': Buffer.from(JSON.stringify(manifest))
      })
    )
  ).rejects.toThrow('Package source identity mismatch.')
})

test('omits a verified empty legacy HTML CDN index and retains genuine resource references', async () => {
  const fixture = new URL(
    '../../mocks/fixtures/science-detail-attachments/legacy-html.science',
    import.meta.url
  )
  const { files } = await readScienceFixture(fixture)
  const rawManifest = files.get('manifest.json')
  const rawIndex = files.get('attachment/attachment.json')
  if (!rawManifest || !rawIndex) throw new Error('Fixture is missing attachment metadata')
  const manifest = JSON.parse(rawManifest.toString())
  const index = JSON.parse(rawIndex.toString())
  const fetch = spyOn(globalThis, 'fetch')
  try {
    const signal = new AbortController().signal
    const base = 'https://example.test/legacy/extracted/'
    fetch.mockResolvedValueOnce(Response.json(manifest))
    const source = await discoverAttachments(base, signal)
    if (!source) throw new Error('Expected the legacy attachment feature')

    fetch.mockResolvedValueOnce(Response.json(index))
    expect(await loadAttachmentIndex(source, signal)).toBeUndefined()

    const selected = { ...index, introductionFormat: 'html' }
    const marked = { ...source, features: [...source.features, htmlFeature] }
    fetch.mockResolvedValueOnce(Response.json(selected)).mockResolvedValueOnce(Response.json(index))
    await expect(loadAttachmentIndex(source, signal)).rejects.toThrow(
      /HTML introduction declaration/
    )
    await expect(loadAttachmentIndex(marked, signal)).rejects.toThrow(
      /HTML introduction declaration/
    )
    fetch.mockResolvedValueOnce(Response.json(selected))
    expect(await loadAttachmentIndex(marked, signal)).toEqual(selected)
    fetch.mockResolvedValueOnce(Response.json({ ...index, sessionId: 'other-session' }))
    await expect(loadAttachmentIndex(source, signal)).rejects.toThrow('different session')

    const resourceReferences = [{ kind: 'skill', id: 'test', name: 'Test skill' }]
    const referenced = { ...index, resourceReferences }
    fetch.mockResolvedValueOnce(Response.json(referenced))
    const withResources = { ...source, features: [...source.features, 'attachment-resources-v1'] }
    expect(await loadAttachmentIndex(withResources, signal)).toEqual({
      ...referenced,
      files: []
    })
  } finally {
    fetch.mockRestore()
  }
})

test('reads v1 entries and directory paths without manufacturing attachment IDs', async () => {
  const sample = await scienceAttachmentSample(1)
  const files = Object.fromEntries(
    [...sample.files].filter(([path]) => !path.startsWith('attachment/'))
  )
  const manifest = JSON.parse(files['manifest.json'].toString())
  manifest.requiredFeatures = ['attachment', htmlFeature, directoryFeature]
  const note = {
    id: 'att_note',
    name: 'introduction.html',
    originalName: 'introduction.html',
    categoryId: null,
    size: payload.length,
    sha256,
    mimeType: 'text/html',
    addedAt: '2026-12-22T00:00:00Z'
  }
  const index = {
    schemaVersion: 1 as const,
    projectId: manifest.source.projectId,
    sessionId: manifest.source.sessionId,
    revision: 1,
    categories: [],
    files: [note],
    introductionFormat: 'html' as const
  }
  files['manifest.json'] = Buffer.from(JSON.stringify(manifest))
  files['attachment/attachment.json'] = Buffer.from(JSON.stringify(index))
  files['attachment/introduction/introduction.html'] = payload
  const icon = 'assets/图标 #1.png'
  files[`attachment/introduction/${icon}`] = payload
  const read = () => readVerifiedPackage(new Blob([packScience(files) as BlobPart]))
  const { attachments } = await read()
  expect(attachments?.index).toEqual(index)
  if (!attachments) throw new Error('Missing note')
  const { directoryUrl, readNoteResource } = await import(
    '../../lib/science-package/attachment-download'
  )
  const signal = new AbortController().signal
  expect(await (await readNoteResource(attachments.files, icon, signal)).text()).toBe(
    payload.toString()
  )
  const base = 'https://example.org/attachment/'
  expect(directoryUrl(base, icon)).toBe(`${base}introduction/assets/%E5%9B%BE%E6%A0%87%20%231.png`)
  expect(Object.keys(attachments.files).sort()).toEqual([
    'att_note',
    `attachment/introduction/${icon}`,
    'attachment/introduction/introduction.html'
  ])
  const invalid = Buffer.from([255])
  files['attachment/introduction/introduction.html'] = invalid
  files['attachment/attachment.json'] = Buffer.from(
    JSON.stringify({
      ...index,
      files: [
        { ...note, size: 1, sha256: new Bun.CryptoHasher('sha256').update(invalid).digest('hex') }
      ]
    })
  )
  await expect(read()).rejects.toThrow()
  files['attachment/introduction/introduction.html'] = payload
  files['attachment/attachment.json'] = Buffer.from(JSON.stringify(index))
  files['attachment/introduction.html'] = Buffer.alloc(payload.length)
  await expect(read()).rejects.toThrow('verification failed')
  files['attachment/introduction.html'] = payload
  for (const path of [
    'attachment/logo.png',
    '../logo.png',
    'a/.hidden.png',
    '.resources/logo.png',
    'assets/%252e%252e/a.png',
    'assets/COM1.png',
    'assets//logo.png',
    'assets/e\u0301.png'
  ])
    expect(() => directoryUrl(base, path)).toThrow()
  for (const extension of ['md', 'html'] as const) {
    const name = `introduction.${extension}`
    const required = extension === 'md' ? ['attachment'] : ['attachment', htmlFeature]
    const noteIndex = {
      ...index,
      introductionFormat: extension,
      files: [{ ...note, name, originalName: name }]
    }
    const fixture = (directory: boolean, declared: boolean) => {
      const entries = Object.fromEntries(
        Object.entries(files).filter(([path]) => !path.startsWith('attachment/'))
      )
      entries['manifest.json'] = Buffer.from(
        JSON.stringify({
          ...manifest,
          requiredFeatures: declared ? [...required, directoryFeature] : required
        })
      )
      entries['attachment/attachment.json'] = Buffer.from(JSON.stringify(noteIndex))
      entries[directory ? `attachment/introduction/${name}` : `attachment/${name}`] = payload
      return readVerifiedPackage(new Blob([packScience(entries) as BlobPart]))
    }
    for (const directory of [true, false]) {
      const result = await fixture(directory, directory)
      expect(result.attachments?.index).toEqual(noteIndex)
      await expect(fixture(directory, !directory)).rejects.toThrow('directory declaration')
    }
  }
  files['attachment/introduction/ASSETS/different.png'] = payload
  await expect(read()).rejects.toThrow()
})

test('bounds directory downloads and rejects missing assets without falling back to business files', async () => {
  const { readNoteResource } = await import('../../lib/science-package/attachment-download')
  const fetch = spyOn(globalThis, 'fetch')
  const controller = new AbortController()
  try {
    fetch
      .mockResolvedValueOnce(new Response('ok'))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
    const read = () =>
      readNoteResource('https://example.org/attachment/', 'assets/logo.png', controller.signal, [
        'attachment-introduction-directory-v1'
      ])
    expect(await (await read()).text()).toBe('ok')
    await expect(read()).rejects.toThrow(/404/)
    controller.abort()
    await expect(read()).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(String(fetch.mock.calls[0][0])).toBe(
      `https://example.org/attachment/introduction/assets/logo.png`
    )
  } finally {
    fetch.mockRestore()
  }
})

test('accepts explicit PAX directories and validates their children', async () => {
  const blocks: Buffer[] = []
  for (const path of ['attachment/introduction/图片/', 'attachment/introduction/图片/logo.png']) {
    const directory = path.endsWith('/')
    const size = directory ? 0 : 1
    const header = Buffer.alloc(512)
    new Header({ path, type: directory ? 'Directory' : 'File', size, mode: 0o644 }).encode(header)
    blocks.push(new Pax({ path, size }).encode() ?? Buffer.alloc(0), header)
    if (!directory) blocks.push(Buffer.alloc(512))
  }
  const archive = gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]))
  const entries = await readArchive(new Blob([archive]))
  expect([...entries.keys()]).toEqual(['attachment/introduction/图片/logo.png'])
})

test('charges streamed chunks before EOF and releases partial reads on failure and abort', async () => {
  const { noteReader } = await import('../../lib/science-package/attachment-download')
  const { introductionPreviewReader } = await import(
    '../../lib/science-package/introduction-assets'
  )
  const fetch = spyOn(globalThis, 'fetch')
  const read = introductionPreviewReader(
    noteReader('https://example.org/attachment/', ['attachment-introduction-directory-v1'])
  )
  const signal = new AbortController().signal
  const chunk = new Uint8Array(16 * 1024 ** 2)
  try {
    for (let i = 0; i < 7; i++) {
      fetch.mockResolvedValueOnce(new Response(chunk))
      await read(`img/${i}.png`, signal)
    }
    const abort = new AbortController()
    const started = Promise.withResolvers<void>()
    fetch.mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(1))
          },
          pull() {
            started.resolve()
          }
        })
      )
    )
    const pending = read('data/cancel.txt', abort.signal)
    await started.promise
    abort.abort()
    await expect(pending).rejects.toThrow()
    fetch.mockResolvedValueOnce(new Response('x'))
    await read('data/one.txt', signal)
    fetch.mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(chunk)
          }
        })
      )
    )
    await expect(read('img/large.png', signal)).rejects.toThrow(/budget/)
    fetch.mockResolvedValueOnce(new Response(chunk.subarray(1)))
    await read('img/last.png', signal)
    await expect(read('data/extra.txt', signal)).rejects.toThrow(/budget/)
  } finally {
    fetch.mockRestore()
  }
})
