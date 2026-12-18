import { introductionAssetMime, validIntroductionAssets } from './introduction-assets'
export const ATTACHMENT_INDEX = 'attachment/attachment.json'
export const ATTACHMENT_FEATURE = 'attachment'
export const PACKAGE_NOTE_FILENAME = 'introduction.md'
const RESOURCE_FEATURE = 'attachment-resources-v1'
const FOLDER_FEATURE = 'attachment-folders-v1'
const CAPACITY_FEATURE = 'attachment-capacity-v1'
const CONNECTOR_ZIP_FEATURE = 'attachment-connector-zip-v1'
const DIRECTORY_FEATURE = 'attachment-introduction-directory-v1'
const HTML_FEATURE = 'attachment-introduction-html-v1'
export const ATTACHMENT_SUBFEATURES = [
  HTML_FEATURE,
  DIRECTORY_FEATURE,
  RESOURCE_FEATURE,
  FOLDER_FEATURE,
  CAPACITY_FEATURE,
  CONNECTOR_ZIP_FEATURE
]

const REPLAY_PACKAGE_FEATURES = new Set([
  'literature',
  'ro-crate',
  'content-dedupe',
  'research-film',
  'log-evidence',
  'compute-log-evidence',
  ATTACHMENT_FEATURE,
  ...ATTACHMENT_SUBFEATURES
])

export const assertSupportedPackageFeatures = (features: readonly string[]) => {
  for (const feature of features) {
    if (!REPLAY_PACKAGE_FEATURES.has(feature))
      throw new Error(`Unsupported required feature: ${feature}`)
  }
}

const RESOURCE_LIMIT = 50
const LEGACY_FILE_LIMIT = 50
const FILE_LIMIT = 1000
export const MAX_ATTACHMENT_FILES = FILE_LIMIT + RESOURCE_LIMIT
const MAX_FOLDER_LEVELS = 4

interface AttachmentResource {
  kind: 'skill' | 'connector' | 'specialist'
  id: string
  name: string
}

