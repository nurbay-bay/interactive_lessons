/** A text the whole group writes together (M5). Yjs merges everybody's typing on the screens, the server
 * (server/app/collab.py) only relays updates and remembers them. A <textarea> stays a plain textarea:
 * typing is turned into a single edit of the shared Y.Text, other people's edits move the caret. */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as Y from 'yjs'
import { diffText, mapIndex, type DeltaOp } from './textDiff'

type Status = 'connecting' | 'online' | 'offline' | 'denied'
const SAVE_MS = 800

export function SharedText({ sid, studentId, gid, doc = 'text' }: { sid: number; studentId: number; gid: number; doc?: string }) {
  const { t } = useTranslation()
  const area = useRef<HTMLTextAreaElement>(null)
  const edit = useRef<(value: string) => void>(() => {})
  const [status, setStatus] = useState<Status>('connecting')
  const [peers, setPeers] = useState<string[]>([])

  useEffect(() => {
    const ydoc = new Y.Doc()
    const ytext = ydoc.getText('t')
    let ws: WebSocket | null = null
    let alive = true
    let tries = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    let save: ReturnType<typeof setTimeout> | undefined

    const sendText = () => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'text', text: ytext.toString() }))
    }
    const scheduleSave = () => {
      clearTimeout(save)
      save = setTimeout(sendText, SAVE_MS)
    }
    // typing → one edit of the shared text
    edit.current = (value: string) => {
      const d = diffText(ytext.toString(), value)
      if (!d) return
      ydoc.transact(() => {
        if (d.del) ytext.delete(d.pos, d.del)
        if (d.ins) ytext.insert(d.pos, d.ins)
      }, 'local')
      scheduleSave()
    }
    // other people's edits → the textarea; the caret keeps its place in the text
    ytext.observe((ev, tr) => {
      const a = area.current
      if (!a || tr.origin === 'local') return
      const delta = ev.delta as DeltaOp[]
      const [s, e] = [mapIndex(a.selectionStart, delta), mapIndex(a.selectionEnd, delta)]
      a.value = ytext.toString()
      if (document.activeElement === a) a.setSelectionRange(s, e)
      scheduleSave()
    })
    ydoc.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin !== 'remote' && ws?.readyState === WebSocket.OPEN) ws.send(u)
    })

    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      const sock = new WebSocket(`${proto}://${location.host}/api/sessions/${sid}/collab/${gid}?student_id=${studentId}&doc=${doc}`)
      ws = sock
      sock.binaryType = 'arraybuffer'
      let seed = ''
      sock.onmessage = (m) => {
        if (typeof m.data !== 'string') {
          Y.applyUpdate(ydoc, new Uint8Array(m.data as ArrayBuffer), 'remote')
          return
        }
        const msg = JSON.parse(m.data) as { type: string; seed?: string; names?: string[] }
        if (msg.type === 'hello') seed = msg.seed ?? ''
        else if (msg.type === 'peers') setPeers(msg.names ?? [])
        else if (msg.type === 'ready') {
          tries = 0
          setStatus('online')
          if (seed && ytext.length === 0) ydoc.transact(() => ytext.insert(0, seed), 'local')
          else if (ytext.length > 0) sock.send(Y.encodeStateAsUpdate(ydoc)) // what was typed while the line was down
          const a = area.current
          if (a && a.value !== ytext.toString()) a.value = ytext.toString()
        }
      }
      sock.onclose = (ev) => {
        if (!alive) return
        if (ev.code === 4403) return setStatus('denied')
        setStatus('offline')
        setPeers([])
        retry = setTimeout(connect, Math.min(1000 * 2 ** tries++, 8000))
      }
    }
    connect()
    return () => {
      alive = false
      clearTimeout(retry)
      clearTimeout(save)
      sendText() // the last words are not lost when the panel is closed
      ws?.close()
      ydoc.destroy()
      edit.current = () => {}
    }
  }, [sid, studentId, gid, doc])

  return (
    <div className="shared-text">
      <div className="shared-bar">
        <span className={`pill ${status}`}>{t(`cl.groups.doc_${status}`)}</span>
        {peers.length > 0 && (
          <span className="muted">
            {t('cl.groups.peers')}: {peers.join(', ')}
          </span>
        )}
      </div>
      <textarea
        ref={area}
        rows={8}
        disabled={status === 'denied'}
        placeholder={t('cl.groups.docPlaceholder')}
        aria-label={t('cl.groups.docTitle')}
        onInput={(e) => edit.current(e.currentTarget.value)}
      />
    </div>
  )
}
