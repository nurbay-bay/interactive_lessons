import { useState } from 'react'
import { useTranslation } from 'react-i18next'

export function CopyButton({ text, label, className }: { text: string | (() => string); label: string; className?: string }) {
  const { t } = useTranslation()
  const [done, setDone] = useState(false)
  async function copy() {
    const value = typeof text === 'function' ? text() : text
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      // clipboard API needs https or localhost; fall back to a hidden textarea
      const ta = document.createElement('textarea')
      ta.value = value
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setDone(true)
    setTimeout(() => setDone(false), 1500)
  }
  return (
    <button className={className} onClick={copy}>
      {done ? `✅ ${t('t.copied')}` : label}
    </button>
  )
}
