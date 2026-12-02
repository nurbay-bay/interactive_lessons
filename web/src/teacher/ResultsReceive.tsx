/**
 * Results of students who worked without a connection:
 *  - /r#<payload>: the page a QR code opens on the teacher's phone (school Wi-Fi) — imports at once;
 *  - ResultsUpload: «accept result files» on the lesson board (files from a flash drive / messenger).
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type ImportOut } from '../api'
import { Icon } from '../ui/Icon'

function errorText(e: unknown, t: (k: string) => string): string {
  const status = (e as { status?: number }).status
  return status === 403 ? t('rx.badSignature') : status === 404 ? t('rx.noSession') : status === 422 ? t('rx.badFile') : t('serverDown')
}

function Summary({ r }: { r: ImportOut }) {
  const { t, i18n } = useTranslation()
  return (
    <div className="card ok-note">
      <b><Icon e="✅" /> {r.student}</b> · {r.class_name} · {r.topic?.[i18n.language === 'kz' ? 'kz' : 'ru']}
      <div>
        {t('rx.accepted', { n: r.accepted })}
        {r.duplicates > 0 && ` · ${t('rx.duplicates', { n: r.duplicates })}`}
        {r.skipped > 0 && ` · ${t('rx.skipped', { n: r.skipped })}`}
      </div>
      <div>
        {r.points}/{r.max} · {t('rx.mark')}: <b>{r.mark}</b>
        {r.preliminary && <>{' '}<Icon e="⏳" /></>}
      </div>
    </div>
  )
}

export function ResultsReceivePage() {
  const { t } = useTranslation()
  const [state, setState] = useState<{ ok?: ImportOut; error?: string } | null>(null)
  const done = useRef(false)
  useEffect(() => {
    const qr = window.location.hash.slice(1)
    if (done.current) return
    done.current = true
    if (!qr) return setState({ error: t('rx.badFile') })
    api.importResults({ qr }).then(
      (ok) => {
        setState({ ok })
        history.replaceState(null, '', window.location.pathname) // a reload must not look like a second scan
      },
      (e) => setState({ error: errorText(e, t) }),
    )
  }, [t])
  return (
    <div className="page">
      <h2><Icon e="📥" /> {t('rx.receiveTitle')}</h2>
      {!state && <p>…</p>}
      {state?.ok && <Summary r={state.ok} />}
      {state?.error && <p className="error">{state.error}</p>}
      <p className="muted">{t('rx.receiveHint')}</p>
    </div>
  )
}

export function ResultsUpload({ onDone }: { onDone?: () => void }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState<{ name: string; ok?: ImportOut; error?: string }[]>([])
  async function upload(files: FileList | null) {
    if (!files) return
    const out: typeof rows = []
    for (const f of Array.from(files)) {
      try {
        const file = JSON.parse(await f.text())
        out.push({ name: f.name, ok: await api.importResults({ file }) })
      } catch (e) {
        out.push({ name: f.name, error: e instanceof SyntaxError ? t('rx.badFile') : errorText(e, t) })
      }
    }
    setRows(out)
    onDone?.()
  }
  return (
    <div>
      <label className="file-btn">
        <Icon e="📥" /> {t('rx.uploadFiles')}
        <input type="file" accept=".json,application/json" multiple hidden onChange={(e) => upload(e.target.files).then(() => (e.target.value = ''))} />
      </label>
      {rows.map((r, i) =>
        r.ok ? (
          <Summary key={i} r={r.ok} />
        ) : (
          <p key={i} className="error">
            {r.name}: {r.error}
          </p>
        ),
      )}
    </div>
  )
}
