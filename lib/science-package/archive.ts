import type { UseCasePackage } from '../use-case-types'
import { ATTACHMENT_INDEX, isAttachmentName, MAX_ATTACHMENT_FILES } from './attachment-index'
import { fetchReplayResponse } from './idle-response'
import { validIntroductionPath } from './introduction-assets'
import { readJsonStream } from './json-stream'
import { Sha256 } from './sha256'

export type PackageStage = 'metadata' | 'downloading' | 'verifying' | 'parsing'
export type PackageProgress = { stage: PackageStage; loaded?: number; total?: number }
export type ArchiveEntry = { blob: Blob; checksum: string }
const ENTRY_PATH =
  /^(manifest\.json|session\.json|records\.json|ro-crate-metadata\.json|README\.md|objects\/[a-f0-9]{64})$/
// Bound untrusted decompression and JSON allocations while allowing the 650 MiB release.
export const MAX_ARCHIVE_BYTES = 1024 ** 3
export const MAX_INVENTORY = 10_000
const MAX_BASE_MEMBERS = MAX_INVENTORY + MAX_ATTACHMENT_FILES + 5
const MAX_MEMBERS = MAX_BASE_MEMBERS + 2 // Introduction directory and mirrored entry
const MAX_EXPANDED_BYTES = 2 * 1024 ** 3
const MAX_JSON_BYTES = 128 * 1024 ** 2
const JSON_ENTRIES = new Set(['manifest.json', 'session.json', 'records.json', ATTACHMENT_INDEX])

export async function downloadPackage(
  info: UseCasePackage,
  progress: (value: PackageProgress) => void,
  signal?: AbortSignal
): Promise<Blob> {
  if (
    !Number.isSafeInteger(info.sizeBytes) ||
    info.sizeBytes <= 0 ||
    info.sizeBytes > MAX_ARCHIVE_BYTES
  )
    throw new Error('Package size is invalid or exceeds the 1 GiB browser limit.')
  if (!/^[a-f0-9]{64}$/i.test(info.sha256))
    throw new Error('Package SHA-256 is missing or invalid.')
  progress({ stage: 'downloading', loaded: 0 })
  let response: Response
  try {
    response = await fetchReplayResponse(info.url, signal)
  } catch (error) {
    if (signal?.aborted || (error instanceof DOMException && error.name === 'TimeoutError'))
      throw error
    throw new Error(
      'Package download failed. Check your connection and the download host’s CORS permissions.'
    )
  }
  if (!response.ok || !response.body)
    throw new Error(`Package download failed (HTTP ${response.status}).`)
  const contentLength = Number(response.headers.get('content-length'))
  const total =
    Number.isSafeInteger(contentLength) &&
    contentLength > 0 &&
    !response.headers.get('content-encoding')
      ? contentLength
      : undefined
  const hash = new Sha256()
  let loaded = 0
  let lastUpdate = 0
  const stream = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        loaded += chunk.byteLength
        if (loaded > info.sizeBytes || loaded > MAX_ARCHIVE_BYTES)
          throw new Error('Downloaded package exceeds its declared size.')
        hash.update(chunk)
        controller.enqueue(chunk)
        if (performance.now() - lastUpdate > 100) {
          progress({ stage: 'downloading', loaded, total })
          lastUpdate = performance.now()
        }
      }
    })
  )
  // Blob storage avoids a concatenated archive-sized buffer and supports streaming decompression.
  const archive = await new Response(stream).blob()
  progress({ stage: 'downloading', loaded, total })
  progress({ stage: 'verifying' })
  if (loaded !== info.sizeBytes)
    throw new Error('Downloaded package size does not match the manifest.')
  if (hash.hex() !== info.sha256.toLowerCase())
    throw new Error(
      'Package SHA-256 verification failed. The downloaded file differs from the manifest.'
    )
  return archive
}

// Desktop tar writers add a local PAX header for non-ASCII or long names.
const introRoot = 'attachment/introduction/'
const directoryMember = (path: string) =>
  path.startsWith(introRoot) &&
  (['introduction.html', 'introduction.md'].includes(path.slice(introRoot.length)) ||
    validIntroductionPath(path.slice(introRoot.length)))
