export const ATTACHMENT_INDEX = 'attachment/attachment.json'
export const ATTACHMENT_FEATURE = 'attachment'
const RESOURCE_FEATURE = 'attachment-resources-v1'
const FOLDER_FEATURE = 'attachment-folders-v1'
const CAPACITY_FEATURE = 'attachment-capacity-v1'
export const ATTACHMENT_SUBFEATURES = [RESOURCE_FEATURE, FOLDER_FEATURE, CAPACITY_FEATURE]

const RESOURCE_LIMIT = 50
const LEGACY_FILE_LIMIT = 50
const FILE_LIMIT = 100
const MAX_FOLDER_LEVELS = 4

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
  resourceContentSha256?: string
  wholeSpecialistPackage?: true
  addedAt: string
  updatedAt?: string
}

export interface AttachmentIndex {
  schemaVersion: 1
  projectId: string
  sessionId: string
  revision: number
  categories: { id: string; name: string; createdAt: string; parentId?: string }[]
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
  return (
    !!name &&
    name.isWellFormed() &&
    !name.startsWith('.') &&
    !/[. ]$/.test(name) &&
    !/[<>:"/\\|?*\p{Cc}]/u.test(name) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name) &&
    new TextEncoder().encode(name).length <= 255 &&
    name.toLowerCase() !== 'attachment.json'
  )
}

const string = (value: unknown): value is string => typeof value === 'string' && !!value
const timestamp = (value: unknown) =>
  string(value) &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)$/.test(value) &&
  Number.isFinite(Date.parse(value))
const categoryId = (value: unknown) => string(value) && /^cat_[a-zA-Z0-9-]+$/.test(value)
const unique = (values: string[]) => new Set(values).size === values.length
const digest = (value: unknown) => string(value) && /^[a-f0-9]{64}$/.test(value)
const resource = (value: AttachmentResource) =>
  !!value &&
  typeof value === 'object' &&
  Object.keys(value).length === 3 &&
  ['skill', 'connector', 'specialist'].includes(value.kind) &&
  string(value.id) &&
  value.id.length <= 512 &&
  string(value.name) &&
  value.name.length <= 512

const validFolders = (categories: AttachmentIndex['categories']) => {
  const byId = new Map(categories.map((category) => [category.id, category]))
  return (
    byId.size === categories.length &&
    unique(categories.map(({ name, parentId }) => JSON.stringify([parentId, keyFor(name)]))) &&
    categories.every((category) => {
      let folder = category
      for (let level = 0; level < MAX_FOLDER_LEVELS; level++) {
        if (folder.parentId === undefined) return true
        const parent = byId.get(folder.parentId)
        if (!parent) return false
        folder = parent
      }
      return false
    })
  )
}

const isRootNote = (file: AttachmentFile, name: string) =>
  file.name === name && file.categoryId === null && file.resource === undefined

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
    index.files.length > FILE_LIMIT + RESOURCE_LIMIT ||
    (index.resourceReferences !== undefined &&
      (!Array.isArray(index.resourceReferences) ||
        index.resourceReferences.length > RESOURCE_LIMIT))
  )
    throw new Error('Invalid attachment index.')

  const references = index.resourceReferences ?? []
  const categories = new Set(index.categories.map((category) => category?.id))
  if (
    (!index.files.length && !references.length) ||
    !index.categories.every(
      (category) =>
        category &&
        categoryId(category.id) &&
        string(category.name) &&
        category.name === category.name.trim() &&
        [...category.name].length <= 64 &&
        !/\p{Cc}/u.test(category.name) &&
        (category.parentId === undefined || categoryId(category.parentId)) &&
        timestamp(category.createdAt)
    ) ||
    !validFolders(index.categories) ||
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
        digest(file.sha256) &&
        (file.resourceContentSha256 === undefined || digest(file.resourceContentSha256)) &&
        timestamp(file.addedAt) &&
        (file.updatedAt === undefined || timestamp(file.updatedAt)) &&
        (file.categoryId === null || categories.has(file.categoryId)) &&
        (file.resource === undefined || (resource(file.resource) && file.categoryId === null)) &&
        (file.wholeSpecialistPackage === undefined ||
          (file.wholeSpecialistPackage === true && file.resource?.kind === 'specialist'))
    ) ||
    !unique(index.files.map(({ id }) => id)) ||
    !unique(index.files.map(({ name }) => keyFor(name)))
  )
    throw new Error('Invalid attachment index entries.')

  const resources = index.files.flatMap(({ resource }) => (resource ? [resource] : []))
  const ordinaryFiles = index.files.length - resources.length
  const hasFolders = index.categories.some(({ parentId }) => parentId !== undefined)
  const hasExtendedCapacity = ordinaryFiles > LEGACY_FILE_LIMIT
  if (
    resources.length > RESOURCE_LIMIT ||
    ordinaryFiles > FILE_LIMIT ||
    !unique([...resources, ...references].map(({ kind, id }) => `${kind}:${id}`)) ||
    Boolean(resources.length || references.length) !== features.includes(RESOURCE_FEATURE)
  )
    throw new Error('Invalid attachment resource declaration.')
  if (hasFolders !== features.includes(FOLDER_FEATURE))
    throw new Error('Invalid attachment folder declaration.')
  if (hasExtendedCapacity !== features.includes(CAPACITY_FEATURE))
    throw new Error('Invalid attachment capacity declaration.')

  // Previously published packages used this note and may have decomposed object keys.
  if (!index.files.some((file) => isRootNote(file, 'attachment.md'))) {
    const note = index.files.find(({ name }) => keyFor(name) === 'introduction.md')
    if (note && !isRootNote(note, 'introduction.md'))
      throw new Error('Invalid attachment index note.')
    if (index.files.some(({ name }) => name !== name.normalize('NFC')))
      throw new Error('Invalid attachment index filename normalization.')
  }
  return index
}
