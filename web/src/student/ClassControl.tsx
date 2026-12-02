/** What the teacher's control (M5) looks like on a student screen: timer and «look at the board». */
import { useTranslation } from 'react-i18next'
import { Bilgek } from '../Bilgek'
import { fmtClock, timerLeft, useServerNow, type Timer } from '../lesson/control'
import { Icon } from '../ui/Icon'

/** Ticks on its own so the whole player (with code editors) does not re-render every second. */
export function TimerText({ timer, offset }: { timer: Timer; offset: number }) {
  const now = useServerNow(offset)
  const left = timerLeft(timer, now)
  if (left === null) return null
  return <>{fmtClock(Math.ceil(left))}</>
}

export function TimerPill({ timer, offset }: { timer: Timer; offset: number }) {
  const { t } = useTranslation()
  const now = useServerNow(offset)
  const left = timerLeft(timer, now)
  if (left === null) return null
  const cls = left <= 0 ? 'over' : left <= 60 ? 'soon' : ''
  return (
    <span className={`timer-pill ${cls}`} role="timer" title={t('cl.timer')}>
      <Icon e="⏱" /> {fmtClock(Math.ceil(left))}
      {!timer?.ends_at && <>{' '}<Icon e="⏸" /></>}
    </span>
  )
}

/** Covers the screen while the teacher explains; the work underneath stays as it was. */
export function AttentionOverlay() {
  const { t } = useTranslation()
  return (
    <div className="attention" role="alertdialog" aria-label={t('cl.attention')}>
      <Bilgek size={120} />
      <h1><Icon e="👀" /> {t('cl.attention')}</h1>
      <p>{t('cl.attentionSub')}</p>
    </div>
  )
}
