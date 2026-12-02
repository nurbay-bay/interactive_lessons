/** Homework helpers shared by the student's page, the student's home and the teacher's tab. */
import type { HwStatus } from '../api'
import type { Lang } from '../lesson/types'

export const STATUS_ICON: Record<HwStatus, string> = { todo: '📝', started: '✏️', sent: '📨', checked: '✅', done: '✅' }

/** Phone photos are 4–10 MB: make them ~0.5 MB (the teacher only needs to read the notebook). */
export async function shrinkImage(file: File, max = 1600): Promise<{ blob: Blob; name: string }> {
  if (!/^image\/(jpeg|png|webp|bmp)$/.test(file.type) || file.size < 1_500_000) return { blob: file, name: file.name }
  try {
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k)
    c.height = Math.round(bmp.height * k)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85))
    if (!blob || blob.size >= file.size) return { blob: file, name: file.name }
    return { blob, name: file.name.replace(/\.[^.]+$/, '') + '.jpg' }
  } catch {
    return { blob: file, name: file.name }
  }
}

/** «5 декабря» from "2026-12-05" or an ISO time. */
export function fmtDate(iso: string | null | undefined, lang: Lang) {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)
  return d.toLocaleDateString(lang === 'kz' ? 'kk-KZ' : 'ru-RU', { day: 'numeric', month: 'long' })
}
