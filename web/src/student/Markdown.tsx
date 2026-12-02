import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { useMemo } from 'react'

/** Renders lesson Markdown safely (lesson text comes from AI output, so always sanitize). */
export function Markdown({ text, inline = false }: { text?: string; inline?: boolean }) {
  const html = useMemo(() => {
    if (!text) return ''
    const raw = inline ? (marked.parseInline(text) as string) : (marked.parse(text) as string)
    return DOMPurify.sanitize(raw)
  }, [text, inline])
  if (inline) return <span className="md" dangerouslySetInnerHTML={{ __html: html }} />
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} />
}
