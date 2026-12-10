import type { AttachmentIndex } from '@/lib/science-package/attachment-index'

export function attachmentNote(index: AttachmentIndex) {
  const rootFiles = index.files.filter((file) => file.categoryId === null && !file.resource)
  return (
    rootFiles.find((file) => file.name === 'introduction.md') ??
    rootFiles.find((file) => file.name === 'attachment.md')
  )
}

export function attachmentFolderLabel(
  categories: AttachmentIndex['categories'],
  folder: AttachmentIndex['categories'][number]
) {
  // The validated index guarantees that parent IDs form a tree, regardless of array order.
  const names = [folder.name]
  let parentId = folder.parentId
  while (parentId) {
    const parent = categories.find(({ id }) => id === parentId)
    if (!parent) break
    names.unshift(parent.name)
    parentId = parent.parentId
  }
  return names.join(' / ')
}
