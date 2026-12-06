import { readFile } from 'node:fs/promises'
import { list } from 'tar'
import { digest, packScience } from './science-package'

const fixtures = new Map<number, ReturnType<typeof readScienceFixture>>()

export async function readScienceFixture(path: URL) {
  const bytes = await readFile(path)
  const files = new Map<string, Buffer>()
  const parser = list({
    onReadEntry(entry) {
      const chunks: Buffer[] = []
      entry.on('data', (chunk: Buffer) => chunks.push(chunk))
      entry.on('end', () => files.set(entry.path, Buffer.concat(chunks)))
    }
  })
  await new Promise<void>((resolve, reject) => {
    parser.on('error', reject).on('end', resolve)
    parser.end(bytes)
  })
  return { bytes, files, sizeBytes: bytes.length, sha256: digest(bytes) }
}

export function scienceAttachmentSample(version: 1 | 2) {
  const sample =
    fixtures.get(version) ??
    readScienceFixture(new URL(`./science-attachments/v${version}.science`, import.meta.url))
  fixtures.set(version, sample)
  return sample
}

// The desktop exporter also permits a resource reference with no attached files or author note.
export async function referenceOnlySample() {
  const sample = await scienceAttachmentSample(1)
  const files = new Map([...sample.files].filter(([path]) => !path.startsWith('attachment/')))
  const path = 'attachment/attachment.json'
  const source = sample.files.get(path)
  if (!source) throw new Error('Missing fixture attachment index')
  const index = JSON.parse(source.toString('utf8'))
  files.set(path, Buffer.from(JSON.stringify({ ...index, categories: [], files: [] })))
  const bytes = Buffer.from(packScience(Object.fromEntries(files)))
  return { bytes, files, sizeBytes: bytes.length, sha256: digest(bytes) }
}
