/** The line to a group's shared document (M5, server/app/collab.py): a Yjs text kept in step with the group
 * through the server's relay. Used by the shared text (SharedText.tsx) and the shared program (SharedCode.tsx).
 * The text is created inside the effect, so a React strict-mode remount never meets a destroyed document. */
import { useEffect, useState } from 'react'
import * as Y from 'yjs'

export type DocStatus = 'connecting' | 'online' | 'offline' | 'denied'
const SAVE_MS = 800

export function useGroupDoc(sid: number, studentId: number, gid: number, doc: 'text' | 'code') {
  const [ytext, setText] = useState<Y.Text | null>(null)
  const [status, setStatus] = useState<DocStatus>('connecting')
  const [peers, setPeers] = useState<string[]>([])

  useEffect(() => {
    const ydoc = new Y.Doc()
    const text = ydoc.getText('t')
    let ws: WebSocket | null = null
    let alive = true
    let tries = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    let save: ReturnType<typeof setTimeout> | undefined

    // the plain text goes to the server too (debounced): the teacher reads it, a restart does not lose it
    const sendText = () => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'text', text: text.toString() }))
    }
    text.observe(() => {
      clearTimeout(save)
      save = setTimeout(sendText, SAVE_MS)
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
          if (seed && text.length === 0) ydoc.transact(() => text.insert(0, seed), 'local')
          else if (text.length > 0) sock.send(Y.encodeStateAsUpdate(ydoc)) // what was typed while the line was down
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
    setText(text)
    return () => {
      alive = false
      clearTimeout(retry)
      clearTimeout(save)
      sendText() // the last words are not lost when the panel is closed
      ws?.close()
      ydoc.destroy()
      setText(null)
    }
  }, [sid, studentId, gid, doc])

  return { ytext, status, peers }
}
