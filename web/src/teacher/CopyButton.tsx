import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '../ui/Icon'

export function CopyButton({ text, label, className }: { text: string | (() => string); label: ReactNode; className?: string }) {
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
      {done ? <><Icon e="✅" /> {t('t.copied')}</> : label}
    </button>
  )
}
