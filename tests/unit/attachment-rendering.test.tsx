import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { AttachmentMarkdown } from '@/app/(commonLayout)/open-science/use-cases/_components/attachment-markdown'
import {
  attachmentFolderLabel,
  attachmentNote
} from '@/app/(commonLayout)/open-science/use-cases/_components/attachment-presentation'
import { buildCsvPreviewModel } from '@/app/(commonLayout)/open-science/use-cases/_components/file-preview'
import type { AttachmentFile, AttachmentIndex } from '@/lib/science-package/attachment-index'

const file = (name: string): AttachmentFile => ({
  id: name,
  name,
  originalName: name,
  categoryId: null,
  size: 1,
  mimeType: 'application/octet-stream',
  sha256: '0'.repeat(64),
  addedAt: '2026-12-06T00:00:00Z'
})

const index: AttachmentIndex = {
  schemaVersion: 1,
  projectId: 'project',
  sessionId: 'session',
  revision: 1,
  categories: [],
  files: [file('data file.csv'), file('figure.png')]
}

const markdown = (text: string) =>
  renderToStaticMarkup(<AttachmentMarkdown index={index} text={text} onFile={() => {}} />)

test('a linked image provides a label for the outer link instead of nesting interactive elements', () => {
  const html = markdown(
    '[![Local plot](figure.png)](./data%20file.csv)\n\n[**![External plot](figure.png)**](HTTPS://example.com)'
  )
  expect(html.match(/<button\b/g)).toHaveLength(1)
  expect(html).toContain('>Local plot</button>')
  expect(html).toContain('href="https://example.com/"')
  expect(html).toContain('<strong>External plot</strong></a>')
})

test('a standalone image opens the indexed file while unsupported targets remain text', () => {
  const html = markdown(
    '![Plot](figure.png)\n\n[Unknown](missing.txt)\n\n[Insecure](http://example.com)\n\n[Invalid](https://name@example.com)'
  )
  expect(html.match(/<button\b/g)).toHaveLength(1)
  expect(html).toContain('>Plot</button>')
  expect(html).not.toContain('<a ')
  expect(html).not.toContain('<img ')
})

test('only the root introduction.md is the package note', () => {
  const attachment = file('attachment.md')
  const intro = file('introduction.md')
  expect(attachmentNote({ ...index, files: [attachment, intro] })).toBe(intro)
  expect(attachmentNote({ ...index, files: [attachment] })).toBeUndefined()
})

test('a note can link to an ordinary attachment.md but cannot link to itself', () => {
  const files = [file('attachment.md'), file('introduction.md')]
  const html = renderToStaticMarkup(
    <AttachmentMarkdown
      index={{ ...index, files }}
      text={'[Notes](./attachment.md) and [Introduction](./%69ntroduction.md)'}
      onFile={() => {}}
    />
  )
  expect(html.match(/<button\b/g)).toHaveLength(1)
  expect(html).toContain('>Notes</button>')
})

test('distinguishes identically named folders even when parents follow children in the index', () => {
  const categories = [
    { id: 'cat_leftData', name: 'Data', parentId: 'cat_left', createdAt: '2026-12-10T00:00:00Z' },
    { id: 'cat_rightData', name: 'Data', parentId: 'cat_right', createdAt: '2026-12-10T00:00:00Z' },
    { id: 'cat_left', name: 'North', createdAt: '2026-12-10T00:00:00Z' },
    { id: 'cat_right', name: 'South', createdAt: '2026-12-10T00:00:00Z' }
  ]
  expect(attachmentFolderLabel(categories, categories[0])).toBe('North / Data')
  expect(attachmentFolderLabel(categories, categories[1])).toBe('South / Data')
  const literal = { ...categories[2], name: 'North / Data' }
  expect(attachmentFolderLabel([literal], literal)).toBe('"North / Data"')
})

test('resolves native note destinations by filename or exact resource identity', () => {
  const resource = { kind: 'skill' as const, id: 'publisher/skill #1%', name: 'Skill' }
  const data = file('café #1%.csv')
  const connector = { kind: 'connector' as const, id: resource.id, name: 'Connector' }
  const fixture = {
    ...index,
    files: [data, file('icon.png'), { ...file('skill.zip'), resource }],
    resourceReferences: [connector]
  }
  const id = encodeURIComponent(resource.id)
  const text = [
    '[Data](./cafe%CC%81%20%231%25.csv)',
    `[Skill](./.resources/skill/${id})`,
    `[![Connector](icon.png)](./.resources/connector/${id})`,
    `[Unknown](./.resources/specialist/${id})`
  ].join('\n\n')
  const html = renderToStaticMarkup(
    <AttachmentMarkdown index={fixture} text={text} onFile={() => {}} />
  )
  expect(html.match(/<button\b/g)).toHaveLength(2)
  expect(html).toContain('>Data</button>')
  expect(html).toContain('>Skill</button>')
  expect(html).toContain('Reference only')
  expect(html).not.toContain('href=')
})

test('CSV retains only preview rows and counts the widest row across a million short rows', () => {
  const text = `value\n${'a\n'.repeat(1_000_000)}${','.repeat(30)}tail`
  expect(text.length).toBeLessThan(2 * 1024 * 1024)
  const preview = buildCsvPreviewModel(text)
  expect(preview).toMatchObject({
    rowCount: 1_000_001,
    columnCount: 31,
    hiddenColumnCount: 7,
    totalKnown: false
  })
  expect(preview?.rows).toHaveLength(100)
})

test('CSV keeps quoted fields and counts values outside the visible columns', () => {
  const text = [
    ',,',
    'a,b,c',
    '"comma, value","line\r\nbreak","escaped ""quote"""',
    ',,',
    `${','.repeat(24)}outside preview`
  ].join('\r\n')
  const preview = buildCsvPreviewModel(text)
  expect(preview).toMatchObject({ rowCount: 2, columnCount: 25, hiddenColumnCount: 1 })
  expect(preview?.rows).toEqual([
    ['comma, value', 'line\r\nbreak', 'escaped "quote"'],
    Array(24).fill('')
  ])
})
