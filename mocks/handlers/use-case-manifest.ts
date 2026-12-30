import { HttpResponse, http } from 'msw'
import { useCaseManifest } from '../fixtures'
import {
  guidedLabFixtures,
  labDescriptor,
  labDocument,
  labFilm,
  labPreviewAsset,
  labScreenshot
} from '../fixtures/guided-labs'
import { referenceOnlySample, scienceAttachmentSample } from '../fixtures/science-attachments'
import { buildCoveragePackage } from '../fixtures/science-coverage-package'
import {
  detailAttachmentCases,
  mockUseCaseCover,
  sizedHtmlIntroduction
} from '../fixtures/science-detail-attachments'
import { standaloneLabAsset } from '../fixtures/standalone-lab-assets'

const packages = new Map(
  useCaseManifest.map((item) => [item.name, buildCoveragePackage(item.title)])
)

/** The HTTP adapter owns mock revisions, so SSR and browsers see one object version. */
export const useCaseManifestHandlers = (origin: string) => {
  let revision = 1
  const attachmentCase = {
    ...useCaseManifest[0],
    name: 'attachment-demo',
    title: 'Science attachment demo',
    case: { ...useCaseManifest[0].case, file_name: 'attachment-demo.science', release_url: '' }
  }
  let mode = 'normal'
  const attachmentSample = (mode: string) =>
    mode === 'attachment-references-archive' ? referenceOnlySample() : scienceAttachmentSample(1)
  let changedAttachment = false
  let labRevision: string | undefined
  const entries = () =>
    mode === 'labs' || mode === 'standalone-labs'
      ? guidedLabFixtures.map((item) =>
          labRevision && item.experience
            ? { ...item, experience: { ...item.experience, revision: labRevision } }
            : item
        )
      : mode.startsWith('attachment-')
        ? [attachmentCase]
        : useCaseManifest
  let titleSuffix = ''
  let delayMs = 0
  let requests = 0
  let notModified = 0
  let lastValidator: string | null = null
  let discoveryMode = 'available'
  let packageMode = 'normal'
  let packageDelayMs = 0
  let packageRequests = 0
  let replayChunkDelayMs = 0
  let recordsChunkDelayMs = 0
  let recordsMode = 'normal'
  let labDescriptorDelaySlug: string | undefined
  let labDescriptorDelayMs = 0
  let labDescriptorMode = 'normal'
  let labDescriptorRequests = 0
  let labHeadDelayMs = 0
  let labHeadMode = 'normal'
  let labHeadRequests = 0
  let htmlIntroductionBytes: number | undefined
  let corruptHtmlIntroduction = false
  const labEntryHeaders = (): HeadersInit =>
    mode === 'standalone-labs' ? { 'X-Frame-Options': 'SAMEORIGIN' } : {}
  return [
    http.get(`${origin}/use-case-manifest/manifest.json`, async ({ request }) => {
      requests += 1
      lastValidator = request.headers.get('if-none-match')
      const validator = lastValidator
      const responseMode = mode
      const responseEntries = entries()
      const responseSuffix = titleSuffix
      const etag = `"use-case-manifest-${revision}"`
      const headers = { ETag: etag, 'Cache-Control': 'no-store' }
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
      if (responseMode === 'error') return new HttpResponse(null, { status: 503 })
      if (responseMode === 'invalid') return HttpResponse.text('invalid json', { headers })
      if (validator === etag) {
        notModified += 1
        return new HttpResponse(null, { status: 304, headers })
      }
      if (responseMode === 'detail-attachments') {
        const cases = await detailAttachmentCases()
        return HttpResponse.json(
          cases.map(({ item }) => ({ ...item, title: `${item.title}${responseSuffix}` })),
          { headers }
        )
      }
      const attachmentPackage = responseMode.startsWith('attachment-')
        ? await attachmentSample(responseMode)
        : undefined
      return HttpResponse.json(
        responseMode === 'empty'
          ? []
          : responseEntries.map((item) => ({
              ...item,
              title: `${item.title}${responseSuffix}`,
              case: {
                ...item.case,
                release_url: item.case.release_url
                  ? `${origin}/use-case-manifest/releases/${item.name}.science`
                  : '',
                bytes: (attachmentPackage ?? packages.get(item.name))?.sizeBytes,
                sha256: (attachmentPackage ?? packages.get(item.name))?.sha256
              }
            })),
        { headers }
      )
    }),
    // Development-only controls and counters make after-response refresh observable.
    http.get(`${origin}/__mock/use-case-manifest`, () =>
      HttpResponse.json({
        revision,
        requests,
        notModified,
        lastValidator,
        packageRequests,
        discoveryMode,
        labDescriptorRequests,
        labHeadRequests
      })
    ),
    http.put(`${origin}/__mock/use-case-manifest`, async ({ request }) => {
      const update = (await request.json()) as {
        htmlIntroductionBytes?: number
        corruptHtmlIntroduction?: boolean
        discoveryMode?: string
        mode?: string
        titleSuffix?: string
        delayMs?: number
        packageMode?: string
        packageDelayMs?: number
        replayChunkDelayMs?: number
        recordsChunkDelayMs?: number
        recordsMode?: string
        labDescriptorDelaySlug?: string
        labDescriptorDelayMs?: number
        labDescriptorMode?: string
        labHeadDelayMs?: number
        labRevision?: string
        labHeadMode?: string
      }
      if (
        (update.htmlIntroductionBytes !== undefined &&
          (!Number.isSafeInteger(update.htmlIntroductionBytes) ||
            update.htmlIntroductionBytes < 4096 ||
            update.htmlIntroductionBytes > 8 * 1024 ** 2 + 1)) ||
        (update.corruptHtmlIntroduction !== undefined &&
          typeof update.corruptHtmlIntroduction !== 'boolean') ||
        (update.discoveryMode !== undefined &&
          !['available', 'unavailable', 'incompatible', 'timeout'].includes(
            update.discoveryMode
          )) ||
        (update.mode !== undefined &&
          ![
            'normal',
            'empty',
            'error',
            'invalid',
            'labs',
            'standalone-labs',
            'detail-attachments',
            'attachment-cdn',
            'attachment-archive',
            'attachment-references-archive',
            'attachment-transition',
            'attachment-replaced',
            'attachment-removed'
          ].includes(update.mode)) ||
        (update.titleSuffix !== undefined && typeof update.titleSuffix !== 'string') ||
        (update.packageMode !== undefined &&
          !['normal', 'error', 'empty', 'oversized'].includes(update.packageMode)) ||
        (update.packageDelayMs !== undefined &&
          (!Number.isInteger(update.packageDelayMs) ||
            update.packageDelayMs < 0 ||
            update.packageDelayMs > 5000)) ||
        (update.replayChunkDelayMs !== undefined &&
          (!Number.isInteger(update.replayChunkDelayMs) ||
            update.replayChunkDelayMs < 0 ||
            update.replayChunkDelayMs > 5000)) ||
        (update.recordsChunkDelayMs !== undefined &&
          (!Number.isInteger(update.recordsChunkDelayMs) ||
            update.recordsChunkDelayMs < 0 ||
            update.recordsChunkDelayMs > 5000)) ||
        (update.recordsMode !== undefined &&
          !['normal', 'error', 'missing'].includes(update.recordsMode)) ||
        (update.labDescriptorMode !== undefined &&
          !['normal', 'error', 'missing'].includes(update.labDescriptorMode)) ||
        (update.labRevision !== undefined && !/^[0-9a-f]{40}$/.test(update.labRevision)) ||
        (update.labHeadMode !== undefined && !['normal', 'error'].includes(update.labHeadMode)) ||
        [update.labDescriptorDelayMs, update.labHeadDelayMs].some(
          (delay) => delay !== undefined && (!Number.isInteger(delay) || delay < 0 || delay > 60000)
        ) ||
        (update.delayMs !== undefined &&
          (!Number.isInteger(update.delayMs) || update.delayMs < 0 || update.delayMs > 5000))
      )
        return new HttpResponse(null, { status: 400 })
      htmlIntroductionBytes = update.htmlIntroductionBytes
      corruptHtmlIntroduction = update.corruptHtmlIntroduction ?? false
      discoveryMode = update.discoveryMode ?? 'available'
      mode = update.mode ?? 'normal'
      changedAttachment = false
      titleSuffix = update.titleSuffix ?? ''
      delayMs = update.delayMs ?? 0
      packageMode = update.packageMode ?? 'normal'
      packageDelayMs = update.packageDelayMs ?? 0
      replayChunkDelayMs = update.replayChunkDelayMs ?? 0
      recordsChunkDelayMs = update.recordsChunkDelayMs ?? 0
      recordsMode = update.recordsMode ?? 'normal'
      labDescriptorDelaySlug = update.labDescriptorDelaySlug
      labDescriptorDelayMs = update.labDescriptorDelayMs ?? 0
      labDescriptorMode = update.labDescriptorMode ?? 'normal'
      labDescriptorRequests = 0
      labHeadDelayMs = update.labHeadDelayMs ?? 0
      labRevision = update.labRevision
      labHeadMode = update.labHeadMode ?? 'normal'
      labHeadRequests = 0
      revision += 1
      return HttpResponse.json({ revision })
    }),
    http.head(
      `${origin}/use-case-manifest/:slug/experience/:revision/index.html`,
      async ({ params }) => {
        const item = entries().find((item) => item.name === params.slug)
        if (!item?.experience || item.experience.revision !== params.revision)
          return new HttpResponse(null, { status: 404 })
        labHeadRequests += 1
        const headers = labEntryHeaders()
        const failed = labHeadMode === 'error'
        if (labHeadDelayMs) await Bun.sleep(labHeadDelayMs)
        return failed
          ? new HttpResponse(null, { status: 503 })
          : new HttpResponse(null, { headers })
      }
    ),
    http.get(`${origin}/use-case-manifest/*`, async ({ request }) => {
      const path = decodeURIComponent(
        new URL(request.url).pathname.slice('/use-case-manifest/'.length)
      )
      if (mode === 'detail-attachments') {
        const separator = path.indexOf('/')
        const detail = (await detailAttachmentCases()).find(
          ({ item }) => item.name === path.slice(0, separator)
        )
        const key = path.slice(separator + 1)
        const asset = separator > 0 ? detail?.assets.get(key) : undefined
        if (!detail || !asset) return new HttpResponse(null, { status: 404 })
        if (
          htmlIntroductionBytes &&
          detail.item.name === 'interactive-introduction' &&
          (key === 'attachment/attachment.json' || key === 'attachment/introduction.html')
        ) {
          return new HttpResponse(
            sizedHtmlIntroduction(
              detail.assets,
              htmlIntroductionBytes,
              key,
              corruptHtmlIntroduction
            ) as BodyInit,
            { headers: { 'Content-Type': asset.type, 'Cache-Control': 'no-store' } }
          )
        }
        if (key === detail.item.case.file_name) packageRequests += 1
        return new HttpResponse(asset.bytes as BodyInit, {
          headers: {
            'Content-Type': asset.type,
            'Content-Length': String(asset.bytes.length),
            ...(asset.downloadName && {
              'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(asset.downloadName)}`
            })
          }
        })
      }
      if (mode.startsWith('attachment-') && path.startsWith('attachment-demo/')) {
        const key = path.slice('attachment-demo/'.length)
        const sample = await attachmentSample(mode)
        const fileResponse = (bytes: Buffer, headers: Record<string, string> = {}) =>
          new HttpResponse(bytes as BodyInit, { headers })
        if (key === 'attachment-demo.science') return fileResponse(sample.bytes)
        if (key.startsWith('extracted/')) {
          const name = key.slice('extracted/'.length)
          if (name === 'session.json' && mode.endsWith('-archive'))
            return new HttpResponse(null, { status: 404 })
          const file = sample.files.get(name)
          if (file && name === 'manifest.json' && mode === 'attachment-removed') {
            const manifest = JSON.parse(file.toString('utf8'))
            delete manifest.requiredFeatures
            return HttpResponse.json(manifest)
          }
          if (file) return fileResponse(file, { 'Content-Type': 'application/json' })
        }
        if (key.startsWith('attachment/')) {
          const name = key.slice('attachment/'.length)
          if (
            ['attachment-transition', 'attachment-replaced'].includes(mode) &&
            name.endsWith('.csv')
          )
            changedAttachment = true
          const version = changedAttachment ? await scienceAttachmentSample(2) : sample
          const file = version.files.get(key)
          if (
            mode === 'attachment-replaced' &&
            changedAttachment &&
            name === 'attachment.json' &&
            file
          ) {
            const index = JSON.parse(file.toString('utf8'))
            for (const entry of index.files) {
              if (entry.name.endsWith('.csv')) entry.id = 'att_replacement'
            }
            return HttpResponse.json(index)
          }
          if (file)
            return fileResponse(
              file,
              name === 'attachment.json'
                ? { 'Content-Type': 'application/json' }
                : {
                    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`
                  }
            )
        }
      }
      for (const item of entries()) {
        if (item.experience) {
          const prefix = `${item.name}/experience/${item.experience.revision}/`
          if (path === `${prefix}project-dialog.js` || path === `${prefix}project-dialog.css`) {
            const asset = await standaloneLabAsset(path.slice(prefix.length))
            return asset
              ? new HttpResponse(await asset.text(), { headers: { 'Content-Type': asset.type } })
              : new HttpResponse(null, { status: 404 })
          }
          if (path === `${prefix}${labDescriptor.screenshot.file_name}`)
            return new HttpResponse(labScreenshot, { headers: { 'Content-Type': 'image/svg+xml' } })
          // The sample with a published video also has a compact introduction preview.
          const hasPreview = Boolean(item.video)
          if (path === `${prefix}lab.json`) {
            labDescriptorRequests += 1
            const responseMode = labDescriptorMode
            if (
              labDescriptorDelayMs &&
              (!labDescriptorDelaySlug || labDescriptorDelaySlug === item.name)
            )
              await Bun.sleep(labDescriptorDelayMs)
            if (responseMode !== 'normal')
              return new HttpResponse(null, { status: responseMode === 'missing' ? 404 : 503 })
            return HttpResponse.json({
              ...labDescriptor,
              assets: hasPreview ? [labPreviewAsset] : []
            })
          }
          if (
            path === `${prefix}introduction.mp4` ||
            (hasPreview && path === `${prefix}introduction-preview.mp4`)
          ) {
            const media = Bun.file(new URL('../fixtures/lab-introduction.mp4', import.meta.url))
            return new HttpResponse(await media.arrayBuffer(), {
              headers: { 'Content-Type': 'video/mp4' }
            })
          }
          if (path === `${prefix}video.html`) return HttpResponse.html(labFilm)
          if (path === `${prefix}${labDescriptor.entry.file_name}`)
            return HttpResponse.html(labDocument, { headers: labEntryHeaders() })
        }
        // Serve unchanged session JSON and objects restored to their storage-key directories.
        const prefix = `${item.name}/extracted/`
        if (path.startsWith(prefix)) {
          const file = path.slice(prefix.length)
          if (file === 'records.json' && recordsMode !== 'normal')
            return new HttpResponse(null, { status: recordsMode === 'missing' ? 404 : 503 })
          const bytes = packages.get(item.name)?.extractedFiles[file]
          if (!bytes) return new HttpResponse(null, { status: 404 })
          const chunkDelay =
            file === 'session.json'
              ? replayChunkDelayMs
              : file === 'records.json'
                ? recordsChunkDelayMs
                : 0
          return new HttpResponse(
            chunkDelay ? delayedBody(bytes, chunkDelay) : (bytes as BodyInit),
            {
              headers: {
                'Content-Type': file.endsWith('.json')
                  ? 'application/json'
                  : 'application/octet-stream'
              }
            }
          )
        }
        if (item.cover && path === `${item.name}/${item.cover.file_name}`) {
          return new HttpResponse(mockUseCaseCover, {
            headers: { 'Content-Type': 'image/svg+xml' }
          })
        }
        if (item.introduction && path === `${item.name}/${item.introduction.file_name}`)
          return HttpResponse.text(`# ${item.title}\n\nLocal sample introduction.`, {
            headers: { 'Content-Type': 'text/markdown' }
          })
        if (
          path === `${item.name}/${item.case.file_name}` ||
          (item.case.release_url && path === `releases/${item.name}.science`)
        ) {
          packageRequests += 1
          const responseMode = packageMode
          if (packageDelayMs) await new Promise((resolve) => setTimeout(resolve, packageDelayMs))
          if (responseMode === 'error') return new HttpResponse(null, { status: 503 })
          if (responseMode === 'empty') return new HttpResponse(new Uint8Array())
          if (responseMode === 'oversized')
            return new HttpResponse('too large', {
              headers: { 'Content-Length': String(2 * 1024 ** 3 + 1) }
            })
          const sample = packages.get(item.name)
          if (!sample) return new HttpResponse(null, { status: 404 })
          return new HttpResponse(
            replayChunkDelayMs
              ? delayedBody(sample.bytes, replayChunkDelayMs)
              : (sample.bytes as BodyInit),
            {
              headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(sample.sizeBytes),
                'Content-Disposition': 'attachment; filename="sample.science"'
              }
            }
          )
        }
      }
      return new HttpResponse(null, { status: 404 })
    })
  ]
}

// Slow but active response bodies exercise idle deadlines through the real HTTP adapter.
const delayedBody = (bytes: Uint8Array, delayMs: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  let offset = 0
  const size = Math.ceil(bytes.length / 18)
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const send = () => {
        const end = Math.min(offset + size, bytes.length)
        controller.enqueue(bytes.slice(offset, end))
        offset = end
        if (offset === bytes.length) controller.close()
        else timer = setTimeout(send, delayMs)
      }
      send()
    },
    cancel() {
      clearTimeout(timer)
    }
  })
}
