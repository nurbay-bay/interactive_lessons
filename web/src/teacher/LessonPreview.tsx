/** «Просмотр как ученик»: a saved lesson (/teacher/lessons/:id/preview) or the one just pasted (/teacher/preview). */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { api } from '../api'
import type { Lesson } from '../lesson/types'
import { Player } from '../student/Player'
import { PREVIEW_DRAFT } from './previewDraft'

// short stable id of the lesson text, so a changed lesson does not reuse old preview answers
const hash = (s: string) => ([...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7) >>> 0).toString(36)

export function LessonPreview() {
  const { t } = useTranslation()
  const { id } = useParams()
  const [state, setState] = useState<{ data: Lesson; key: string } | null | 'missing'>(null)

  useEffect(() => {
    if (id) {
      api
        .lesson(Number(id))
        .then((l) => setState({ data: l.data as Lesson, key: `l${id}-${hash(JSON.stringify(l.data))}` }))
        .catch(() => setState('missing'))
      return
    }
    try {
      const raw = localStorage.getItem(PREVIEW_DRAFT)
      setState(raw ? { data: JSON.parse(raw) as Lesson, key: `d${hash(raw)}` } : 'missing')
    } catch {
      setState('missing')
    }
  }, [id])

  if (state === 'missing') return <div className="page error">{t('pv.missing')}</div>
  if (!state) return <div className="page">…</div>
  return <Player key={state.key} preview={state} />
}
