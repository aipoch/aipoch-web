import {
  fetchGuidedLabDescriptor,
  fetchUseCaseLabManifestUrl
} from '@/service/open-science-use-cases.server'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const descriptor = await fetchUseCaseLabManifestUrl(id)
  const headers = { 'Cache-Control': 'no-store' }
  if (!descriptor) return new Response(null, { status: 404, headers })
  const media = await fetchGuidedLabDescriptor(descriptor, request.signal).catch(() => undefined)
  if (!media) return new Response(null, { status: 503, headers })
  const { screenshotUrl, previewUrl } = media
  return Response.json({ screenshotUrl, previewUrl }, { headers })
}
