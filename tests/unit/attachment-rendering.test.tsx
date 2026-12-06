import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { AttachmentMarkdown } from '@/app/(commonLayout)/open-science/use-cases/_components/attachment-markdown'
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
