/**
 * The lesson from a ZIP (flash drive / homework): open-lesson.bat serves the built site at
 * http://localhost and the lesson lives in /lesson-pack.json (server/app/packs.py). No server API.
 */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate } from 'react-router-dom'
import { ageMode, type StudentSession } from '../api'
import { Bilgek } from '../Bilgek'
import { deobfuscate, type KeyBox } from '../lesson/offline'
import type { L10n } from '../lesson/types'
import { Player } from './Player'
import { readStudent } from './session'
import { Icon } from '../ui/Icon'

export type LessonPack = {
  bilimall: 'pack'
  v: number
  session_id: number
  class_name: string
  grade: number
  topic: L10n
  lesson: unknown
  offline_key: KeyBox
  roster: { id: number; name: string }[]
  keys: KeyBox
  teacher_url: string
  created_at: string
}

function usePack(): { pack: LessonPack | null; error: boolean } {
  const [pack, setPack] = useState<LessonPack | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    fetch('/lesson-pack.json')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((p: LessonPack) => (p.bilimall === 'pack' ? setPack(p) : setError(true)))
      .catch(() => setError(true))
  }, [])
  return { pack, error }
}

export function PackLogin() {
  const { t, i18n } = useTranslation()
  const nav = useNavigate()
  const { pack, error } = usePack()
  useEffect(() => {
    if (pack) document.documentElement.setAttribute('data-age', ageMode(pack.grade))
  }, [pack])
  if (error) return <div className="page error">{t('pk.noPack')}</div>
  if (!pack) return <div className="page">…</div>
  const choose = (s: { id: number; name: string }) => {
    const session: StudentSession = { id: s.id, full_name: s.name, class_id: 0, class_name: pack.class_name, grade: pack.grade, xp: 0 }
    sessionStorage.setItem('student', JSON.stringify(session))
    nav('/pack/play')
  }
  return (
    <div className="page">
      <div className="card bilgek">
        <Bilgek size={pack.grade <= 6 ? 96 : 48} />
        <div>
          <h2 style={{ margin: 0 }}>{pack.topic[i18n.language === 'kz' ? 'kz' : 'ru']}</h2>
          <p style={{ margin: 0 }} className="muted">
            {pack.class_name} · <Icon e="🎒" /> {t('pk.subtitle')}
          </p>
        </div>
      </div>
      <h2>{t('chooseName')}</h2>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
        {pack.roster.map((s) => (
          <button key={s.id} onClick={() => choose(s)}>
            {s.name}
          </button>
        ))}
      </div>
    </div>
  )
}

export function PackPlay() {
  const { pack, error } = usePack()
  const { t } = useTranslation()
  const student = readStudent()
  if (!student) return <Navigate to="/pack" />
  if (error) return <div className="page error">{t('pk.noPack')}</div>
  if (!pack) return <div className="page">…</div>
  const signKey = deobfuscate<Record<string, string>>(pack.keys)[String(student.id)] ?? ''
  return <Player pack={{ sid: pack.session_id, lesson: pack.lesson, key: pack.offline_key, signKey, qrBase: pack.teacher_url }} />
}
