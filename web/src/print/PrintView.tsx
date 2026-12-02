/**
 * «Печать / PDF» of a lesson: worksheets, cut-out cards, a paper version of the tasks, notes,
 * homework slips, and the answer key for the teacher. A4 sheets on screen = what is printed;
 * the PDF is the browser's «Save as PDF». Opened for a lesson (/teacher/lessons/:id/print)
 * or for a running lesson with a class (/teacher/session/:sid/print): then copies are signed
 * with the students' names and QR codes open a lesson stage on a computer / phone (school Wi-Fi).
 */
import qrcode from 'qrcode-generator'
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import type { L10n, Lang, Lesson, Task } from '../lesson/types'
import { Markdown } from '../student/Markdown'
import { LETTERS, PARTS, answerKey, availableParts, cardItems, langsOf, paperTask, tasksInOrder, type PartId, type PrintLang } from './model'
import { Icon } from '../ui/Icon'

type Ctx = { sid: number; className: string; students: string[]; site: string }

export function PrintView() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const { id, sid } = useParams()
  const [lesson, setLesson] = useState<Lesson | null>(null)
  const [ctx, setCtx] = useState<Ctx | null>(null)
  const [error, setError] = useState('')
  const [lang, setLang] = useState<PrintLang>('ru')
  const [parts, setParts] = useState<Set<PartId>>(new Set())
  const [copies, setCopies] = useState(1)
  const [byNames, setByNames] = useState(true)
  const [qr, setQr] = useState(true)

  useEffect(() => {
    const load = async () => {
      if (sid) {
        const board = await api.board(Number(sid))
        const l = await api.lesson(board.session.lesson_id)
        const site = await api.siteUrl(window.location.origin).catch(() => ({ url: window.location.origin }))
        const students = board.students.filter((s) => !s.absent).map((s) => s.name)
        setCtx({ sid: Number(sid), className: board.session.class_name, students, site: site.url })
        setCopies(Math.max(1, students.length))
        return l.data as Lesson
      }
      return (await api.lesson(Number(id))).data as Lesson
    }
    load()
      .then((L) => {
        setLesson(L)
        setParts(new Set(availableParts(L).filter((p) => p !== 'key'))) // the key only when asked for
      })
      .catch(() => setError(t('serverDown')))
  }, [id, sid, t])

  if (error) return <div className="page error">{error}</div>
  if (!lesson) return <div className="page">…</div>
  const avail = availableParts(lesson)
  const toggle = (p: PartId) => setParts((s) => (s.has(p) ? new Set([...s].filter((x) => x !== p)) : new Set([...s, p])))
  const names = ctx && byNames ? ctx.students : null

  return (
    <div className="print-page">
      <div className="page wide no-print">
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button onClick={() => nav(-1)}>← {t('back')}</button>
          <h2 style={{ margin: 0, flex: 1 }}>
            <Icon e="🖨️" /> {t('pr.title')} · {lesson.meta.topic.ru}
            {ctx && ` · ${ctx.className}`}
          </h2>
          <button className="primary" disabled={!parts.size} onClick={() => window.print()}>
            <Icon e="🖨️" /> {t('pr.print')}
          </button>
        </div>
        <p className="muted">{t('pr.pdfHint')}</p>
        <div className="card print-controls">
          <div className="seg" role="group" aria-label={t('pr.lang')}>
            {(['ru', 'kz', 'both'] as const).map((l) => (
              <button key={l} className={lang === l ? 'on' : ''} onClick={() => setLang(l)}>
                {l === 'both' ? 'RU + KZ' : l.toUpperCase()}
              </button>
            ))}
          </div>
          {PARTS.filter((p) => avail.includes(p)).map((p) => (
            <label key={p} className="choice" title={t(`pr.hint.${p}`)}>
              <input type="checkbox" checked={parts.has(p)} onChange={() => toggle(p)} /> {t(`pr.part.${p}`)}
              <span className="muted"> — {t(`pr.hint.${p}`)}</span>
            </label>
          ))}
          {ctx && ctx.students.length > 0 && (
            <label className="choice">
              <input type="checkbox" checked={byNames} onChange={() => setByNames(!byNames)} /> {t('pr.byNames', { n: ctx.students.length, cls: ctx.className })}
            </label>
          )}
          {!names && (
            <label className="choice">
              {t('pr.copies')}{' '}
              <input type="number" min={1} max={60} value={copies} onChange={(e) => setCopies(Math.min(60, Math.max(1, Number(e.target.value) || 1)))} style={{ width: 80 }} />
            </label>
          )}
          {ctx && (
            <label className="choice">
              <input type="checkbox" checked={qr} onChange={() => setQr(!qr)} /> {t('pr.qrStages')}
            </label>
          )}
        </div>
        {!parts.size && <p className="warn">{t('pr.empty')}</p>}
      </div>
      {langsOf(lang).map((lg) => (
        <Sheets key={lg} lesson={lesson} lg={lg} parts={parts} copies={names ?? Array.from({ length: copies }, () => '')} ctx={qr ? ctx : null} className={ctx?.className} />
      ))}
    </div>
  )
}

