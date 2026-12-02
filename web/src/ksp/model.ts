/** Lesson JSON + school profile → abstract КСП document (no Word specifics, easy to test).
 *  Cell/paragraph texts are Markdown; web/src/ksp/docx.ts renders them. */
import { maxPoints, scaleRanges } from '../lesson/grading'
import type { L10n, Lang, Lesson, Phase, Stage, Task } from '../lesson/types'
import { isCustom, titleOf, type DocLang, type KspProfile } from './profile'

export type KvRow = { kind: 'kv'; label: string; md: string } | { kind: 'class'; cells: string[] }
export type Block =
  | { t: 'title'; text: string }
  | { t: 'kv'; rows: KvRow[] }
  | { t: 'heading'; text: string }
  | { t: 'md'; md: string }
  | { t: 'table'; head: string[]; rows: string[][]; widths: number[]; boldLast?: boolean }
  | { t: 'pagebreak' }

/** What the teacher types in the export dialog. */
export type KspContext = {
  date?: string // dd.mm.yyyy
  className?: string // «5Б»; empty = just the grade
  present?: string
  absent?: string
  schoolName?: string // fallbacks from settings when the profile leaves them empty
  teacherName?: string
}

const W: Record<Lang, Record<string, string>> = {
  ru: {
    all: 'Все учащиеся', most: 'Большинство учащихся', some: 'Некоторые учащиеся', present: 'Количество присутствующих',
    absent: 'Количество отсутствующих', review: 'повторение', start: 'Начало урока', middle: 'Середина урока', end: 'Конец урока',
    min: 'мин', stage: 'этап', task: 'Задание', pts: 'б.', notGraded: 'не оценивается', doTask: 'Выполняет задание',
    interactive: 'Интерактив', platform: 'Интерактивный урок BilimAll', tools: 'Инструменты', support: 'Поддержка',
    star: 'Задания ★ для сильных учащихся', no: '№', lo: 'ЦО', descr: 'Дескриптор', tasks: 'Задания', points: 'Балл',
    total: 'Всего', score: 'Балл', mark: 'Оценка', scaleNote: 'оценка = балл ÷ {max} × 10, округление; при балле > 0 — не ниже 1',
    answer: 'Ответ', term: 'Термин', def: 'Определение', true: 'верно', false: 'неверно', auto: 'автопроверка на платформе',
    checks: 'проверок', reflQ: 'Вопросы', reflA: 'Заметки учителя', criterion: 'Критерий', expected: 'Ожидаемый результат', notes: 'Запись в тетрадь', keyOf: 'ключ',
    student: 'Ученик', class: 'Класс',
  },
  kz: {
    all: 'Барлық оқушылар', most: 'Оқушылардың басым бөлігі', some: 'Кейбір оқушылар', present: 'Қатысушылар саны',
    absent: 'Қатыспағандар саны', review: 'қайталау', start: 'Сабақтың басы', middle: 'Сабақтың ортасы', end: 'Сабақтың соңы',
    min: 'мин', stage: 'кезең', task: 'Тапсырма', pts: 'б.', notGraded: 'бағаланбайды', doTask: 'Тапсырманы орындайды',
    interactive: 'Интерактив', platform: 'BilimAll интерактивті сабағы', tools: 'Құралдар', support: 'Қолдау',
    star: 'Үлгерімі жоғары оқушыларға ★ тапсырмалар', no: '№', lo: 'ОМ', descr: 'Дескриптор', tasks: 'Тапсырмалар', points: 'Балл',
    total: 'Барлығы', score: 'Балл', mark: 'Баға', scaleNote: 'баға = балл ÷ {max} × 10, дөңгелектеу; балл > 0 болса — кемінде 1',
    answer: 'Жауап', term: 'Термин', def: 'Анықтама', true: 'дұрыс', false: 'бұрыс', auto: 'платформада автоматты тексеру',
    checks: 'тексеру саны', reflQ: 'Сұрақтар', reflA: 'Мұғалімнің жазбалары', criterion: 'Критерий', expected: 'Күтілетін нәтиже', notes: 'Дәптерге жазу', keyOf: 'кілт',
    student: 'Оқушы', class: 'Сынып',
  },
}

