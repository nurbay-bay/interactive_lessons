import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { buildKsp, kspFileName } from '../ksp/model'
import { DEFAULT_TITLES, defaultProfile, isCustom, newId, type DocLang, type KspProfile, type Section } from '../ksp/profile'
import { useKspProfiles } from '../ksp/useProfiles'
import { convertLesson } from '../lesson/convert'
import exampleLesson from '../../../docs/examples/5-q1-history-of-computing.lesson.md?raw'
import { Icon } from '../ui/Icon'

/** Settings → КСП profiles: per school, which parts of the plan go to Word, their order and names. */
export function KspProfiles() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const { state, setState, error } = useKspProfiles()
  const [cur, setCur] = useState('')
  const [dirty, setDirty] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    document.documentElement.setAttribute('data-age', 'senior')
  }, [])
  if (error) return <div className="page"><p className="error">{t('serverDown')}</p></div>
  if (!state) return <div className="page">…</div>

  const profiles = state.profiles
  const p = profiles.find((x) => x.id === cur) ?? profiles[0]
  const update = (next: KspProfile) => {
    setState({ ...state, profiles: profiles.map((x) => (x.id === next.id ? next : x)) })
    setDirty(true)
    setMsg('')
  }
  const setProfiles = (list: KspProfile[], select?: string) => {
    setState({ ...state, profiles: list })
    if (select) setCur(select)
    setDirty(true)
  }

  async function save() {
    try {
      await api.saveKspProfiles(profiles)
      setDirty(false)
      setMsg(t('k.saved'))
    } catch {
      setMsg(t('serverDown'))
    }
  }

  async function tryOnExample() {
    const L = convertLesson(exampleLesson.replace(/\r\n/g, '\n')).lesson
    if (!L || !state) return
    const doc = buildKsp(L, p, p.lang, { schoolName: state.schoolName, teacherName: state.teacherName })
    const { downloadBlob, kspBlob } = await import('../ksp/docx')
    downloadBlob(await kspBlob(doc), `${p.name}_${kspFileName(L, p.lang)}`)
  }

  return (
    <div className="page wide">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <button onClick={() => nav('/teacher')}>← {t('back')}</button>
        <h2 style={{ margin: 0, flex: 1 }}>{t('k.profiles')}</h2>
        <button onClick={tryOnExample} title={t('k.tryHint')}><Icon e="📄" /> {t('k.try')}</button>
        <button className="primary" disabled={!dirty} onClick={save}><Icon e="💾" /> {t('t.save')}</button>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>{t('k.profilesHint')}</p>
      {msg && <p className={msg === t('k.saved') ? 'ok-msg' : 'error'}>{msg}</p>}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        {profiles.map((x) => (
          <button key={x.id} className={x.id === p.id ? 'primary' : ''} onClick={() => setCur(x.id)}>{x.name || '—'}</button>
        ))}
        <button onClick={() => { const n = defaultProfile(newId('p'), t('k.newName')); setProfiles([...profiles, n], n.id) }}><Icon e="➕" /> {t('k.new')}</button>
        <button onClick={() => { const c = { ...structuredClone(p), id: newId('p'), name: `${p.name} (2)` }; setProfiles([...profiles, c], c.id) }}>⧉ {t('k.copy')}</button>
        {profiles.length > 1 && (
          <button onClick={() => { if (confirm(t('k.confirmDelete', { name: p.name }))) setProfiles(profiles.filter((x) => x.id !== p.id), profiles.find((x) => x.id !== p.id)!.id) }}>
            <Icon e="🗑" /> {t('k.delete')}
          </button>
        )}
      </div>

      <div className="card" style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginBottom: 12 }}>
        <label className="field"><span>{t('k.name')}</span>
          <input value={p.name} onChange={(e) => update({ ...p, name: e.target.value })} /></label>
        <label className="field"><span>{t('k.school')}</span>
          <input value={p.school} placeholder={state.schoolName} onChange={(e) => update({ ...p, school: e.target.value })} /></label>
        <label className="field"><span>{t('k.teacher')}</span>
          <input value={p.teacher} placeholder={state.teacherName} onChange={(e) => update({ ...p, teacher: e.target.value })} /></label>
        <div className="field"><span>{t('k.lang')}</span>
          <div className="seg">
            {(['kz', 'ru', 'both'] as DocLang[]).map((l) => (
              <button key={l} className={p.lang === l ? 'on' : ''} onClick={() => update({ ...p, lang: l })}>{t(`k.lang_${l}`)}</button>
            ))}
          </div>
        </div>
        <div className="field"><span>{t('k.flow')}</span>
          <div className="seg">
            {(['phase', 'stage'] as const).map((f) => (
              <button key={f} className={p.flow === f ? 'on' : ''} onClick={() => update({ ...p, flow: f })}>{t(`k.flow_${f}`)}</button>
            ))}
          </div>
        </div>
        <div className="field" style={{ gridColumn: '1 / -1' }}><span>{t('k.docTitle')}</span>
          <TitleInputs id="doc" title={p.docTitle} onChange={(docTitle) => update({ ...p, docTitle })} />
        </div>
      </div>

      <div className="split" style={{ alignItems: 'start' }}>
        <SectionList
          title={t('k.header')}
          list={p.header}
          onChange={(header) => update({ ...p, header })}
          onAdd={() => update({ ...p, header: [...p.header, { id: newId('custom_'), on: true, title: { ru: '', kz: '' }, text: { ru: '', kz: '' } }] })}
        />
        <SectionList title={t('k.body')} list={p.body} onChange={(body) => update({ ...p, body })} />
      </div>
    </div>
  )
}

