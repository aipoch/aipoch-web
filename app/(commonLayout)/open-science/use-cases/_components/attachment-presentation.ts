import { type AttachmentIndex, introductionName } from '@/lib/science-package/attachment-index'

export function attachmentNote(index: AttachmentIndex) {
  return index.files.find((file) => file.name === introductionName(index))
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
  // A slash can also appear literally inside a category name.
  return names.map((name) => (/[/"]/u.test(name) ? JSON.stringify(name) : name)).join(' / ')
}