const REFLECTION: Record<Lang, string[]> = {
  ru: [
    'Были ли цели урока / цели обучения реалистичными?',
    'Все ли учащиеся достигли цели обучения? Если нет, то почему?',
    'Правильно ли проведена дифференциация на уроке?',
    'Выдержаны ли были временные этапы урока?',
    'Какие отступления были от плана урока и почему?',
  ],
  kz: [
    'Сабақ мақсаттары / оқу мақсаттары шынайы ма?',
    'Барлық оқушылар оқу мақсатына қол жеткізді ме? Егер жоқ болса, неліктен?',
    'Сабақта саралау дұрыс жүргізілді ме?',
    'Сабақ кезеңдерінің уақыты сақталды ма?',
    'Сабақ жоспарынан қандай ауытқулар болды, неліктен?',
  ],
}

/** Escape text that must not be read as Markdown (names, codes, answers). */
const esc = (s: string) => s.replace(/([\\`*_[\]#|<>])/g, '\\$1')
// questions of ★ tasks often start with «★» themselves; the task name already carries it
const oneLine = (s: string) => s.replace(/\s*\n+\s*/g, ' ').trim().replace(/^★\s*/, '')

export function buildKsp(L: Lesson, p: KspProfile, lang: DocLang, ctx: KspContext = {}): Block[] {
  if (lang === 'both') return [...buildKsp(L, p, 'ru', ctx), { t: 'pagebreak' }, ...buildKsp(L, p, 'kz', ctx)]
  const w = W[lang]
  const tx = (v?: L10n | { ru?: string; kz?: string }) => (v?.[lang] ?? '').trim()

  // tasks are numbered in the order they appear in the stages, as on the student's screen
  const taskNo = new Map<string, number>()
  for (const s of L.stages) for (const id of s.items) if (L.tasks[id] && !taskNo.has(id)) taskNo.set(id, taskNo.size + 1)
  for (const id of Object.keys(L.tasks)) if (!taskNo.has(id)) taskNo.set(id, taskNo.size + 1)
  const ordered = [...taskNo.keys()].map((id) => L.tasks[id])
  const tname = (t: Task) => `${t.level === 'star' ? '★ ' : ''}${w.task} ${taskNo.get(t.id)}`
  const descr = (id?: string) => L.descriptors.find((d) => d.id === id)

  const out: Block[] = [{ t: 'title', text: titleOf({ id: 'doc', title: p.docTitle }, lang) }]

  // ---- header table
  const rows: KvRow[] = []
  for (const s of p.header) {
    if (!s.on) continue
    const label = titleOf(s, lang)
    const kv = (md: string) => rows.push({ kind: 'kv', label, md })
    if (isCustom(s.id)) {
      kv(tx(s.text))
      continue
    }
    switch (s.id) {
      case 'school': kv(esc(p.school || ctx.schoolName || '')); break
      case 'section': kv(esc(tx(L.meta.section))); break
      case 'teacher': kv(esc(p.teacher || ctx.teacherName || '')); break
      case 'date': kv(ctx.date ?? ''); break
      case 'class':
        rows.push({
          kind: 'class',
          cells: [`${label}: ${esc(ctx.className || String(L.meta.grade))}`, `${w.present}: ${ctx.present ?? ''}`, `${w.absent}: ${ctx.absent ?? ''}`],
        })
        break
      case 'topic': kv(esc(tx(L.meta.topic))); break
      case 'objectives':
        kv([
          ...L.meta.objectives.map((o) => `${o.code} ${esc(tx(o.text))}`),
          ...L.meta.review_objectives.map((o) => `${o.code} ${esc(tx(o.text))} (${w.review})`),
        ].join('\n\n'))
        break
      case 'goals': {
        const g = L.meta.goals
        kv((['all', 'most', 'some'] as const).filter((k) => g[k]).map((k) => `**${w[k]}:** ${tx(g[k])}`).join('\n\n'))
        break
      }
      case 'criteria':
        // not every lesson file has criteria: fall back to the descriptors, which say the same thing
        kv(tx(L.meta.criteria) || L.descriptors.map((d) => `- ${esc(tx(d.text))}`).join('\n'))
        break
      case 'language_goals':
        kv(tx(L.meta.language_goals) || L.glossary.map((g) => esc(tx(g.term))).filter(Boolean).join(', '))
        break
      case 'values': kv(tx(L.meta.values)); break
      case 'cross_links': kv(tx(L.meta.cross_links)); break
      case 'prior_knowledge': kv(tx(L.meta.prior_knowledge)); break
      case 'safety': kv(tx(L.meta.safety)); break
    }
  }
  if (rows.length) out.push({ t: 'kv', rows })

  // ---- body
  let appendixNo = 0
  for (const s of p.body) {
    if (!s.on) continue
    const title = titleOf(s, lang)
    switch (s.id) {
      case 'flow':
        out.push({ t: 'heading', text: title })
        out.push(flowTable(L, p, lang, taskNo, tname))
        break
      case 'differentiation': {
        const star = (L.differentiation?.star ?? []).map((id) => L.tasks[id]).filter(Boolean)
        const md = [
          tx(L.differentiation?.support) && `**${w.support}:** ${tx(L.differentiation?.support)}`,
          star.length && `**${w.star}:**\n\n${star.map((t) => `- ${tname(t)}: ${oneLine(tx(t.question))}`).join('\n')}`,
        ].filter(Boolean).join('\n\n')
        if (md) out.push({ t: 'heading', text: title }, { t: 'md', md })
        break
      }
      case 'glossary':
        if (!L.glossary.length) break
        out.push({ t: 'heading', text: title }, {
          t: 'table',
          head: ['RU', 'KZ', 'EN', w.def],
          rows: L.glossary.map((g) => [esc(g.term.ru), esc(g.term.kz), esc(g.term.en ?? ''), tx(g.def)]),
          widths: [2, 2, 2, 6],
        })
        break
      case 'descriptors': {
        const max = maxPoints(L)
        const tasksOf = (id: string) =>
          ordered.filter((t) => t.graded && (t.descriptor === id || (t.checklist ?? t.rubric ?? []).some((c) => c.descriptor === id)))
        out.push({ t: 'heading', text: title }, {
          t: 'table',
          head: [w.no, w.lo, w.descr, w.tasks, w.points],
          rows: [
            ...L.descriptors.map((d, i) => [String(i + 1), d.objective, esc(tx(d.text)), tasksOf(d.id).map((t) => taskNo.get(t.id)).join(', '), String(d.points)]),
            ['', '', `**${w.total}**`, '', `**${max}**`],
          ],
          widths: [1, 2, 9, 2, 1.5],
        })
        break
      }
      case 'scale': {
        const max = maxPoints(L)
        if (!max) break
        const r = scaleRanges(max)
        out.push({ t: 'heading', text: `${title} (${w.scaleNote.replace('{max}', String(max))})` }, {
          t: 'table',
          head: [`${w.score} (${max})`, ...r.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`))],
          rows: [[w.mark, ...r.map(([, , m]) => String(m))]],
          widths: [3, ...r.map(() => 1)],
        })
        break
      }
      case 'key': {
        const keyRows = ordered.map((t) => keyRow(t, lang, tname, descr)).filter((x): x is string[] => !!x)
        const keyPrintables = L.printables.filter((x) => x.kind === 'key')
        if (!keyRows.length && !keyPrintables.length) break
        out.push({ t: 'heading', text: title })
        if (keyRows.length) out.push({ t: 'table', head: [w.task, w.answer], rows: keyRows, widths: [5, 9] })
        for (const k of keyPrintables) out.push({ t: 'md', md: `**${esc(tx(k.title))}**\n\n${tx(k.content)}` })
        break
      }
      case 'printables':
        for (const pr of L.printables.filter((x) => x.kind !== 'key')) {
          out.push({ t: 'pagebreak' }, { t: 'heading', text: `${title}-${++appendixNo}. ${tx(pr.title)}` }, { t: 'md', md: tx(pr.content) })
        }
        break
      case 'homework': {
        const hw = L.homework
        if (!hw) break
        out.push({ t: 'heading', text: `${title}: ${tx(hw.title)}` }, { t: 'md', md: tx(hw.text) })
        const hwTasks = hw.tasks.map((id) => L.tasks[id]).filter(Boolean)
        if (hwTasks.length) out.push({ t: 'md', md: hwTasks.map((t) => `- ${tname(t)}: ${oneLine(tx(t.question))}`).join('\n') })
        if (hw.rubric.length) {
          out.push({
            t: 'table',
            head: [w.no, w.criterion, w.points],
            rows: [
              ...hw.rubric.map((r, i) => [String(i + 1), esc(tx(r.text)), String(r.points)]),
              ['', `**${w.total}**`, `**${hw.rubric.reduce((a, r) => a + r.points, 0)}**`],
            ],
            widths: [1, 10, 1.5],
          })
        }
        break
      }
      case 'reflection':
        out.push({ t: 'heading', text: title }, {
          t: 'table',
          head: [w.reflQ, w.reflA],
          rows: REFLECTION[lang].map((q) => [q, '']),
          widths: [6, 8],
        })
        break
    }
  }
  return out
}

