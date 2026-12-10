'use client'

import { createContext, type ReactNode, useContext } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  type AttachmentFile,
  type AttachmentIndex,
  PACKAGE_NOTE_FILENAME
} from '@/lib/science-package/attachment-index'

const InsideLink = createContext(false)

function MarkdownImageLabel({ label, link }: { label: string; link: () => ReactNode }) {
  return useContext(InsideLink) ? label : link()
}

export function AttachmentMarkdown({
  text,
  index,
  onFile
}: {
  text: string
  index: AttachmentIndex
  onFile: (file: AttachmentFile) => void
}) {
  const resolve = (href?: string) => {
    if (href && /^https:\/\//i.test(href)) {
      try {
        const external = new URL(href)
        if (!external.username && !external.password) return { url: external.href }
      } catch {
        return {}
      }
      return {}
    }
    if (!href || /[?#\\]/u.test(href)) return {}
    const segments = href.replace(/^\.\//, '').split('/')
    try {
      if (segments.length === 1) {
        const name = decodeURIComponent(segments[0]).normalize('NFC')
        if (name === PACKAGE_NOTE_FILENAME) return {}
        return { file: index.files.find((file) => file.name === name) }
      }
      if (segments.length === 3 && segments[0] === '.resources') {
        const [, kind, encodedId] = segments
        const id = decodeURIComponent(encodedId)
        const file = index.files.find(
          ({ resource }) => resource?.kind === kind && resource.id === id
        )
        if (file) return { file }
        const reference = index.resourceReferences?.find(
          (ref) => ref.kind === kind && ref.id === id
        )
        return { reference }
      }
      return {}
    } catch {
      return {}
    }
  }
  const link = (href: string | undefined, children: ReactNode) => {
    const target = resolve(href)
    if (target.url)
      return (
        <a href={target.url} target="_blank" rel="noreferrer">
          <InsideLink.Provider value>{children}</InsideLink.Provider>
        </a>
      )
    if (target.reference)
      return (
        <span>
          <InsideLink.Provider value>{children}</InsideLink.Provider>{' '}
          <small>(Reference only)</small>
        </span>
      )
    const file = target.file
    return file ? (
      <button
        type="button"
        className="rounded text-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2"
        onClick={() => onFile(file)}
      >
        <InsideLink.Provider value>{children}</InsideLink.Provider>
      </button>
    ) : (
      children
    )
  }
  return (
    <div className="prose prose-sm max-w-none break-words">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        urlTransform={(href) => {
          const target = resolve(href)
          return target.url || target.file || target.reference ? href : ''
        }}
        components={{
          a: ({ href, children }) => link(href, children),
          img: ({ src, alt }) => (
            <MarkdownImageLabel
              label={alt || 'Image'}
              link={() => link(typeof src === 'string' ? src : undefined, alt || 'Image')}
            />
          )
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}
