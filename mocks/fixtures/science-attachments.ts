import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { list } from 'tar'
import { digest } from './science-package'

const fixtures = new Map<number, ReturnType<typeof readSample>>()

async function readSample(version: number) {
  const bytes = await readFile(
    join(process.cwd(), 'mocks/fixtures/science-attachments', `v${version}.science`)
  )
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
  const sample = fixtures.get(version) ?? readSample(version)
  fixtures.set(version, sample)
  return sample
}