export interface AttachmentFile {
  introductionPath?: string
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

export interface AttachmentIdentity {
  projectId: string
  sessionId: string
}

export interface AttachmentIndex extends AttachmentIdentity {
  schemaVersion: 1
  introductionFormat?: 'md' | 'html'
  introductionAssets?: AttachmentFile[]
  revision: number
  categories: { id: string; name: string; createdAt: string; parentId?: string }[]
  files: AttachmentFile[]
  resourceReferences?: AttachmentResource[]
}

export type ReplayAttachments =
  | { extractedBaseUrl: string; identity: AttachmentIdentity }
  | { index: AttachmentIndex; files: Record<string, Blob> }

const keyFor = (name: string) => name.normalize('NFC').toLowerCase()
const utf8 = new TextEncoder()

export const isAttachmentName = (name: unknown): name is string => {
  if (typeof name !== 'string') return false
  const key = name.toLowerCase()
  return (
    !!name &&
    name === name.normalize('NFC') &&
    name.isWellFormed() &&
    !name.startsWith('.') &&
    !/[. ]$/.test(name) &&
    !/[<>:"/\\|?*\p{Cc}]/u.test(name) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name) &&
    utf8.encode(name).length <= 255 &&
    key !== 'attachment.json' &&
    (key !== PACKAGE_NOTE_FILENAME || name === PACKAGE_NOTE_FILENAME)
  )
}

const string = (value: unknown): value is string => typeof value === 'string' && !!value

export const isAttachmentIdentity = (value: unknown): value is AttachmentIdentity => {
  const identity = value as Partial<AttachmentIdentity> | null | undefined
  const validId = (id: unknown) => string(id) && /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(id)
  return validId(identity?.projectId) && validId(identity?.sessionId)
}

export const assertSameAttachmentSession = (
  identity: AttachmentIdentity,
  expected?: AttachmentIdentity
) => {
  if (
    expected &&
    (identity.projectId !== expected.projectId || identity.sessionId !== expected.sessionId)
  )
    throw new Error('Attachment index belongs to a different session.')
}

const timestamp = (value: unknown) => {
  if (
    !string(value) ||
    !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      value
    )
  )
    return false

  const date = value.slice(0, 10)
  const midnight = new Date(`${date}T00:00:00Z`)
  // Date can roll an invalid day into the next month.
  return Number.isFinite(midnight.getTime()) && midnight.toISOString().startsWith(date)
}
const categoryId = (value: unknown) => string(value) && /^cat_[a-zA-Z0-9-]+$/.test(value)
const unique = (values: string[]) => new Set(values).size === values.length
const digest = (value: unknown) => string(value) && /^[a-f0-9]{64}$/.test(value)
const resourceText = (value: unknown) => typeof value === 'string' && /^.{1,512}$/su.test(value)
const resource = (value: AttachmentResource) =>
  !!value &&
  typeof value === 'object' &&
  Object.keys(value).length === 3 &&
  ['skill', 'connector', 'specialist'].includes(value.kind) &&
  resourceText(value.id) &&
  resourceText(value.name)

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

type DirectoryMember = { path: string; sha256: string; size: number; mimeType: string }
type DirectoryIndex = Omit<
  AttachmentIndex,
  'schemaVersion' | 'introductionFormat' | 'introductionAssets'
> & {
  schemaVersion: 2
  introduction: { entry: string; format: 'md' | 'html'; files: DirectoryMember[] }
}

function expandIntroduction(raw: DirectoryIndex): AttachmentIndex {
  const { introduction, ...base } = raw
  if (
    !introduction ||
    !['md', 'html'].includes(introduction.format) ||
    Object.keys(introduction).length !== 3 ||
    Object.keys(base).some(
      (k) =>
        ![
          'files',
          'categories',
          'schemaVersion',
          'projectId',
          'sessionId',
          'revision',
          'resourceReferences'
        ].includes(k)
    ) ||
    !Array.isArray(base.files) ||
    base.files.length > MAX_ATTACHMENT_FILES ||
    base.files.some(
      (f) =>
        !f ||
        !string(f.name) ||
        ['introduction', 'introduction.md', 'introduction.html'].includes(keyFor(f.name))
    ) ||
    !Array.isArray(introduction.files) ||
    introduction.files.length > 257 ||
    introduction.files.some(
      (f) =>
        !f ||
        Object.keys(f).length !== 4 ||
        !string(f.path) ||
        !digest(f.sha256) ||
        !Number.isSafeInteger(f.size) ||
        f.size <= 0
    )
  )
    throw new Error('Invalid introduction directory.')
  const { format, entry, files } = introduction
  const note = files.find((f) => f.path === entry)
  const assets = files.filter((f) => f.path !== entry)
  if (
    !note ||
    entry !== `introduction.${format}` ||
    note.mimeType !== (format === 'md' ? 'text/markdown' : 'text/html') ||
    note.size > (format === 'md' ? 10 * 1024 ** 3 : 8 * 1024 ** 2) ||
    assets.length + 1 !== files.length ||
    !validIntroductionAssets(assets, format) ||
    assets.some((a) => a.mimeType !== introductionAssetMime(a.path))
  )
    throw new Error('Invalid introduction members.')
  const ids = new Set(base.files.map((f) => f.id))
  const asFile = ({ path, sha256, size, mimeType }: DirectoryMember): AttachmentFile => {
    let id = `att_intro-${ids.size}`
    while (ids.has(id)) id += '-'
    ids.add(id)
    return {
      id,
      name: path,
      originalName: path,
      introductionPath: path,
      categoryId: null,
      sha256,
      size,
      mimeType,
      addedAt: '1970-01-01T00:00:00.000Z'
    }
  }
  return {
    ...base,
    schemaVersion: 1,
    introductionFormat: format,
    files: [...base.files, asFile(note)],
    introductionAssets: assets.map(asFile)
  }
}

export const attachmentMemberName = (file: AttachmentFile) =>
  file.introductionPath ? `introduction/${file.introductionPath}` : file.name

export const parseAttachmentIndex = (value: unknown, features: readonly string[]) => {
  const raw = value as AttachmentIndex | DirectoryIndex | null
  const directory = raw?.schemaVersion === 2
  if (
    directory !== features.includes(DIRECTORY_FEATURE) ||
    (!directory &&
      raw &&
      typeof raw === 'object' &&
      ('introductionAssets' in raw || 'introduction' in raw)) ||
    (Array.isArray(raw?.files) &&
      raw.files.some((f) => f && typeof f === 'object' && 'introductionPath' in f))
  )
    throw new Error('Invalid introduction feature or reserved field.')
  const index = directory ? expandIntroduction(raw) : raw
  if (
    !index ||
    index.schemaVersion !== 1 ||
    (index.introductionFormat !== undefined &&
      index.introductionFormat !== 'md' &&
      index.introductionFormat !== 'html') ||
    !string(index.projectId) ||
    !string(index.sessionId) ||
    !Number.isSafeInteger(index.revision) ||
    index.revision <= 0 ||
    !Array.isArray(index.categories) ||
    index.categories.length > 50 ||
    !Array.isArray(index.files) ||
    index.files.length > MAX_ATTACHMENT_FILES + Number(directory) ||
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
        (index.introductionFormat !== 'html' ||
          file.name.toLowerCase() !== 'introduction.html' ||
          file.name === 'introduction.html') &&
        ((file.name !== PACKAGE_NOTE_FILENAME && file.name !== introductionName(index)) ||
          (file.categoryId === null && file.resource === undefined)) &&
        (file.wholeSpecialistPackage === undefined ||
          (file.wholeSpecialistPackage === true && file.resource?.kind === 'specialist'))
    ) ||
    !unique(index.files.map(({ id }) => id)) ||
    !unique(index.files.map(({ name }) => keyFor(name)))
  )
    throw new Error('Invalid attachment index entries.')

