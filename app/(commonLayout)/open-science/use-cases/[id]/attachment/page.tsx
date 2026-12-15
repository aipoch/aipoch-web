import { isAttachmentIdentity } from '@/lib/science-package/attachment-index'
import { fetchUseCaseDetail } from '@/service/open-science-use-cases.server'
import { AttachmentTab } from './attachment-tab'

type Query = Record<string, string | string[] | undefined>
export const dynamic = 'force-dynamic'

export default async function AttachmentPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Query>
}) {
  const [{ id: slug }, query] = await Promise.all([params, searchParams])
  const identity = { projectId: query.project, sessionId: query.session }
  if (
    !isAttachmentIdentity(identity) ||
    typeof query.file !== 'string' ||
    !/^att_[a-zA-Z0-9-]+$/.test(query.file) ||
    typeof query.sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(query.sha256)
  ) {
    return <p role="alert">Invalid attachment link.</p>
  }
  const entry = await fetchUseCaseDetail(slug)
  if (!entry?.package) return <p role="alert">Research package not found.</p>
  return (
    <AttachmentTab
      slug={slug}
      info={entry.package}
      locator={{ ...identity, id: query.file, sha256: query.sha256 }}
    />
  )
}
