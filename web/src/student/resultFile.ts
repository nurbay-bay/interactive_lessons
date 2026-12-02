/** Signed result file of a student who worked without a connection, and its QR form. */
import type { QueueItem } from '../lesson/offline'
import { hmacSha256Hex } from '../lesson/sign'

export type ResultFile = { bilimall: 'results'; v: 1; data: string; sig: string }

export function makeResultFile(sid: number, student: number, items: QueueItem[], key: string, stage?: number): ResultFile {
  const data = JSON.stringify({ sid, student, at: new Date().toISOString(), stage, items })
  return { bilimall: 'results', v: 1, data, sig: hmacSha256Hex(key, data) }
}

/** base64url(deflate-raw(file)) — what the QR link carries after #. */
export async function qrPayload(f: ResultFile): Promise<string | null> {
  if (typeof CompressionStream === 'undefined') return null
  const stream = new Blob([JSON.stringify(f)]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
