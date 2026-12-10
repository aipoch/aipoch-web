import {
  fetchGuidedLabDescriptor,
  fetchUseCaseLabPublication
} from '@/service/open-science-use-cases.server'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const lab = await fetchUseCaseLabPublication(id, new URL(request.url).searchParams)
  const headers = { 'Cache-Control': 'no-store' }
  if (lab.status !== 200) return new Response(null, { status: lab.status, headers })
  const media = await fetchGuidedLabDescriptor(lab.descriptorUrl, request.signal).catch(
    () => undefined
  )
  if (!media) return new Response(null, { status: 503, headers })
  const { screenshotUrl, previewUrl } = media
  return Response.json({ revision: lab.revision, screenshotUrl, previewUrl }, { headers })
}
