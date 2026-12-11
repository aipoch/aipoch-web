import { type CSSProperties, createElement, type ReactNode } from 'react'
import { MAX_NOTE_DEPTH, MAX_NOTE_NODES, NOTE_TRUNCATED } from './attachment-note-limits'

const htmlNamespace = 'http://www.w3.org/1999/xhtml'
const containers = new Set(['main', 'header', 'footer', 'aside', 'nav'])
const textElements = new Set([
  'article',
  'section',
  'div',
  'span',
  'p',
  'blockquote',
  'pre',
  'code',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'br',
  'hr',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'figure',
  'figcaption',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'del',
  'ins',
  'mark',
  'small',
  'sub',
  'sup',
  'table',
  'caption',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td'
])
const color = /^(?:[a-z]+|#[a-f0-9]{3,8}|(?:rgba?|hsla?)\([0-9.,% +/-]+\))$/i
const styles = {
  color,
  backgroundColor: color,
  textAlign: /^(?:left|right|center|justify|start|end)$/,
  fontWeight: /^(?:normal|bold|[1-9]00)$/,
  fontStyle: /^(?:normal|italic|oblique)$/,
  textDecoration: /^(?:none|underline|line-through|overline)$/
} as const

function noteStyle(element: HTMLElement): CSSProperties | undefined {
  const safeStyle: Record<string, string> = {}
  for (const property of Object.keys(styles) as (keyof typeof styles)[]) {
    const value = element.style[property]
    if (styles[property].test(value)) safeStyle[property] = value
  }
  return Object.keys(safeStyle).length ? (safeStyle as CSSProperties) : undefined
}

const tableSpan = (value: string | null) =>
  value && /^[1-9]\d{0,2}$/.test(value) ? Number(value) : undefined

type ElementProps = { key: number; id?: string; style?: CSSProperties }

export function renderAttachmentHtml(
  text: string,
  anchorPrefix: string,
  link: (href: string | undefined, children: ReactNode, props: ElementProps) => ReactNode,
  image: (src: string | undefined, alt: string | undefined, props: ElementProps) => ReactNode
) {
  if (typeof document === 'undefined') return null
  // Template contents are inert. Rebuild only the allowed HTML nodes in the live document.
  const template = document.createElement('template')
  template.innerHTML = text

  let remaining = MAX_NOTE_NODES
  let truncated = false
  function renderChildren(nodes: NodeListOf<ChildNode>, depth: number) {
    const children: ReactNode[] = []
    for (let key = 0; key < nodes.length; key++) {
      if (remaining === 0 || depth >= MAX_NOTE_DEPTH) {
        truncated = true
        break
      }
      remaining--
      children.push(renderNode(nodes[key], key, depth))
    }
    return children
  }

  function renderNode(node: Node, key: number, depth: number): ReactNode {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent
    if (node.nodeType !== Node.ELEMENT_NODE) return null
    const element = node as HTMLElement
    const tag = containers.has(element.localName) ? 'div' : element.localName
    if (element.namespaceURI !== htmlNamespace) return null
    if (!textElements.has(tag) && tag !== 'a' && tag !== 'img') return null

    const props = {
      key,
      id: element.id ? anchorPrefix + element.id.normalize('NFC') : undefined,
      style: noteStyle(element)
    }
    if (tag === 'img')
      return image(
        element.getAttribute('src') ?? undefined,
        element.getAttribute('alt') ?? undefined,
        props
      )
    if (tag === 'br' || tag === 'hr') return createElement(tag, props)

    const children = renderChildren(element.childNodes, depth + 1)
    if (tag === 'a') return link(element.getAttribute('href') ?? undefined, children, props)
    if (tag === 'td' || tag === 'th')
      return createElement(
        tag,
        {
          ...props,
          colSpan: tableSpan(element.getAttribute('colspan')),
          rowSpan: tableSpan(element.getAttribute('rowspan'))
        },
        children
      )
    return createElement(tag, props, children)
  }

  const children = renderChildren(template.content.childNodes, 0)
  if (truncated) children.push(NOTE_TRUNCATED)
  return children
}
