'use client'

// Client components still render on the server in Next.js, so the message
// markdown is present in the SSR HTML. Code highlighting and Mermaid load
// after hydration inside session-markdown-streamdown.
import SessionMarkdownStreamdown from './session-markdown-streamdown'

export const SessionMarkdown = ({ content }: { content: string }) => (
  <SessionMarkdownStreamdown content={content} />
)
