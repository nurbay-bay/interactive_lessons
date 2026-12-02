/**
 * HTML/CSS tool: editor with index.html / style.css tabs + live page preview + checks.
 * Contract with the lesson player (same as other tools): props in, onCheck(answer) out.
 * The student's page runs in a sandboxed frame without access to the site (no allow-same-origin).
 */
import { css as cssLang } from '@codemirror/lang-css'
import { html as htmlLang } from '@codemirror/lang-html'
import { indentUnit } from '@codemirror/language'
import { indentWithTab } from '@codemirror/commands'
import { keymap } from '@codemirror/view'
import { EditorView, basicSetup } from 'codemirror'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { L10n, Lang } from '../../lesson/types'
import { previewDoc, type HtmlAnswer, type HtmlConfig } from './check'
import { Icon } from '../../ui/Icon'

export type HtPublicCheck = { name?: L10n | null; points: number; type: string; selector?: string; property?: string; value?: string | string[]; text?: string; min?: number; max?: number; attr?: Record<string, string> }
export type HtOutcome = {
  checks?: { ok: boolean; points: number; max: number; name?: L10n | null; reason?: string; selector?: string; expected?: string; got?: string; missing?: string[] }[] | null
  points: number
  max: number
  last_points?: number | null
  attempts_left?: number | null
}
type Tab = 'html' | 'css'

function initial(config: HtmlConfig, saved: HtmlAnswer | undefined, storageKey: string): HtmlAnswer {
  try {
    const s = localStorage.getItem(storageKey)
    if (s) return JSON.parse(s) as HtmlAnswer
  } catch {
    /* storage unavailable */
  }
  if (saved && typeof saved.html === 'string') return saved
  return { html: config.html ?? '', css: config.css ?? '' }
}