const paxAttachment = (bytes: Uint8Array) => {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const fields = new Map<string, string>()
  for (let start = 0; start < bytes.length; ) {
    const space = bytes.indexOf(32, start)
    const length = space < 0 ? '' : decoder.decode(bytes.subarray(start, space))
    const end = start + Number(length)
    if (
      !/^[1-9]\d*$/.test(length) ||
      end <= space + 1 ||
      end > bytes.length ||
      bytes[end - 1] !== 10
    )
      throw new Error('Invalid PAX attachment header.')
    const field = decoder.decode(bytes.subarray(space + 1, end - 1))
    const equals = field.indexOf('=')
    const key = field.slice(0, equals)
    if (!['path', 'size'].includes(key) || fields.has(key))
      throw new Error('Unsupported PAX attachment field.')
    fields.set(key, field.slice(equals + 1))
    start = end
  }
  const path = fields.get('path')
  const size = fields.get('size')
  if (
    !path?.startsWith('attachment/') ||
    (!isAttachmentName(path.slice('attachment/'.length)) &&
      !directoryMember(path.replace(/\/$/, ''))) ||
    (size !== undefined && !/^\d+$/.test(size))
  )
    throw new Error('Invalid PAX attachment path or size.')
  return { path, size: size === undefined ? undefined : Number(size) }
}

