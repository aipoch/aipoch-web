import { guidedLabEntryUrl } from '@/lib/use-case-manifest'
import {
  fetchGuidedLabStandalone,
  fetchUseCaseLabPublication
} from '@/service/open-science-use-cases.server'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { searchParams } = new URL(request.url)
  const lab = await fetchUseCaseLabPublication(id, searchParams)
  const detailUrl = `/open-science/use-cases/${encodeURIComponent(id)}`
  const headers = { 'Cache-Control': 'no-store' }
  if (lab.status === 409) {
    return new Response(
      `<!doctype html><html lang="en"><title>Lab updated</title>
      <p>This Lab has been updated. <a href="${detailUrl}">Open the case details</a>.</p></html>`,
      { status: lab.status, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } }
    )
  }
  if (lab.status === 503) {
    return new Response('The case catalog is temporarily unavailable. Try again shortly.', {
      status: lab.status,
      headers
    })
  }
  if (lab.status !== 200) return new Response(null, { status: lab.status, headers })
  const entryUrl = guidedLabEntryUrl(lab.descriptorUrl)
  const standalone = await fetchGuidedLabStandalone(entryUrl)
  const fallback = searchParams.has('revision')
    ? `${detailUrl}?labRevision=${lab.revision}`
    : detailUrl
  return new Response(null, {
    status: 307,
    headers: { ...headers, Location: standalone ? entryUrl : fallback }
  })
}
