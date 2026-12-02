/** A text the whole group writes together (M5). Yjs merges everybody's typing on the screens, the server
 * (server/app/collab.py) only relays updates and remembers them. A <textarea> stays a plain textarea:
 * typing is turned into a single edit of the shared Y.Text, other people's edits move the caret. */
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { diffText, mapIndex, type DeltaOp } from './textDiff'
import { useGroupDoc } from './useGroupDoc'

export function GroupDocBar({ status, peers }: { status: string; peers: string[] }) {
  const { t } = useTranslation()
  return (
    <div className="shared-bar">
      <span className={`pill ${status}`}>{t(`cl.groups.doc_${status}`)}</span>
      {peers.length > 0 && (
        <span className="muted">
          {t('cl.groups.peers')}: {peers.join(', ')}
        </span>
      )}
    </div>
  )
}

export function SharedText({ sid, studentId, gid }: { sid: number; studentId: number; gid: number }) {
  const { t } = useTranslation()
  const area = useRef<HTMLTextAreaElement>(null)
  const { ytext, status, peers } = useGroupDoc(sid, studentId, gid, 'text')

  // other people's edits → the textarea; the caret keeps its place in the text
  useEffect(() => {
    if (!ytext) return
    const show = () => {
      if (area.current && area.current.value !== ytext.toString()) area.current.value = ytext.toString()
    }
    show()
    const on = (ev: { delta: unknown }, tr: { origin: unknown }) => {
      const a = area.current
      if (!a || tr.origin === 'local') return
      const delta = ev.delta as DeltaOp[]
      const [s, e] = [mapIndex(a.selectionStart, delta), mapIndex(a.selectionEnd, delta)]
      a.value = ytext.toString()
      if (document.activeElement === a) a.setSelectionRange(s, e)
    }
    ytext.observe(on)
    return () => ytext.unobserve(on)
  }, [ytext])

  // typing → one edit of the shared text
  const edit = (value: string) => {
    if (!ytext) return
    const d = diffText(ytext.toString(), value)
    if (!d) return
    ytext.doc?.transact(() => {
      if (d.del) ytext.delete(d.pos, d.del)
      if (d.ins) ytext.insert(d.pos, d.ins)
    }, 'local')
  }

  return (
    <div className="shared-text">
      <GroupDocBar status={status} peers={peers} />
      <textarea
        ref={area}
        rows={8}
        disabled={status === 'denied'}
        placeholder={t('cl.groups.docPlaceholder')}
        aria-label={t('cl.groups.docTitle')}
        onInput={(e) => edit(e.currentTarget.value)}
      />
    </div>
  )
}
