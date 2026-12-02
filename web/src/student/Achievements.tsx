import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type Progress } from '../api'
import { Icon } from '../ui/Icon'

/** The student's own XP, level and badges. Never a rating of the class. */
export function Achievements({ studentId }: { studentId: number }) {
  const { t } = useTranslation()
  const [p, setP] = useState<Progress | null>(null)
  useEffect(() => {
    api.studentProgress(studentId).then(setP).catch(() => {})
  }, [studentId])
  if (!p) return null
  const have = new Set(p.badges.map((b) => b.code))
  return (
    <section className="card achievements" style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <b>{t('gf.level', { n: p.level })}</b>
        <span><Icon e="⭐" /> {p.xp} XP</span>
        <span className="muted">{t('gf.toNext', { n: p.to - p.xp })}</span>
      </div>
      <progress value={p.into} max={p.span} style={{ width: '100%' }} />
      <div className="badges" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        {p.catalog.map((c) => (
          <span
            key={c.code}
            className="pill"
            title={have.has(c.code) ? t(`gf.b.${c.code}.desc`) : t('gf.locked')}
            style={{ opacity: have.has(c.code) ? 1 : 0.35, fontSize: '0.95em' }}
          >
            <Icon e={t(`gf.b.${c.code}.icon`)} size="1.4em" /> {t(`gf.b.${c.code}.name`)}
          </span>
        ))}
      </div>
    </section>
  )
}
