import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { api, type ClassItem } from '../api'
import { buildKsp, kspFileName } from '../ksp/model'
import type { DocLang } from '../ksp/profile'
import { useKspProfiles } from '../ksp/useProfiles'
import type { Lesson } from '../lesson/types'
import { Icon } from '../ui/Icon'

/** «📄 КСП (Word)» button with a small dialog: profile, language, class, date. */
export function KspExportButton({ lesson, lessonId, grade }: { lesson?: Lesson | null; lessonId?: number; grade: number }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <span style={{ position: 'relative', display: 'inline-block' }}>
      <button onClick={() => setOpen(!open)} disabled={!lesson && !lessonId} title={t('k.exportHint')}>
        <Icon e="📄" /> {t('k.export')}
      </button>
      {open && <KspDialog lesson={lesson} lessonId={lessonId} grade={grade} onClose={() => setOpen(false)} />}
    </span>
  )
}

const LANGS: DocLang[] = ['kz', 'ru', 'both']

function KspDialog({ lesson, lessonId, grade, onClose }: { lesson?: Lesson | null; lessonId?: number; grade: number; onClose: () => void }) {
  const { t } = useTranslation()
  const { state, error } = useKspProfiles()
  const [profileId, setProfileId] = useState('')
  const [lang, setLang] = useState<DocLang | null>(null)
  const [classes, setClasses] = useState<ClassItem[]>([])
  const [className, setClassName] = useState('')
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    api.classes().then((cs) => {
      const mine = cs.filter((c) => c.grade === grade)
      setClasses(mine)
      if (mine.length === 1) setClassName(mine[0].name)
    }).catch(() => {})
  }, [grade])

  const profile = state?.profiles.find((p) => p.id === profileId) ?? state?.profiles[0]
  const docLang = lang ?? profile?.lang ?? 'kz'

  async function download() {
    if (!profile || !state) return
    setBusy(true)
    setMsg('')
    try {
      const L = lesson ?? ((await api.lesson(lessonId!)).data as Lesson)
      const ddmmyyyy = date ? date.split('-').reverse().join('.') : ''
      const doc = buildKsp(L, profile, docLang, {
        date: ddmmyyyy, className, schoolName: state.schoolName, teacherName: state.teacherName,
      })
      const { downloadBlob, kspBlob } = await import('../ksp/docx')
      downloadBlob(await kspBlob(doc), kspFileName(L, docLang))
      onClose()
    } catch (e) {
      console.error(e)
      setMsg(t('k.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card popover" onClick={(e) => e.stopPropagation()}>
      {error && <p className="error">{t('serverDown')}</p>}
      {state && profile && (
        <div style={{ display: 'grid', gap: 10 }}>
          <label className="field">
            <span>{t('k.profile')}</span>
            <span style={{ display: 'flex', gap: 6 }}>
              <select value={profile.id} onChange={(e) => { setProfileId(e.target.value); setLang(null) }} style={{ flex: 1 }}>
                {state.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <Link to="/teacher/ksp"><button title={t('k.profiles')}><Icon e="⚙️" /></button></Link>
            </span>
          </label>
          <div className="field">
            <span>{t('k.lang')}</span>
            <div className="seg">
              {LANGS.map((l) => (
                <button key={l} className={docLang === l ? 'on' : ''} onClick={() => setLang(l)}>{t(`k.lang_${l}`)}</button>
              ))}
            </div>
          </div>
          <label className="field">
            <span>{t('k.class')}</span>
            <input list="ksp-classes" value={className} placeholder={`${grade}`} onChange={(e) => setClassName(e.target.value)} />
            <datalist id="ksp-classes">{classes.map((c) => <option key={c.id} value={c.name} />)}</datalist>
          </label>
          <label className="field">
            <span>{t('k.date')}</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <div className="muted" style={{ fontSize: '0.82em' }}>{t('k.emptyHint')}</div>
          {msg && <p className="error" style={{ margin: 0 }}>{msg}</p>}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button onClick={onClose}>{t('k.cancel')}</button>
            <button className="primary" disabled={busy} onClick={download}><Icon e="⬇" /> {busy ? '…' : t('k.download')}</button>
          </div>
        </div>
      )}
    </div>
  )
}
