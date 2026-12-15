import {
  type DefaultTreeAdapterMap,
  type DefaultTreeAdapterTypes,
  defaultTreeAdapter,
  Parser,
  type Token,
  Tokenizer
} from 'parse5'
import type { AttachmentIndex } from '@/lib/science-package/attachment-index'
import { createNoteImages, noteImageMimeType, type ReadNoteImage } from './attachment-note-images'
import { MAX_NOTE_DEPTH, MAX_NOTE_NODES } from './attachment-note-limits'
import { resolveNoteTarget } from './attachment-note-target'

type ImagePart = { blob: Blob; fileId: string }
type DocumentPart = string | ImagePart

export class HtmlIntroductionComplexityError extends Error {
  constructor() {
    super('This HTML introduction is too complex to preview. Download it to view it.')
  }
}

// parse5 7.3.0 coalesces runs of character tokens here. Only the leading newline
// check needs their text. Recheck this protected hook when updating parse5.
class IntroductionTokenizer extends Tokenizer {
  protected override _appendCharToCurrentCharacterToken(
    type: Token.CharacterToken['type'],
    chars: string
  ): void {
    const token = this.currentCharacterToken
    if (token?.type === type && token.chars.length >= 2) return
    super._appendCharToCurrentCharacterToken(type, chars)
  }
}

function parseHtmlIntroduction(html: string) {
  // Enforce the budget during parsing as well as on the final tree. Malformed HTML can
  // move nodes in and out of the tree while the parser reconstructs formatting elements.
  let nodes = 0
  let depth = 0
  const count = (added = 1) => {
    nodes += added
    if (nodes > MAX_NOTE_NODES) throw new HtmlIntroductionComplexityError()
  }
  const parser = new Parser<DefaultTreeAdapterMap>({
    sourceCodeLocationInfo: true,
    treeAdapter: {
      ...defaultTreeAdapter,
      createElement: (...args) => {
        count()
        return defaultTreeAdapter.createElement(...args)
      },
      createCommentNode: (...args) => {
        count()
        return defaultTreeAdapter.createCommentNode(...args)
      },
      insertText: (parent) => {
        const before = parent.childNodes.length
        defaultTreeAdapter.insertText(parent, '')
        count(parent.childNodes.length - before)
      },
      insertTextBefore: (parent, _text, reference) => {
        const before = parent.childNodes.length
        defaultTreeAdapter.insertTextBefore(parent, '', reference)
        count(parent.childNodes.length - before)
      },
      onItemPush: () => {
        if (++depth > MAX_NOTE_DEPTH) throw new HtmlIntroductionComplexityError()
      },
      onItemPop: () => {
        depth--
      }
    }
  })
  parser.tokenizer = new IntroductionTokenizer(parser.options, parser)
  parser.tokenizer.write(html, true)
  return parser.document
}

// Use source offsets to preserve the author's doctype, DOM, styles and script text.
export async function attachmentHtmlParts(
  html: string,
  index: AttachmentIndex,
  noteId: string,
  readImage: ReadNoteImage,
  signal: AbortSignal
): Promise<DocumentPart[]> {
  type Span = { startOffset: number; endOffset: number }
  type Source = { src: Span; srcset?: Span; value: string }
  const sources: Source[] = []
  const nodes: { node: DefaultTreeAdapterTypes.Node; depth: number }[] = [
    { node: parseHtmlIntroduction(html), depth: 0 }
  ]
  let visited = 0
  for (let item = nodes.pop(); item; item = nodes.pop()) {
    const { node, depth } = item
    if (++visited > MAX_NOTE_NODES || depth > MAX_NOTE_DEPTH)
      throw new HtmlIntroductionComplexityError()
    if ('childNodes' in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i--)
        nodes.push({ node: node.childNodes[i], depth: depth + 1 })
    }
    if (
      !defaultTreeAdapter.isElementNode(node) ||
      node.tagName !== 'img' ||
      node.namespaceURI !== 'http://www.w3.org/1999/xhtml'
    )
      continue
    const attrs = node.sourceCodeLocation?.attrs
    const value = node.attrs.find((attribute) => attribute.name === 'src')?.value
    if (attrs?.src && value) sources.push({ src: attrs.src, srcset: attrs.srcset, value })
  }

  // Foster parenting can change DOM order around tables. The budget follows source order.
  sources.sort((left, right) => left.src.startOffset - right.src.startOffset)
  const images = createNoteImages(readImage)
  const clear = images.clear
  signal.addEventListener('abort', clear, { once: true })

  try {
    const files = new Map<string, Promise<ImagePart | undefined>>()
    const parts: (DocumentPart | Promise<ImagePart | undefined>)[] = []
    let offset = 0
    for (const { src, srcset, value } of sources) {
      signal.throwIfAborted()
      const target = resolveNoteTarget(value, index, noteId)
      if (target?.type !== 'file') continue
      const { file } = target
      let part = files.get(file.id)
      if (!part) {
        const blob = images.blob(file)
        part =
          blob?.then(
            (blob) => ({ blob, fileId: file.id }),
            () => undefined
          ) ?? Promise.resolve(undefined)
        files.set(file.id, part)
      }
      const attributes: { span: Span; value?: Promise<ImagePart | undefined> }[] = [
        { span: src, value: part }
      ]
      // At high pixel densities, an alternate srcset candidate can override the verified src.
      if (srcset && noteImageMimeType(file)) {
        attributes.push({ span: srcset })
        attributes.sort((left, right) => left.span.startOffset - right.span.startOffset)
      }
      for (const { span, value } of attributes) {
        parts.push(html.slice(offset, span.startOffset))
        if (value) parts.push(value)
        offset = span.endOffset
      }
    }
    parts.push(html.slice(offset))
    const ready = await Promise.all(parts)
    signal.throwIfAborted()
    return ready.filter((part): part is DocumentPart => part !== undefined)
  } finally {
    signal.removeEventListener('abort', clear)
    clear()
  }
}
