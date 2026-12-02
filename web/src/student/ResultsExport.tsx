/**
 * "Hand in the work without internet": a signed result file and/or a QR code.
 * The QR is a link to the teacher's site (/r#…): the teacher scans it with the phone camera
 * on the school Wi-Fi and the answers go straight to the server (teacher/ResultsReceive.tsx).
 */
import qrcode from 'qrcode-generator'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { qrPayload, type ResultFile } from './resultFile'
import { Icon } from '../ui/Icon'

const MAX_QR_MODULES = 117 // version 25: bigger codes are hard to read from a screen with a phone

export function ResultsExport(props: { make: () => ResultFile; fileName: string; qrBase: string; count: number }) {
  const { make, fileName, qrBase, count } = props
  const { t } = useTranslation()
  const [qr, setQr] = useState<{ svg: string; url: string } | null>(null)
  const [qrError, setQrError] = useState('')

  function save() {
    const blob = new Blob([JSON.stringify(make())], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = fileName
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  async function showQr() {
    setQrError('')
    const payload = await qrPayload(make())
    if (!payload) return setQrError(t('rx.qrUnsupported'))
    const url = `${qrBase}/r#${payload}`
    try {
      const code = qrcode(0, 'L')
      code.addData(url)
      code.make()
      if (code.getModuleCount() > MAX_QR_MODULES) return setQrError(t('rx.qrTooBig'))
      setQr({ svg: code.createSvgTag({ cellSize: 4, margin: 4, scalable: true }), url })
    } catch {
      setQrError(t('rx.qrTooBig'))
    }
  }

  return (
    <div className="card results-export">
      <h3 style={{ marginTop: 0 }}><Icon e="📤" /> {t('rx.title')}</h3>
      <p className="muted">{t('rx.hint', { n: count })}</p>
      <div className="task-foot">
        <button className="primary" disabled={!count} onClick={save}>
          <Icon e="💾" /> {t('rx.saveFile')}
        </button>
        <button disabled={!count} onClick={() => (qr ? setQr(null) : showQr())}>
          ▦ {qr ? t('rx.hideQr') : t('rx.showQr')}
        </button>
      </div>
      {qrError && <p className="warn">{qrError}</p>}
      {qr && (
        <div className="qr-box">
          <div className="qr-img" data-url={qr.url} dangerouslySetInnerHTML={{ __html: qr.svg }} />
          <p className="muted">{t('rx.qrHint')}</p>
        </div>
      )}
    </div>
  )
}