export async function readArchive(
  archive: Blob,
  signal?: AbortSignal
): Promise<Map<string, ArchiveEntry>> {
  signal?.throwIfAborted()
  const reader = archive.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const cancel = () => void reader.cancel(signal?.reason).catch(() => {})
  signal?.addEventListener('abort', cancel, { once: true })
  const read = async () => {
    signal?.throwIfAborted()
    const next = await reader.read()
    signal?.throwIfAborted()
    return next
  }
  let pending = new Uint8Array(0)
  let offset = 0
  let expanded = 0
  const take = async (size: number): Promise<Uint8Array[]> => {
    const parts: Uint8Array[] = []
    while (size > 0) {
      if (offset === pending.length) {
        const next = await read()
        if (next.done) throw new Error('The package archive is truncated.')
        pending = next.value
        offset = 0
        expanded += pending.length
        if (expanded > MAX_EXPANDED_BYTES)
          throw new Error('Expanded package exceeds the 2 GiB browser limit.')
      }
      const count = Math.min(size, pending.length - offset)
      parts.push(pending.subarray(offset, offset + count))
      offset += count
      size -= count
    }
    return parts
  }
  const text = (header: Uint8Array, start: number, length: number) =>
    new TextDecoder()
      .decode(header.subarray(start, start + length))
      .replace(/\0.*$/, '')
      .trim()
  const pathText = (bytes: Uint8Array) => {
    const end = bytes.indexOf(0)
    return new TextDecoder('utf-8', { fatal: true }).decode(
      end < 0 ? bytes : bytes.subarray(0, end)
    )
  }
  const entries = new Map<string, ArchiveEntry>()
  const names = new Set<string>()
  const directories = new Set<string>()
  let baseMembers = 0
  let pax: ReturnType<typeof paxAttachment> | undefined
  try {
    for (;;) {
      const header = new Uint8Array(await new Blob((await take(512)) as BlobPart[]).arrayBuffer())
      if (header.every((byte) => byte === 0)) {
        if (pax) throw new Error('Missing PAX attachment file.')
        // Drain gzip to validate its trailer and reject nonzero data after the tar terminator.
        if (pending.subarray(offset).some((byte) => byte !== 0))
          throw new Error('Unexpected data after archive end.')
        for (;;) {
          const next = await read()
          if (next.done) break
          expanded += next.value.length
          if (expanded > MAX_EXPANDED_BYTES || next.value.some((byte) => byte !== 0))
            throw new Error('Invalid archive trailer.')
        }
        break
      }
      const type = header[156]
      const name = pax?.path ?? (type === 120 ? '(PAX header)' : pathText(header.subarray(0, 100)))
      const prefix = pax || type === 120 ? '' : pathText(header.subarray(345, 500))
      const path = prefix ? `${prefix}/${name}` : name
      const sizeText = text(header, 124, 12)
      const size = Number.parseInt(sizeText, 8)
      if (!/^[0-7]+$/.test(sizeText) || size > MAX_EXPANDED_BYTES)
        throw new Error(`Invalid archive size: ${name}`)
      const checksum = header.reduce(
        (sum, byte, index) => sum + (index >= 148 && index < 156 ? 32 : byte),
        0
      )
      if (checksum !== Number.parseInt(text(header, 148, 8), 8))
        throw new Error(`Invalid tar header checksum: ${name}`)
      if (type === 120 && !pax && size <= 8192) {
        pax = paxAttachment(
          new Uint8Array(await new Blob((await take(size)) as BlobPart[]).arrayBuffer())
        )
        await take((512 - (size % 512)) % 512)
        continue
      }
      if (
        names.size + directories.size >= MAX_MEMBERS ||
        (!path.startsWith(introRoot) && ++baseMembers > MAX_BASE_MEMBERS)
      )
        throw new Error('Too many files in package.')
      if (
        (pax?.size === undefined || pax.size === 0) &&
        type === 53 &&
        size === 0 &&
        (/^(objects|attachment|attachment\/introduction)\/?$/.test(path) ||
          directoryMember(path.replace(/\/$/, '')))
      ) {
        const directory = path.replace(/\/$/, '')
        if (directories.has(directory)) throw new Error('Duplicate archive directory.')
        pax = undefined
        directories.add(directory)
        continue
      }
      const attachment =
        path === ATTACHMENT_INDEX ||
        directoryMember(path) ||
        (path.startsWith('attachment/') && isAttachmentName(path.slice('attachment/'.length)))
      if (
        (!attachment && !ENTRY_PATH.test(path)) ||
        (prefix && text(header, 257, 6) !== 'ustar') ||
        ![0, 48].includes(type) ||
        (pax?.size !== undefined && pax.size !== size)
      )
        throw new Error(`Unsupported archive entry: ${path}`)
      pax = undefined
      const key = path.normalize('NFC').toLowerCase()
      if (names.has(key)) throw new Error('Duplicate entry or too many files in package.')
      names.add(key)
      if (size > MAX_JSON_BYTES && JSON_ENTRIES.has(path))
        throw new Error(`${path} exceeds the 128 MiB JSON limit.`)
      const hash = new Sha256()
      let remaining = size
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            if (remaining === 0) {
              controller.close()
              return
            }
            const count = Math.min(remaining, 64 * 1024)
            for (const part of await take(count)) {
              hash.update(part)
              controller.enqueue(part)
            }
            remaining -= count
          } catch (error) {
            controller.error(error)
          }
        }
      })
      const blob = await new Response(body).blob()
      entries.set(path, { blob, checksum: hash.hex() })
      await take((512 - (size % 512)) % 512)
    }
    if (directories.has('attachment') && !entries.has(ATTACHMENT_INDEX))
      throw new Error('Missing package attachment index.')
    const parents = new Set<string>()
    for (const name of entries.keys()) {
      if (!name.startsWith(introRoot)) continue
      for (let pos = name.indexOf('/'); pos >= 0; pos = name.indexOf('/', pos + 1))
        parents.add(name.slice(0, pos))
    }
    for (const name of directories)
      if (name.startsWith('attachment/') && !parents.has(name))
        throw new Error('Unverified introduction directory.')
    return entries
  } finally {
    signal?.removeEventListener('abort', cancel)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function readJson<T>(
  entry: ArchiveEntry | undefined,
  name: string,
  signal?: AbortSignal
): Promise<T> {
  signal?.throwIfAborted()
  if (!entry) throw new Error(`Package is missing ${name}.`)
  if (entry.blob.size > MAX_JSON_BYTES) throw new Error(`${name} exceeds the 128 MiB JSON limit.`)
  const stream = entry.blob.stream()
  const reader = signal ? stream.getReader() : undefined
  const cancel = () => void reader?.cancel(signal?.reason).catch(() => {})
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    const readable = reader
      ? new ReadableStream<Uint8Array>(
          {
            async pull(controller) {
              const next = await reader.read()
              if (next.done) controller.close()
              else controller.enqueue(next.value)
            },
            cancel: (reason) => reader.cancel(reason)
          },
          { highWaterMark: 0 }
        )
      : stream
    const value = await readJsonStream(readable)
    signal?.throwIfAborted()
    return value as T
  } catch {
    signal?.throwIfAborted()
    throw new Error(`Invalid JSON in ${name}.`)
  } finally {
    signal?.removeEventListener('abort', cancel)
    reader?.releaseLock()
  }
}