function flowTable(L: Lesson, p: KspProfile, lang: Lang, taskNo: Map<string, number>, tname: (t: Task) => string): Block {
  const w = W[lang]
  const tx = (v?: L10n) => (v?.[lang] ?? '').trim()
  const stageNo = (s: Stage) => L.stages.indexOf(s) + 1

  const studentsCell = (s: Stage) => {
    if (tx(s.students)) return tx(s.students)
    return s.items
      .map((id) => {
        const t = L.tasks[id]
        if (t) return `${w.doTask} ${taskNo.get(id)}: ${oneLine(tx(t.question))}`
        const it = L.interactives[id]
        return it ? `${w.interactive}: ${tx(it.title)}` : ''
      })
      .filter(Boolean)
      .join('\n\n')
  }
  const assessCell = (s: Stage) => {
    if (tx(s.assessment)) return tx(s.assessment)
    return s.items
      .map((id) => L.tasks[id])
      .filter(Boolean)
      .map((t) => {
        const d = L.descriptors.find((x) => x.id === t.descriptor)
        if (!t.graded || t.level === 'star') return `${tname(t)} — ${w.notGraded}`
        return `${tname(t)} — ${t.points} ${w.pts}${d ? ` (${esc(tx(d.text))})` : ''}`
      })
      .join('\n\n')
  }
  const resourcesCell = (s: Stage) =>
    tx(s.resources) || `${w.platform}: ${stageNo(s)}-${w.stage}${L.meta.tools.length ? `. ${w.tools}: ${L.meta.tools.join(', ')}` : ''}`
  const teacherCell = (s: Stage, withTitle: boolean) => {
    const body = tx(s.teacher) || tx(s.content)
    const notes = tx(s.notes) ? `\n\n*${w.notes}:* ${tx(s.notes).replace(/^✍️\s*/, '')}` : ''
    return `${withTitle ? `**${esc(tx(s.title))} (${s.minutes} ${w.min}).**\n\n` : ''}${body}${notes}`
  }

  let rows: string[][]
  if (p.flow === 'stage') {
    rows = L.stages.map((s) => [
      `${w[s.phase]}\n\n**${esc(tx(s.title))}**\n\n${s.minutes} ${w.min}`,
      teacherCell(s, false), studentsCell(s), assessCell(s), resourcesCell(s),
    ])
  } else {
    const phases: Phase[] = ['start', 'middle', 'end']
    rows = phases
      .map((ph) => L.stages.filter((s) => s.phase === ph))
      .filter((group) => group.length)
      .map((group) => {
        const join = (f: (s: Stage) => string) => group.map(f).filter((x) => x.trim()).join('\n\n')
        const minutes = group.reduce((a, s) => a + s.minutes, 0)
        const multi = group.length > 1
        // in a merged row, label each stage's part so the teacher sees what belongs where
        const label = (f: (s: Stage) => string) => (s: Stage) => {
          const v = f(s)
          return multi && v.trim() ? `*${esc(tx(s.title))}:* ${v}` : v
        }
        return [
          `${w[group[0].phase]}\n\n${minutes} ${w.min}`,
          join((s) => teacherCell(s, true)),
          join(label(studentsCell)),
          join(label(assessCell)),
          join(label(resourcesCell)),
        ]
      })
  }
  const head = lang === 'kz'
    ? ['Сабақтың кезеңі / уақыты', 'Педагогтің әрекеті', 'Оқушының әрекеті', 'Бағалау', 'Ресурстар']
    : ['Этап урока / время', 'Действия педагога', 'Действия ученика', 'Оценивание', 'Ресурсы']
  return { t: 'table', head, rows, widths: [1500, 5700, 3000, 3019, 2100] }
}

