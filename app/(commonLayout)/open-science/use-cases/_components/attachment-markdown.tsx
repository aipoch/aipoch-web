'use client'

import type { Element, Root } from 'hast'
import type { ComponentProps, ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'
import { MAX_NOTE_DEPTH, MAX_NOTE_NODES, NOTE_TRUNCATED } from './attachment-note-limits'

export type AnchorAppearance = Pick<
  ComponentProps<'a'>,
  'id' | 'style' | 'className' | 'aria-describedby' | 'aria-label'
>

function normalizeGeneratedId(id: string) {
  try {
    // GFM encodes non-ASCII footnote IDs before matching them with fragment links.
    return decodeURIComponent(id).normalize('NFC')
  } catch {
    return id.normalize('NFC')
  }
}

function prepareNoteTree(anchorPrefix: string) {
  return (root: Root) => {
    let remaining = MAX_NOTE_NODES
    let truncated = false
    function trim(parent: Root | Element, depth: number) {
      let kept = 0
      while (kept < parent.children.length && remaining > 0 && depth < MAX_NOTE_DEPTH) {
        const child = parent.children[kept++]
        remaining--
        if (child.type === 'element') {
          const { properties } = child
          if (typeof properties.id === 'string')
            properties.id = anchorPrefix + normalizeGeneratedId(properties.id)
          if (Array.isArray(properties.ariaDescribedBy))
            properties.ariaDescribedBy = properties.ariaDescribedBy.map((id) => anchorPrefix + id)
          trim(child, depth + 1)
        }
      }
      if (kept < parent.children.length) {
        parent.children.length = kept
        truncated = true
      }
    }
    trim(root, 0)
    if (truncated) root.children.push({ type: 'text', value: NOTE_TRUNCATED })
  }
}

export function AttachmentMarkdown({
  text,
  anchorPrefix,
  link,
  image
}: {
  text: string
  anchorPrefix: string
  link: (href: string | undefined, children: ReactNode, appearance?: AnchorAppearance) => ReactNode
  image: (src: string | undefined, alt?: string) => ReactNode
}) {
  return (
    <ReactMarkdown
      skipHtml
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[
        [prepareNoteTree, anchorPrefix],
        [rehypeSlug, { prefix: anchorPrefix }]
      ]}
      urlTransform={(value, key) => (key === 'href' || key === 'src' ? value : '')}
      components={{
        a: ({
          href,
          children,
          id,
          className,
          'aria-describedby': description,
          'aria-label': label
        }) =>
          link(href, children, {
            id,
            className,
            'aria-describedby': description,
            'aria-label': label
          }),
        img: ({ src, alt }) => image(typeof src === 'string' ? src : undefined, alt)
      }}
    >
      {text}
    </ReactMarkdown>
  )
}