  const resources = index.files.flatMap(({ resource }) => (resource ? [resource] : []))
  const ordinaryFiles = index.files.length - resources.length - Number(directory)
  const hasFolders = index.categories.some(({ parentId }) => parentId !== undefined)
  const hasExtendedCapacity = ordinaryFiles > LEGACY_FILE_LIMIT
  const hasConnectorArchive = index.files.some(
    (file) => file.resource?.kind === 'connector' && /\.zip$/i.test(file.originalName)
  )
  if (
    resources.length > RESOURCE_LIMIT ||
    ordinaryFiles > FILE_LIMIT ||
    !unique([...resources, ...references].map(({ kind, id }) => `${kind}:${id}`)) ||
    Boolean(resources.length || references.length) !== features.includes(RESOURCE_FEATURE)
  )
    throw new Error('Invalid attachment resource declaration.')
  if (
    index.files.some((file) => isHtmlIntroduction(file, index)) !== features.includes(HTML_FEATURE)
  )
    throw new Error('Invalid HTML introduction declaration.')
  if (hasConnectorArchive !== features.includes(CONNECTOR_ZIP_FEATURE))
    throw new Error('Invalid attachment Connector archive declaration.')
  if (hasFolders !== features.includes(FOLDER_FEATURE))
    throw new Error('Invalid attachment folder declaration.')
  if (hasExtendedCapacity !== features.includes(CAPACITY_FEATURE))
    throw new Error('Invalid attachment capacity declaration.')

  return index
}

export function isHtmlIntroduction(file: AttachmentFile, index?: AttachmentIndex) {
  return index?.introductionFormat === 'html' && file.name === introductionName(index)
}

export function introductionName(index: Pick<AttachmentIndex, 'introductionFormat'>) {
  return index.introductionFormat === 'html' ? 'introduction.html' : PACKAGE_NOTE_FILENAME
}

/** Apply after verification so an inactive legacy member cannot bypass archive integrity checks. */
export function visibleAttachmentIndex(index: AttachmentIndex): AttachmentIndex | undefined {
  const selected = introductionName(index)
  const files = index.files.filter(
    ({ name }) =>
      !['introduction.html', PACKAGE_NOTE_FILENAME].includes(name.toLowerCase()) ||
      name === selected
  )
  if (!files.length && !index.resourceReferences?.length) return undefined
  return files.length === index.files.length ? index : { ...index, files }
}