/** One row of the answer key, or null for tasks with nothing to key. */
function keyRow(t: Task, lang: Lang, tname: (t: Task) => string, descr: (id?: string) => { text: L10n } | undefined): string[] | null {
  const w = W[lang]
  const tx = (v?: L10n) => (v?.[lang] ?? '').trim()
  const head = `**${tname(t)}** (${t.points} ${w.pts}). ${oneLine(tx(t.question))}`
  let ans = ''
  switch (t.type) {
    case 'single':
    case 'multi':
      ans = (t.options ?? []).filter((o) => o.correct).map((o) => esc(tx(o.text))).join('; ')
      break
    case 'truefalse':
      ans = (t.statements ?? []).map((s, i) => `${i + 1} — ${s.answer ? w.true : w.false}`).join('; ')
      break
    case 'order':
      ans = (t.items ?? []).map((x) => esc(tx(x))).join(' → ')
      break
    case 'match':
      ans = (t.pairs ?? []).map((x) => `${esc(tx(x.left))} — ${esc(tx(x.right))}`).join('; ')
      break
    case 'categorize':
      ans = (t.groups ?? []).map((g) => `**${esc(tx(g.name))}:** ${g.items.map((x) => esc(tx(x))).join(', ')}`).join('\n\n')
      break
    case 'text':
      ans = (t.answers ?? []).map(esc).join(' / ')
      break
    case 'number':
      ans = `${t.answer}${t.tolerance ? ` ± ${t.tolerance}` : ''}`
      break
    case 'open':
    case 'upload':
    case 'checklist':
      ans = (t.checklist ?? t.rubric ?? [])
        .map((r) => `- ${esc(tx(r.text))} — ${r.points} ${w.pts}${tx(r.expected) ? ` (${esc(tx(r.expected))})` : ''}`)
        .join('\n')
      break
    case 'tool': {
      const n = Array.isArray(t.checks) ? t.checks.length : 0
      ans = `${w.auto}${n ? ` (${w.checks}: ${n})` : ''}`
      break
    }
    case 'external':
      ans = t.evidence ?? ''
      break
  }
  if (!ans && !t.explain) return null
  const d = descr(t.descriptor)
  const extra = [tx(t.explain), d ? `${w.descr}: ${esc(tx(d.text))}` : ''].filter(Boolean).join('\n\n')
  return [head, `${ans}${extra ? `\n\n${extra}` : ''}`]
}

/** «КСП_5кл_Тема_kz.docx» */
export function kspFileName(L: Lesson, lang: DocLang): string {
  const topic = (L.meta.topic[lang === 'both' ? 'ru' : lang] || 'урок').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_').slice(0, 60)
  return `КСП_${L.meta.grade}кл_${topic}_${lang}.docx`
}
