export const ATTACHMENT_INDEX = 'attachment/attachment.json'
export const ATTACHMENT_FEATURE = 'attachment'
export const RESOURCE_FEATURE = 'attachment-resources-v1'

interface AttachmentResource {
  kind: 'skill' | 'connector' | 'specialist'
  id: string
  name: string
}

export interface AttachmentFile {
  id: string
  name: string
  originalName: string
  categoryId: string | null
  size: number
  sha256: string
  mimeType: string
  resource?: AttachmentResource
  wholeSpecialistPackage?: true
  addedAt: string
  updatedAt?: string
}

export interface AttachmentIndex {
  schemaVersion: 1
  projectId: string
  sessionId: string
  revision: number
  categories: { id: string; name: string; createdAt: string }[]
  files: AttachmentFile[]
  resourceReferences?: AttachmentResource[]
}

export type ReplayAttachments =
  | { extractedBaseUrl: string }
  | { index: AttachmentIndex; files: Record<string, Blob> }

const keyFor = (name: string) => name.normalize('NFC').toLowerCase()
export const isAttachmentName = (value: unknown): value is string => {
  if (typeof value !== 'string') return false
  const name = value.normalize('NFC')
  const key = name.toLowerCase()
  return (
    !!name &&
    name.isWellFormed() &&
    !name.startsWith('.') &&
    !/[. ]$/.test(name) &&
    !/[<>:"/\\|?*\p{Cc}]/u.test(name) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name) &&
    new TextEncoder().encode(name).length <= 255 &&
    key !== 'attachment.json' &&
    (key !== 'attachment.md' || name === 'attachment.md')
  )
}

const string = (value: unknown): value is string => typeof value === 'string' && !!value
const timestamp = (value: unknown) =>
  string(value) &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)$/.test(value) &&
  Number.isFinite(Date.parse(value))
const categoryId = (value: unknown) => string(value) && /^cat_[a-zA-Z0-9-]+$/.test(value)
const unique = (values: string[]) => new Set(values).size === values.length
const resource = (value: AttachmentResource) =>
  !!value &&
  typeof value === 'object' &&
  Object.keys(value).length === 3 &&
  ['skill', 'connector', 'specialist'].includes(value.kind) &&
  string(value.id) &&
  value.id.length <= 512 &&
  string(value.name) &&
  value.name.length <= 512

/** The desktop v1 index is independent of the main package inventory. */
export const parseAttachmentIndex = (value: unknown, features: readonly string[]) => {
  const index = value as AttachmentIndex | null
  if (
    !index ||
    index.schemaVersion !== 1 ||
    !string(index.projectId) ||
    !string(index.sessionId) ||
    !Number.isSafeInteger(index.revision) ||
    index.revision <= 0 ||
    !Array.isArray(index.categories) ||
    index.categories.length > 50 ||
    !Array.isArray(index.files) ||
    index.files.length > 100 ||
    (index.resourceReferences !== undefined &&
      (!Array.isArray(index.resourceReferences) || index.resourceReferences.length > 50))
  )
    throw new Error('Invalid attachment index.')

  const references = index.resourceReferences ?? []
  const categories = new Set(index.categories.map((category) => category?.id))
  if (
    (!index.files.length && !references.length) ||
    categories.size !== index.categories.length ||
    !index.categories.every(
      (category) =>
        category &&
        categoryId(category.id) &&
        string(category.name) &&
        category.name === category.name.trim() &&
        [...category.name].length <= 64 &&
        !/\p{Cc}/u.test(category.name) &&
        timestamp(category.createdAt)
    ) ||
    !unique(index.categories.map(({ name }) => keyFor(name))) ||
    !references.every(resource) ||
    !index.files.every(
      (file) =>
        file &&
        string(file.id) &&
        /^att_[a-zA-Z0-9-]+$/.test(file.id) &&
        isAttachmentName(file.name) &&
        string(file.originalName) &&
        string(file.mimeType) &&
        Number.isSafeInteger(file.size) &&
        file.size >= 0 &&
        file.size <= 10 * 1024 ** 3 &&
        string(file.sha256) &&
        /^[a-f0-9]{64}$/.test(file.sha256) &&
        timestamp(file.addedAt) &&
        (file.updatedAt === undefined || timestamp(file.updatedAt)) &&
        (file.categoryId === null ||
          (file.name !== 'attachment.md' && categories.has(file.categoryId))) &&
        (file.resource === undefined ||
          (resource(file.resource) && file.name !== 'attachment.md' && file.categoryId === null)) &&
        (file.wholeSpecialistPackage === undefined ||
          (file.wholeSpecialistPackage === true && file.resource?.kind === 'specialist'))
    ) ||
    !unique(index.files.map(({ id }) => id)) ||
    !unique(index.files.map(({ name }) => keyFor(name)))
  )
    throw new Error('Invalid attachment index entries.')

  const resources = index.files.flatMap(({ resource }) => (resource ? [resource] : []))
  if (
    resources.length > 50 ||
    index.files.length - resources.length > 50 ||
    !unique([...resources, ...references].map(({ kind, id }) => `${kind}:${id}`)) ||
    Boolean(resources.length || references.length) !== features.includes(RESOURCE_FEATURE)
  )
    throw new Error('Invalid attachment resource declaration.')
  return index
}
