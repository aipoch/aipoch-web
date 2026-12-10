import { guidedLabEntryUrl } from '@/lib/use-case-manifest'
import {
  fetchGuidedLabStandalone,
  fetchUseCaseLabManifestUrl
} from '@/service/open-science-use-cases.server'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const descriptor = await fetchUseCaseLabManifestUrl(id)
  const headers = { 'Cache-Control': 'no-store' }
  if (!descriptor) return new Response(null, { status: 404, headers })
  const entryUrl = guidedLabEntryUrl(descriptor)
  const standalone = await fetchGuidedLabStandalone(entryUrl, request.signal).catch(() => false)
  return new Response(null, {
    status: 307,
    headers: { ...headers, Location: standalone ? entryUrl : `/open-science/use-cases/${id}` }
  })
}