function Sheets(props: { lesson: Lesson; lg: Lang; parts: Set<PartId>; copies: string[]; ctx: Ctx | null; className?: string }) {
  const { lesson: L, lg, parts, copies, ctx, className } = props
  const { i18n } = useTranslation()
  const t = useMemo(() => i18n.getFixedT(lg), [i18n, lg])
  const tx = (v?: L10n) => v?.[lg] ?? ''
  const tasks = useMemo(() => tasksInOrder(L), [L])
  const stageUrl = (i: number) => (ctx ? `${ctx.site}/play/${ctx.sid}?stage=${i}` : '')

  const Head = ({ title, name, student = true }: { title: ReactNode; name?: string; student?: boolean }) => (
    <div className="sheet-head">
      <div className="sheet-topic">
        {tx(L.meta.topic)} · {L.meta.grade} {t('pr.grade')}
      </div>
      <h2>{title}</h2>
      {student && (
        <div className="sheet-name">
          {t('pr.name')}: <span className="fill">{name}</span> {t('pr.class')}: <span className="fill short">{className ?? ''}</span> {t('pr.date')}:{' '}
          <span className="fill short" />
        </div>
      )}
    </div>
  )

  const out: ReactNode[] = []
  const each = (fn: (name: string, k: number) => ReactNode) => copies.forEach((n, k) => out.push(<Fragment key={`${out.length}`}>{fn(n, k)}</Fragment>))

  if (parts.has('worksheets'))
    for (const p of L.printables.filter((x) => x.kind === 'worksheet'))
      each((name) => (
        <section className="sheet">
          <Head title={tx(p.title)} name={name} />
          <Markdown text={tx(p.content)} />
        </section>
      ))

  if (parts.has('paper'))
    each((name) => (
      <section className="sheet">
        <Head title={t('pr.paperTitle')} name={name} />
        {L.stages.map((s, si) => {
          const list = tasks.filter((x) => x.stage === si)
          if (!list.length) return null
          return (
            <div key={s.id} className="paper-stage">
              <h3>
                {si + 1}. {tx(s.title)}
                {ctx && <Qr url={stageUrl(si)} caption={t('pr.qrCaption')} />}
              </h3>
              {list.map(({ task }) => (
                <PaperTaskView key={task.id} n={tasks.findIndex((x) => x.task.id === task.id) + 1} task={task} lg={lg} />
              ))}
            </div>
          )
        })}
        {tasks.some((x) => x.stage === null && L.differentiation?.star.includes(x.task.id)) && (
          <div className="paper-stage">
            <h3><Icon e="★" /> {t('pr.star')}</h3>
            {tasks
              .filter((x) => x.stage === null && L.differentiation?.star.includes(x.task.id))
              .map(({ task }) => (
                <PaperTaskView key={task.id} n={tasks.findIndex((x) => x.task.id === task.id) + 1} task={task} lg={lg} />
              ))}
          </div>
        )}
        <Criteria L={L} lg={lg} />
      </section>
    ))

  if (parts.has('notes'))
    each((name) => (
      <section className="sheet">
        <Head title={<><Icon e="✍️" /> {t('pr.notes')}</>} name={name} />
        {L.stages
          .filter((s) => s.notes)
          .map((s) => (
            <div key={s.id}>
              <h3>{tx(s.title)}</h3>
              <Markdown text={tx(s.notes)} />
            </div>
          ))}
        {L.glossary.length > 0 && (
          <table className="sheet-table">
            <tbody>
              {L.glossary.map((g, i) => (
                <tr key={i}>
                  <td>
                    <b>{tx(g.term)}</b>
                    {g.term.en ? ` (${g.term.en})` : ''}
                  </td>
                  <td>{tx(g.def)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    ))

  if (parts.has('homework') && L.homework) {
    const hw = L.homework
    // slips: several per page, cut along the dashed line
    out.push(
      <section className="sheet slips" key="hw">
        {copies.map((name, k) => (
          <div key={k} className="slip">
            <div className="sheet-topic">
              <Icon e="🏠" /> {t('pr.homework')} · {tx(L.meta.topic)}
              {name && ` · ${name}`}
            </div>
            <h3>{tx(hw.title)}</h3>
            <Markdown text={tx(hw.text)} />
            {hw.rubric.length > 0 && (
              <ul>
                {hw.rubric.map((r, i) => (
                  <li key={i}>
                    {tx(r.text)} — {r.points} {t('p.pts')}
                  </li>
                ))}
              </ul>
            )}
            {ctx && <Qr url={stageUrl(L.stages.length - 1)} caption={t('pr.qrCaption')} />}
          </div>
        ))}
      </section>,
    )
  }

  if (parts.has('cards'))
    for (const p of L.printables.filter((x) => x.kind === 'cards'))
      out.push(
        <section className="sheet" key={`cards-${p.id}`}>
          <div className="sheet-topic">
            <Icon e="✂️" /> {tx(p.title)} — {t('pr.cutHint')}
          </div>
          <div className="cards">
            {cardItems(tx(p.content)).map((c, i) => (
              <div key={i} className="cut-card">
                {c}
              </div>
            ))}
          </div>
        </section>,
      )

  if (parts.has('key'))
    out.push(
      <section className="sheet" key="key">
        <Head title={<><Icon e="🔑" /> {t('pr.keyTitle')}</>} student={false} />
        {tasks.length > 0 && (
          <table className="sheet-table">
            <thead>
              <tr>
                <th>№</th>
                <th>{t('pr.task')}</th>
                <th>{t('pr.answer')}</th>
                <th>{t('p.pts')}</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map(({ task }, i) => (
                <tr key={task.id}>
                  <td>{i + 1}</td>
                  <td>
                    <Markdown inline text={tx(task.question).split('\n')[0]} />
                  </td>
                  <td>{answerKey(task, tx, { true: t('p.true'), false: t('p.false') }) || '—'}</td>
                  <td>{task.graded ? task.points : t('p.practice')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {L.printables
          .filter((x) => x.kind === 'key')
          .map((p) => (
            <div key={p.id}>
              <h3>{tx(p.title)}</h3>
              <Markdown text={tx(p.content)} />
            </div>
          ))}
      </section>,
    )

  return <div lang={lg === 'kz' ? 'kk' : 'ru'}>{out}</div>
}

function PaperTaskView({ n, task, lg }: { n: number; task: Task; lg: Lang }) {
  const { i18n } = useTranslation()
  const t = i18n.getFixedT(lg)
  const tx = (v?: L10n) => v?.[lg] ?? ''
  const p = paperTask(task)
  return (
    <div className="paper-task">
      <div className="paper-q">
        <b>{n}.</b> <Markdown inline text={tx(task.question)} />{' '}
        <span className="paper-pts">({task.graded ? `${task.points} ${t('p.pts')}` : t('p.practice')})</span>
      </div>
      {p.kind === 'choice' && (
        <>
          <div className="paper-hint">{p.multi ? t('pr.chooseMany') : t('pr.chooseOne')}</div>
          {p.options.map((o, i) => (
            <div key={i} className="paper-opt">
              <Icon e="☐" /> {LETTERS[i]}) <Markdown inline text={tx(o)} />
            </div>
          ))}
        </>
      )}
      {p.kind === 'truefalse' &&
        p.statements.map((s, i) => (
          <div key={i} className="paper-opt">
            {i + 1}. <Markdown inline text={tx(s)} />{' '}
            <span className="nowrap">
              — <Icon e="☐" /> {t('p.true')} <Icon e="☐" /> {t('p.false')}
            </span>
          </div>
        ))}
      {p.kind === 'order' && (
        <>
          <div className="paper-hint">{t('pr.orderHint')}</div>
          {p.items.map((it, i) => (
            <div key={i} className="paper-opt">
              {i + 1}. {tx(it)}
            </div>
          ))}
          <div className="paper-opt">
            {t('pr.answer')}: <span className="fill" />
          </div>
        </>
      )}
      {p.kind === 'match' && (
        <>
          <div className="paper-hint">{t('pr.matchHint')}</div>
          <table className="sheet-table match">
            <tbody>
              {p.left.map((l, i) => (
                <tr key={i}>
                  <td>
                    {i + 1}. {tx(l)}
                  </td>
                  <td className="blank-cell">→ ____</td>
                  <td>{p.right[i] && `${LETTERS[i]}) ${tx(p.right[i])}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {p.kind === 'categorize' && (
        <>
          <div className="paper-hint">{t('pr.categorizeHint')}</div>
          <div className="paper-opt">{p.items.map((it, i) => `${i + 1}. ${tx(it)}`).join('   ')}</div>
          <table className="sheet-table">
            <tbody>
              {p.groups.map((g, i) => (
                <tr key={i}>
                  <td style={{ width: '35%' }}>{tx(g)}</td>
                  <td className="blank-cell" />
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {p.kind === 'blank' && (
        <div className="paper-opt">
          {t('pr.answer')}: <span className="fill" />
        </div>
      )}
      {p.kind === 'lines' && <Lines n={p.n} />}
      {p.kind === 'fields' &&
        p.fields.map((f, i) => (
          <div key={i}>
            <div className="paper-hint">{tx(f)}</div>
            <Lines n={2} />
          </div>
        ))}
      {p.kind === 'computer' && <div className="paper-hint"><Icon e="💻" /> {t('pr.computer')}</div>}
    </div>
  )
}

const Lines = ({ n }: { n: number }) => (
  <div className="lines">
    {Array.from({ length: n }, (_, i) => (
      <div key={i} />
    ))}
  </div>
)

function Criteria({ L, lg }: { L: Lesson; lg: Lang }) {
  const { i18n } = useTranslation()
  const t = i18n.getFixedT(lg)
  if (!L.descriptors.length) return null
  return (
    <table className="sheet-table criteria">
      <thead>
        <tr>
          <th>{t('pr.criteria')}</th>
          <th>{t('p.pts')}</th>
          <th>✓</th>
        </tr>
      </thead>
      <tbody>
        {L.descriptors.map((d) => (
          <tr key={d.id}>
            <td>{d.text[lg]}</td>
            <td>{d.points}</td>
            <td className="blank-cell" />
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Qr({ url, caption }: { url: string; caption: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(url)
    q.make()
    return q.createSvgTag({ cellSize: 2, margin: 0, scalable: true })
  }, [url])
  return (
    <span className="stage-qr" data-url={url} title={url}>
      <span className="stage-qr-img" dangerouslySetInnerHTML={{ __html: svg }} />
      <span className="stage-qr-cap">{caption}</span>
    </span>
  )
}
