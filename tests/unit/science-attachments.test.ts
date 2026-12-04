import { expect, test } from 'bun:test'
import { gzipSync } from 'node:zlib'
import { Header, Pax } from 'tar'
import { readArchive } from '../../lib/science-package/archive'
import { readVerifiedPackage } from '../../lib/science-package/parse'
import { packScience } from '../../mocks/fixtures/science-package'

const sample = new URL('../../mocks/fixtures/science-attachments/v1.science', import.meta.url)
const attachmentPath = 'attachment/测量 #1 50%.csv'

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