function SectionList({ title, list, onChange, onAdd }: { title: string; list: Section[]; onChange: (l: Section[]) => void; onAdd?: () => void }) {
  const { t } = useTranslation()
  const set = (i: number, s: Section) => onChange(list.map((x, k) => (k === i ? s : x)))
  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= list.length) return
    const next = [...list]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  return (
    <div className="card" style={{ display: 'grid', gap: 6 }}>
      <b>{title}</b>
      {list.map((s, i) => (
        <div key={s.id} className={`ksp-sec ${s.on ? '' : 'off'}`}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={s.on} onChange={(e) => set(i, { ...s, on: e.target.checked })} />
            <span style={{ flex: 1, fontWeight: 600 }}>
              {isCustom(s.id) ? <><Icon e="✏️" /> {t('k.custom')}</> : (DEFAULT_TITLES as Record<string, { ru: string }>)[s.id]?.ru}
            </span>
            <button className="mini" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
            <button className="mini" onClick={() => move(i, 1)} disabled={i === list.length - 1}>↓</button>
            {isCustom(s.id) && <button className="mini" onClick={() => onChange(list.filter((_, k) => k !== i))}>✕</button>}
          </div>
          {s.on && (
            <>
              <TitleInputs id={s.id} title={s.title} onChange={(title) => set(i, { ...s, title })} />
              {isCustom(s.id) && (
                <div className="ksp-titles">
                  {(['ru', 'kz'] as const).map((l) => (
                    <input key={l} placeholder={`${t('k.rowText')} ${l.toUpperCase()}`} value={s.text?.[l] ?? ''}
                      onChange={(e) => set(i, { ...s, text: { ...s.text, [l]: e.target.value } })} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      ))}
      {onAdd && <button onClick={onAdd}><Icon e="➕" /> {t('k.addRow')}</button>}
    </div>
  )
}

/** Two inputs RU/KZ for a section name; placeholder shows the default name. */
function TitleInputs({ id, title, onChange }: { id: string; title?: { ru?: string; kz?: string }; onChange: (t: { ru?: string; kz?: string }) => void }) {
  const def = (DEFAULT_TITLES as Record<string, { ru: string; kz: string }>)[id]
  return (
    <div className="ksp-titles">
      {(['ru', 'kz'] as const).map((l) => (
        <input key={l} value={title?.[l] ?? ''} placeholder={`${l.toUpperCase()}: ${def?.[l] ?? ''}`}
          onChange={(e) => onChange({ ...title, [l]: e.target.value })} />
      ))}
    </div>
  )
}
