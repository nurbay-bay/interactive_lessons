/** Groups and roles (M5, server/app/groups.py): the teacher's panel on the board, the projector view,
 * and the pill a student sees. Roles are the same four for everyone and shift by one on «change roles». */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../api'
import { SharedCode } from '../collab/SharedCode'
import { SharedText } from '../collab/SharedText'
import type { GroupMember, GroupsIn, GroupsView, MyGroup } from '../lesson/control'
import type { Lang } from '../lesson/types'
import { Icon } from '../ui/Icon'

const SIZES = [2, 3, 4, 5, 6]

export function GroupsPanel({ sid, groups, lang, onChange }: { sid: number; groups: GroupsView | null; lang: Lang; onChange: () => void }) {
  const { t } = useTranslation()
  const [size, setSize] = useState(3)
  const [note, setNote] = useState('')
  const send = async (body: GroupsIn) => {
    try {
      await api.groups(sid, body)
      setNote('')
    } catch (e) {
      setNote((e as { status?: number }).status === 409 ? t('cl.groups.nobody') : t('serverDown'))
    }
    onChange()
  }
  return (
    <details className="card lc-groups" open={!!groups}>
      <summary><Icon e="👥" /> {t('cl.groups.title')}</summary>
      <div className="lc-row">
        <label>
          {t('cl.groups.size')}{' '}
          <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
            {SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button onClick={() => send({ action: 'random', size })}><Icon e="🎲" /> {t('cl.groups.random')}</button>
        <button onClick={() => send({ action: 'balanced', size })} title={t('cl.groups.balancedHint')}>
          <Icon e="⚖️" /> {t('cl.groups.balanced')}
        </button>
        {groups && <button onClick={() => send({ action: 'rotate' })}><Icon e="🔄" /> {t('cl.groups.rotate')}</button>}
        {groups && <button onClick={() => send({ action: 'clear' })}>✕ {t('cl.groups.clear')}</button>}
      </div>
      {note && <p className="error">{note}</p>}
      {!groups ? (
        <p className="muted">{t('cl.groups.none')}</p>
      ) : (
        <div className="grp-grid">
          {groups.list.map((g) => (
            <div key={g.id} className="grp-card">
              <b>{t('cl.groups.group', { n: g.id })}</b>
              {g.doc && g.doc.text.trim() && (
                <details className="grp-doc">
                  <summary><Icon e="📝" /> {t('cl.groups.docLen', { n: g.doc.text.length })}</summary>
                  <pre>{g.doc.text}</pre>
                </details>
              )}
              {g.code && g.code.text.trim() && (
                <details className="grp-doc">
                  <summary><Icon e="🐍" /> {t('cl.groups.codeLen', { n: g.code.text.split('\n').length })}</summary>
                  <pre>{g.code.text}</pre>
                </details>
              )}
              {g.members.map((m) => (
                <MemberRow key={m.id} m={m} lang={lang} groups={groups} from={g.id} onMove={(to) => send({ action: 'move', student_id: m.id, to })} />
              ))}
            </div>
          ))}
          {groups.loose.length > 0 && (
            <div className="grp-card loose">
              <b>{t('cl.groups.loose')}</b>
              {groups.loose.map((m) => (
                <MemberRow key={m.id} m={{ ...m, role: null }} lang={lang} groups={groups} from={null} onMove={(to) => send({ action: 'move', student_id: m.id, to })} />
              ))}
            </div>
          )}
        </div>
      )}
    </details>
  )
}

function MemberRow({ m, lang, groups, from, onMove }: { m: GroupMember; lang: Lang; groups: GroupsView; from: number | null; onMove: (to: number | null) => void }) {
  const { t } = useTranslation()
  return (
    <div className="grp-member">
      <span>
        {m.name}
        {m.role && <span className="pill"> {m.role[lang]}</span>}
      </span>
      <select
        value=""
        aria-label={t('cl.groups.move')}
        title={t('cl.groups.move')}
        onChange={(e) => onMove(e.target.value === 'out' ? null : Number(e.target.value))}
      >
        <option value="">⇄</option>
        {groups.list.filter((g) => g.id !== from).map((g) => (
          <option key={g.id} value={g.id}>
            {t('cl.groups.group', { n: g.id })}
          </option>
        ))}
        <option value={0}>{t('cl.groups.newGroup')}</option>
        {from !== null && <option value="out">{t('cl.groups.out')}</option>}
      </select>
    </div>
  )
}

/** Projector: who sits with whom and who does what (no results, no marks). */
export function GroupsBoard({ groups, lang }: { groups: GroupsView | null; lang: Lang }) {
  const { t } = useTranslation()
  if (!groups) return <h1 className="muted"><Icon e="👥" /> {t('cl.groups.noneProj')}</h1>
  return (
    <div>
      <h1><Icon e="👥" /> {t('cl.groups.title')}</h1>
      <div className="grp-grid big">
        {groups.list.map((g) => (
          <div key={g.id} className="grp-card">
            <b>{t('cl.groups.group', { n: g.id })}</b>
            {g.members.map((m) => (
              <div key={m.id} className="grp-member">
                <span>{m.name}</span>
                {m.role && <span className="pill">{m.role[lang]}</span>}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Student: the group and the role; mates are listed under the pill. */
export function MyGroupBar({ group, lang, sid, studentId }: { group: MyGroup; lang: Lang; sid: number; studentId: number }) {
  const { t } = useTranslation()
  const [doc, setDoc] = useState<'text' | 'code' | null>(null)
  return (
    <details className="card my-group">
      <summary>
        <Icon e="👥" /> <b>{t('cl.groups.mine', { n: group.id })}</b> · {t('cl.groups.myRole')}: <b>{group.me.role ? group.me.role[lang] : t('cl.groups.noRole')}</b>
      </summary>
      <div className="grp-card">
        {group.members.map((m) => (
          <div key={m.id} className="grp-member">
            <span>{m.id === group.me.id ? <b>{m.name}</b> : m.name}</span>
            {m.role && <span className="pill">{m.role[lang]}</span>}
          </div>
        ))}
      </div>
      <div className="lc-row grp-doc-btn">
        <button className={doc === 'text' ? 'on' : ''} onClick={() => setDoc(doc === 'text' ? null : 'text')}>
          <Icon e="📝" /> {doc === 'text' ? t('cl.groups.docClose') : t('cl.groups.docOpen')}
        </button>
        <button className={doc === 'code' ? 'on' : ''} onClick={() => setDoc(doc === 'code' ? null : 'code')}>
          <Icon e="🐍" /> {doc === 'code' ? t('cl.groups.codeClose') : t('cl.groups.codeOpen')}
        </button>
      </div>
      {doc === 'text' && <SharedText key={`${group.epoch}-${group.id}`} sid={sid} studentId={studentId} gid={group.id} />}
      {doc === 'code' && <SharedCode key={`${group.epoch}-${group.id}`} sid={sid} studentId={studentId} gid={group.id} lang={lang} />}
    </details>
  )
}