export function HtmlTool(props: {
  config: HtmlConfig
  saved?: HtmlAnswer
  storageKey: string
  checks: HtPublicCheck[]
  lang: Lang
  outcome?: HtOutcome
  disabled?: boolean
  onCheck?: (answer: HtmlAnswer) => Promise<void>
}) {
  const { config, saved, storageKey, checks, lang, outcome, disabled, onCheck } = props
  const { t } = useTranslation()
  const tabs: Tab[] = config.tabs?.length ? config.tabs : ['html', 'css']
  const [tab, setTab] = useState<Tab>(tabs[0])
  const [doc, setDoc] = useState<HtmlAnswer>(() => initial(config, saved, storageKey))
  const [shown, setShown] = useState(() => previewDoc(doc))
  const [big, setBig] = useState(false)
  const [busy, setBusy] = useState(false)
  const hosts = { html: useRef<HTMLDivElement>(null), css: useRef<HTMLDivElement>(null) }
  const views = useRef<Partial<Record<Tab, EditorView>>>({})

  // two editors, created once; the visible one is switched with CSS
  useEffect(() => {
    const start = initial(config, saved, storageKey)
    const make = (kind: Tab) =>
      new EditorView({
        parent: hosts[kind].current!,
        doc: (kind === 'html' ? start.html : start.css) ?? '',
        extensions: [
          basicSetup,
          kind === 'html' ? htmlLang() : cssLang(),
          indentUnit.of('  '),
          keymap.of([indentWithTab]),
          EditorView.editable.of(!disabled),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) setDoc((d) => ({ ...d, [kind]: u.state.doc.toString() }))
          }),
        ],
      })
    views.current = { html: make('html'), css: make('css') }
    return () => Object.values(views.current).forEach((v) => v?.destroy())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, disabled])

  // autosave + live preview (a short pause after typing, so the page does not flicker)
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(doc))
    } catch {
      /* ignore */
    }
    const id = setTimeout(() => setShown(previewDoc(doc)), 400)
    return () => clearTimeout(id)
  }, [doc, storageKey])

  function reset() {
    if (!confirm(t('ht.resetConfirm'))) return
    for (const k of ['html', 'css'] as const) {
      const v = views.current[k]
      v?.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: config[k] ?? '' } })
    }
  }
  async function check() {
    if (!onCheck) return
    setBusy(true)
    try {
      await onCheck(doc)
    } finally {
      setBusy(false)
    }
  }

  const tx = (v?: L10n | null) => v?.[lang] ?? ''
  const noAttempts = outcome?.attempts_left === 0
  return (
    <div className={`httool ${big ? 'big' : ''}`}>
      <div className="pytool-bar">
        <div className="seg">
          {tabs.map((k) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {k === 'html' ? 'index.html' : 'style.css'}
            </button>
          ))}
        </div>
        <button onClick={() => setShown(previewDoc(doc))}>⟳ {t('ht.refresh')}</button>
        <button onClick={() => setBig(!big)}>{big ? `⤡ ${t('ht.small')}` : <><Icon e="⛶" /> {t('ht.big')}</>}</button>
        {!disabled && <button onClick={reset}>↺ {t('py.reset')}</button>}
        <span style={{ flex: 1 }} className="muted">
          {busy && <><Icon e="🔍" /> {t('py.checking')}</>}
        </span>
        {onCheck && !disabled && (
          <button className="primary" disabled={busy || noAttempts} onClick={check}>
            <Icon e="✅" /> {t('p.check')}
            {outcome?.attempts_left != null ? ` (${t('py.left', { n: outcome.attempts_left })})` : ''}
          </button>
        )}
      </div>
      <div className="httool-main">
        <div className="pytool-editor">
          <div ref={hosts.html} style={{ display: tab === 'html' ? 'block' : 'none' }} />
          <div ref={hosts.css} style={{ display: tab === 'css' ? 'block' : 'none' }} />
        </div>
        <iframe className="httool-frame" title={t('ht.preview')} sandbox="allow-scripts" srcDoc={shown} />
      </div>
      {tabs.includes('css') && <div className="muted xl-tip">{t('ht.tip')}</div>}

      {checks.length > 0 && (
        <div className="pytool-checks">
          <b>{t('py.tests')}</b>
          {checks.map((c, i) => {
            const r = outcome?.checks?.[i]
            return (
              <div key={i} className={`pycheck ${r ? (r.ok ? 'ok' : 'bad') : ''}`}>
                <span>{r ? (r.ok ? <Icon e="✅" /> : <Icon e="❌" />) : <Icon e="⬜" />}</span>
                <div style={{ flex: 1 }}>
                  {tx(c.name) || checkTitle(c, t)}
                  {r && !r.ok && <div className="error">{failText(r, t)}</div>}
                </div>
                <b>
                  {r ? r.points : 0}/{c.points}
                </b>
              </div>
            )
          })}
          {outcome && outcome.checks && (
            <div className="muted" style={{ marginTop: 4 }}>
              {t('py.score', { last: outcome.last_points ?? outcome.points, best: outcome.points, max: outcome.max })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

type T = (k: string, o?: Record<string, unknown>) => string

function checkTitle(c: HtPublicCheck, t: T): string {
  switch (c.type) {
    case 'element': {
      const n = c.min && c.min > 1 ? ` ×${c.min}` : ''
      return t('ht.chkElement', { sel: c.selector }) + n + (c.text ? ` «${c.text}»` : '')
    }
    case 'style':
      return t('ht.chkStyle', { sel: c.selector, prop: c.property }) + (c.value ? `: ${Array.isArray(c.value) ? c.value.join(' / ') : c.value}` : '')
    case 'code':
      return t('ht.chkCode')
    case 'valid':
      return t('ht.chkValid')
    default:
      return c.type
  }
}

function failText(r: NonNullable<HtOutcome['checks']>[number], t: T): string {
  const o = { sel: r.selector, e: r.expected, g: r.got ?? '—', list: (r.missing ?? []).join(', ') }
  if (r.expected === undefined && ['style_value', 'too_few', 'too_many'].includes(r.reason ?? '')) return t('ht.hiddenFail')
  return t(`ht.fail.${r.reason}`, { ...o, defaultValue: t('xl.fail.other') })
}
