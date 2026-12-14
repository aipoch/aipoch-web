import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { AttachmentNote } from '@/app/(commonLayout)/open-science/use-cases/_components/attachment-note'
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

const reader = {
  slug: 'case / 雨',
  readImage: async () => new Blob()
}

const markdown = (text: string) =>
  renderToStaticMarkup(<AttachmentNote format="md" {...reader} index={index} text={text} />)

test('a linked image provides a label for the outer link instead of nesting interactive elements', () => {
  const html = markdown(
    '[![Local plot](figure.png)](./data%20file.csv)\n\n[**![External plot](figure.png)**](HTTPS://example.com)'
  )
  expect(html.match(/<a\b/g)).toHaveLength(2)
  expect(html).toContain('>Local plot</a>')
  expect(html).toContain('href="https://example.com/"')
  expect(html).toContain('<strong>External plot</strong></a>')
})

test('a standalone image opens the indexed file while unsupported targets remain text', () => {
  const html = markdown(
    '![Plot](figure.png)\n\n[Unknown](missing.txt)\n\n[Insecure](http://example.com)\n\n[Invalid](https://name@example.com)'
  )
  expect(html.match(/<a\b/g)).toHaveLength(1)
  expect(html).toContain('>Plot</a>')
  expect(html).toContain('target="_blank" rel="noopener"')
  expect(html).toContain(
    '/open-science/use-cases/case%20%2F%20%E9%9B%A8/attachment?file=figure.png&amp;sha256=0000000000000000000000000000000000000000000000000000000000000000&amp;project=project&amp;session=session'
  )
  expect(html).not.toContain('<img ')
})

test('selects the package note format and defaults legacy indexes to Markdown', () => {
  const markdown = file('introduction.md')
  const html = file('introduction.html')
  const files = [file('attachment.md'), markdown, html]
  expect(attachmentNote({ ...index, files })).toBe(markdown)
  expect(attachmentNote({ ...index, files, introductionFormat: 'html' })).toBe(html)
  expect(
    attachmentNote({ ...index, files: [markdown], introductionFormat: 'html' })
  ).toBeUndefined()
})

test('a note can link to an ordinary attachment.md but cannot link to itself', () => {
  const files = [file('attachment.md'), file('introduction.md')]
  const html = renderToStaticMarkup(
    <AttachmentNote
      format="md"
      index={{ ...index, files }}
      text={'[Notes](./attachment.md) and [Introduction](./%69ntroduction.md)'}
      {...reader}
    />
  )
  expect(html.match(/<a\b/g)).toHaveLength(1)
  expect(html).toContain('>Notes</a>')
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
    '[Bare](caf%C3%A9%20%231%25.csv)',
    '[Attachment](attachment/caf%C3%A9%20%231%25.csv)',
    '[Relative attachment](./attachment/caf%C3%A9%20%231%25.csv)',
    '[Unknown traversal](../attachment/caf%C3%A9%20%231%25.csv)',
    `[Skill](./.resources/skill/${id})`,
    `[![Connector](icon.png)](./.resources/connector/${id})`,
    `[Unknown](./.resources/specialist/${id})`
  ].join('\n\n')
  const html = renderToStaticMarkup(
    <AttachmentNote format="md" {...reader} index={fixture} text={text} />
  )
  expect(html.match(/<a\b/g)).toHaveLength(5)
  for (const label of ['Data', 'Bare', 'Attachment', 'Relative attachment', 'Skill'])
    expect(html).toContain(`>${label}</a>`)
  expect(html.match(/file=caf%C3%A9\+%231%25.csv/g)).toHaveLength(4)
  expect(html).toContain('Reference only')
})

test('Markdown resolves all native path variants to the same indexed file IDs', () => {
  const resource = { kind: 'skill' as const, id: 'test', name: 'Test skill' }
  const fixture = { ...index, files: [...index.files, { ...file('test.zip'), resource }] }
  const prefixes = ['./', '', 'attachment/', './attachment/']
  const text = prefixes
    .map((prefix) => `![Figure](${prefix}figure.png) [Skill](${prefix}.resources/skill/test)`)
    .join('\n\n')
  const html = renderToStaticMarkup(
    <AttachmentNote format="md" {...reader} index={fixture} text={text} />
  )
  expect(html.match(/\?file=figure\.png&amp;/g)).toHaveLength(4)
  expect(html.match(/\?file=test\.zip&amp;/g)).toHaveLength(4)
})

test('Markdown anchors resolve within the note', () => {
  const html = markdown('[Jump](#flow-rate)\n\n## Flow rate')
  const headingId = html.match(/<h2 id="([^"]*)">Flow rate/)?.[1]
  expect(headingId).toBeDefined()
  expect(html).toContain(`<a href="#${headingId}">Jump</a>`)
})

test('GFM footnote references and back links use the same scoped IDs', () => {
  const html = markdown('First[^來源]. Second[^來源].\n\n[^來源]: Field data.')
  const footnote = html.match(/<li id="([^"]+)">/)?.[1]
  const label = html.match(/<h2[^>]*id="([^"]+)">Footnotes/)?.[1]
  expect(footnote).toMatch(/^attachment-note-.+-user-content-fn-來源$/)
  expect(label).toMatch(/^attachment-note-.+-footnote-label$/)
  const references = [...html.matchAll(/<a ([^>]*id="([^"]*fnref-來源[^"]*)"[^>]*)>/g)]
  expect(references).toHaveLength(2)
  for (const [, reference, id] of references) {
    expect(reference).toContain(`href="#${encodeURIComponent(footnote ?? '')}"`)
    expect(reference).toContain(`aria-describedby="${label}"`)
    expect(html).toContain(`href="#${encodeURIComponent(id)}"`)
  }
})

test('Markdown bounds the rendered node count for large notes', () => {
  const html = markdown(`${'Block\n\n'.repeat(7_000)}After the node limit`)
  expect(html).toContain('<p>Block</p>')
  expect(html).not.toContain('After the node limit')
  expect(html).toContain('Some note content could not be displayed.')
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
