export type ClassItem = { id: number; name: string; grade: number }
export type ReportMark = { sid: number; mark: number | string | null; absent: boolean; manual: boolean; preliminary: boolean }
export type ReportObjective = { points: number; max: number; pct: number | null; level: 'high' | 'mid' | 'low' | null }
export type ReportStudent = {
  id: number; name: string; marks: ReportMark[]; absent: number; avg: number | null; forecast: number | null; preliminary: boolean
  objectives: Record<string, ReportObjective>
  hw: { given: number; done: number; late: number; avg: number | null; items: { sid: number; status: string; mark: number | null; late: boolean }[] }
}
export type ReportLesson = { sid: number; date: string; topic?: { ru: string; kz: string }; number?: number; closed: boolean; objectives: string[] }
export type QuarterReport = {
  class: { id: number; name: string }; quarter: number | null; lessons: ReportLesson[]; objectives: string[]
  weak: Record<string, string[]>; class_avg: number | null; students: ReportStudent[]
}
export type StudentReport = { class: { id: number; name: string }; quarter: number | null; lessons: ReportLesson[]; student: ReportStudent }
export type Progress = {
  xp: number; level: number; from: number; to: number; into: number; span: number; helps: number
  badges: { code: string; kind: string; at: string }[]; catalog: { code: string; kind: string }[]
}
export type MobileData = {
  session: { id: number; class_name: string; topic?: T2; closed: boolean }
  stages: { id: string; title: T2; offline: boolean; tasks: string[] }[]
  tasks: Record<string, { id: string; question?: T2; points: number; items: { text: T2; points: number }[] }>
  students: { id: number; name: string; absent: boolean; ticks: Record<string, boolean[]> }[]
}
export type StudentItem = { id: number; full_name: string; has_pin: boolean }
export type StudentSession = { id: number; full_name: string; class_id: number; class_name: string; grade: number; xp: number }

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!res.ok) throw Object.assign(new Error(res.statusText), { status: res.status })
  return res.json()
}

export type LessonListItem = {
  id: number
  title: string
  grade: number
  quarter: number
  number: number
  topic: { ru: string; kz: string }
  created_at: string
  quarter_plan_id: number | null
  plan_row: number | null
}
export type LessonFull = LessonListItem & { source_md: string; data: unknown }

export type SessionItem = {
  id: number
  lesson_id: number
  class_id: number
  class_name: string
  topic: { ru: string; kz: string }
  started_at: string
  closed: boolean
}
export type AttemptOut = {
  answer: unknown
  points: number
  max: number
  status: 'auto' | 'pending' | 'teacher' | 'interactive'
  tries: number
  explain?: { ru: string; kz: string } | null
  correct?: unknown
  ticks?: boolean[] | null
  // tool tasks (Python)
  checks?: { ok: boolean; points: number; max: number; reason?: string; expected?: string; got?: unknown }[] | null
  last_points?: number | null
  attempts_left?: number | null
  /** checked on the student's computer while the server was unreachable; not yet confirmed */
  offline?: boolean
}
export type PlayData = {
  session_id: number
  closed: boolean
  lesson: unknown
  attempts: Record<string, AttemptOut>
  offline_key?: import('./lesson/offline').KeyBox
  sign_key?: string
  /** «Догони урок»: the student missed the lesson and does it alone after it was closed */
  catchup?: boolean
  homework?: { given: boolean; due: string | null }
}
export type ImportOut = {
  session_id: number
  student: string
  class_name: string
  topic: { ru: string; kz: string }
  accepted: number
  duplicates: number
  skipped: number
  points: number
  max: number
  mark: number
  preliminary: boolean
}
export type SyncOut = { results: { task_id: string; ok: boolean; error?: string }[]; attempts: Record<string, AttemptOut>; closed: boolean }
export type ResultOut = {
  points: number
  max: number
  mark: number
  preliminary: boolean
  pending_tasks: string[]
  star_points: number
  descriptors: {
    id: string
    objective: string
    text: { ru: string; kz: string }
    points: number
    max: number
    level: 'high' | 'mid' | 'low'
    recommendation: { ru: string; kz: string } | null
  }[]
}

type T2 = { ru: string; kz: string }
export type BoardTask = {
  id: string
  type: string
  level: string
  graded: boolean
  points: number
  question: T2
  manual: boolean
  items: { text: T2; points: number; expected?: T2; descriptor?: string }[]
  fields: T2[]
}
export type BoardStudent = {
  id: number
  name: string
  absent: boolean
  joined: boolean
  online: boolean
  stage: number | null
  attempts: Record<string, { points: number; max: number; status: string; answer: unknown; ticks?: boolean[] | null; offline?: boolean }>
  result: { points: number; max: number; mark: number; preliminary: boolean; descriptors: Record<string, number>; levels: Record<string, string> }
  journal: number | 'н'
  manual: boolean
  reflection: { light?: string; text?: string } | null
  /** absent, then did the lesson alone after it was closed */
  catchup: { points: number; max: number; mark: number; preliminary: boolean } | null
}
export type Board = {
  session: { id: number; lesson_id: number; class_name: string; closed: boolean; pin: string; started_at: string; topic: T2 }
  stages: { id: string; title: T2; minutes: number; teacher?: T2 | null; offline: boolean; health: { id: string; title: T2; template: string }[]; games: { id: string; title: T2; template: string }[] }[]
  control: import('./lesson/control').Control
  groups: import('./lesson/control').GroupsView | null
  tasks: BoardTask[]
  descriptors: { id: string; text: T2; points: number; objective: string }[]
  students: BoardStudent[]
  not_joined: number[]
  homework: { exists: boolean; given?: string; due?: string | null }
}

// --- homework (server/app/homework.py) ---
export type HwStatus = 'todo' | 'started' | 'sent' | 'checked' | 'done'
export type HwFile = { id: string; name: string; type: string; size: number; url: string }
export type HwWork = {
  files: HwFile[]
  note: string
  submitted_at: string | null
  checked: boolean
  ticks: boolean[]
  comment: string
  checked_at: string | null
}
export type HwSummary = {
  status: HwStatus
  auto_points: number
  auto_max: number
  rubric_points: number
  rubric_max: number
  points: number
  max: number
  mark: number | null
  manual_mark: boolean
  late: boolean
}
export type StudentHw = HwSummary & { session_id: number; topic: T2; given: boolean; due: string | null; work: HwWork }
export type TodoOut = {
  homework: (HwSummary & { sid: number; topic: T2; title: T2; due: string | null; given: string })[]
  catchup: { sid: number; topic: T2; date: string; done: number; total: number; mark: number | null }[]
}
export type HwBoard = {
  session: { id: number; class_name: string; topic: T2; pin: string; given?: string; due?: string | null }
  homework: { title: T2; text: T2; upload: boolean; rubric: { text: T2; points: number }[]; journal: boolean; tasks: { id: string; points: number; question: T2 }[] }
  students: (HwSummary & { id: number; name: string; absent: boolean; tasks: Record<string, { points: number; max: number; status: string }>; work: HwWork })[]
}
export type Report = {
  session: { class_name: string; topic: T2; date: string }
  present: number
  absent: number
  avg_mark: number | null
  descriptors: { id: string; text: T2; objective: string; max: number; avg: number; high: number; mid: number; low: number; low_students: string[] }[]
  hardest_tasks: { id: string; question: T2; done: number; avg_pct: number }[]
  need_help: { name: string; low: string[] }[]
  reflection: { lights: Record<string, number>; phrases: { name: string; text: string }[] }
  journal: { name: string; mark: number | 'н'; points: number; max: number; preliminary: boolean; manual: boolean }[]
}

export type ProjectorData = {
  session: { id: number; class_name: string; topic: T2; started_at: string; duration: number }
  lesson: unknown
}
export type ProjectorLive = {
  control: import('./lesson/control').Control
  groups: import('./lesson/control').GroupsView | null
  total: number
  present: number
  joined: number
  online: number
  not_joined: string[]
  on_stage: number[]
  tasks: Record<string, { done: number; avg_pct: number | null }>
  lights: Record<string, number>
  /** what students did in each interactive, without names */
  interactives: Record<string, unknown[]>
  game: GameStats | null
}
export type ControlIn = {
  mode?: 'self' | 'teacher_led'
  stage?: number
  move?: number
  locked?: boolean
  show?: 'stage' | 'live' | 'glossary' | 'groups'
  timer?: 'start' | 'pause' | 'resume' | 'stop' | 'add'
  seconds?: number
  pick?: boolean
  run?: string
  game?: string
  game_step?: 'reveal' | 'next' | 'end'
  q?: number
  leaderboard?: boolean
}
export type GameStats = {
  answered: number
  players: number
  solution?: import('./lesson/control').GameReveal
  right?: number
  dist?: number[]
  per_question?: (number | null)[]
  avg_score?: number
  top?: { name: string; score: number }[]
}
export type GameCheck = import('./lesson/control').GameReveal & { frac: number; ok: boolean; pts: number }

export type CourseGrade = { grade: number; quarters: Record<string, number>; deviations: number; decisions_open: number }
export type Deviation = {
  id: string
  grade: number
  quarter: number | null
  n: number | null
  field: string
  original: unknown
  corrected: unknown
  reason: string
  kind: 'fix' | 'decision' | 'note'
  accepted: boolean
  reviewed?: boolean
  revertible: boolean
  alt?: { code: string }[]
}
export type GradeMap = {
  grade: number
  year: string
  data: { grade: number; quarters: Record<string, import('./lesson/plan').KtpLesson[]> }
  deviations: Deviation[]
}
export type PlanRow = { id: number; quarter: number; variant: 'normal' | 'light'; approved: boolean; source_md: string; data: import('./lesson/plan').QuarterPlan }

export type KspProfilesOut = { profiles: import('./ksp/profile').KspProfile[]; school_name: string; teacher_name: string }

export const api = {
  kspProfiles: () => req<KspProfilesOut>('/api/ksp/profiles'),
  saveKspProfiles: (profiles: import('./ksp/profile').KspProfile[]) =>
    req<{ ok: boolean }>('/api/ksp/profiles', { method: 'PUT', body: JSON.stringify({ profiles }) }),
  course: () => req<CourseGrade[]>('/api/course'),
  courseImportLocal: () => req<{ grades: unknown[] }>('/api/course/import-local', { method: 'POST' }),
  courseImport: async (ru: File, kz: File) => {
    const fd = new FormData()
    fd.append('ru', ru)
    fd.append('kz', kz)
    const res = await fetch('/api/course/import', { method: 'POST', body: fd })
    if (!res.ok) throw Object.assign(new Error(await res.text()), { status: res.status })
    return res.json()
  },
  gradeMap: (grade: number) => req<GradeMap>(`/api/course/${grade}`),
  decide: (grade: number, devId: string, accepted: boolean) =>
    req(`/api/course/${grade}/deviations/${devId}`, { method: 'POST', body: JSON.stringify({ accepted }) }),
  plans: (grade: number) => req<PlanRow[]>(`/api/course/${grade}/plans`),
  savePlan: (grade: number, quarter: number, variant: string, source_md: string, data: unknown) =>
    req<PlanRow>(`/api/course/${grade}/plans`, { method: 'POST', body: JSON.stringify({ quarter, variant, source_md, data }) }),
  approvePlan: (id: number) => req(`/api/course/plans/${id}/approve`, { method: 'POST' }),
  deletePlan: (id: number) => req(`/api/course/plans/${id}`, { method: 'DELETE' }),
  board: (sid: number) => req<Board>(`/api/sessions/${sid}/board`),
  // M5 teacher-led lesson (server/app/classroom.py)
  live: (sid: number, student_id?: number) =>
    req<import('./lesson/control').Control>(`/api/sessions/${sid}/live${student_id ? `?student_id=${student_id}` : ''}`),
  /** a game answer: live (with the class) → {accepted, score, words_ok?}; solo → the result at once */
  game: (sid: number, student_id: number, item_id: string, q: number, answer: unknown, solo = false) =>
    req<GameCheck & { accepted?: boolean; score?: number; solo_best?: number }>(`/api/sessions/${sid}/game`, {
      method: 'POST',
      body: JSON.stringify({ student_id, item_id, q, answer, solo }),
    }),
  previewGame: (data: unknown, item_id: string, q: number, answer: unknown) =>
    req<GameCheck>('/api/preview/game', { method: 'POST', body: JSON.stringify({ data, item_id, q, answer }) }),
  control: (sid: number, body: ControlIn) =>
    req<import('./lesson/control').Control>(`/api/sessions/${sid}/control`, { method: 'POST', body: JSON.stringify(body) }),
  groups: (sid: number, body: import('./lesson/control').GroupsIn) =>
    req<import('./lesson/control').GroupsView | null>(`/api/sessions/${sid}/groups`, { method: 'POST', body: JSON.stringify(body) }),
  projector: (sid: number) => req<ProjectorData>(`/api/sessions/${sid}/projector`),
  projectorLive: (sid: number) => req<ProjectorLive>(`/api/sessions/${sid}/projector/live`),
  report: (sid: number) => req<Report>(`/api/sessions/${sid}/report`),
  setAbsent: (sid: number, student_ids: number[], absent: boolean) =>
    req(`/api/sessions/${sid}/absent`, { method: 'POST', body: JSON.stringify({ student_ids, absent }) }),
  review: (sid: number, student_id: number, task_id: string, ticks: boolean[], pin: string) =>
    req<{ points: number; max: number }>(`/api/sessions/${sid}/review`, {
      method: 'POST',
      body: JSON.stringify({ student_id, task_id, ticks, pin }),
    }),
  mobile: (sid: number, pin: string) => req<MobileData>(`/api/sessions/${sid}/mobile?pin=${encodeURIComponent(pin)}`),
  setMark: (sid: number, student_id: number, mark: number | null) =>
    req(`/api/sessions/${sid}/mark`, { method: 'POST', body: JSON.stringify({ student_id, mark }) }),
  progress: (sid: number, student_id: number, stage: number) =>
    req(`/api/sessions/${sid}/progress`, { method: 'POST', body: JSON.stringify({ student_id, stage }) }),
  startSession: (lesson_id: number, class_id: number) =>
    req<SessionItem>('/api/sessions', { method: 'POST', body: JSON.stringify({ lesson_id, class_id }) }),
  sessions: (class_id?: number) => req<SessionItem[]>(`/api/sessions${class_id ? `?class_id=${class_id}` : ''}`),
  closeSession: (sid: number) => req<{ ok: boolean }>(`/api/sessions/${sid}/close`, { method: 'POST' }),
  play: (sid: number, student_id: number) => req<PlayData>(`/api/sessions/${sid}/play?student_id=${student_id}`),
  answer: (sid: number, student_id: number, task_id: string, answer: unknown) =>
    req<AttemptOut>(`/api/sessions/${sid}/answer`, { method: 'POST', body: JSON.stringify({ student_id, task_id, answer }) }),
  interactive: (sid: number, student_id: number, item_id: string, value: unknown) =>
    req<{ ok: boolean }>(`/api/sessions/${sid}/interactive`, { method: 'POST', body: JSON.stringify({ student_id, item_id, value }) }),
  sync: (sid: number, student_id: number, items: import('./lesson/offline').QueueItem[], stage?: number) =>
    req<SyncOut>(`/api/sessions/${sid}/sync`, { method: 'POST', body: JSON.stringify({ student_id, items, stage }) }),
  siteUrl: (site: string) => req<{ url: string }>(`/api/site-url?site=${encodeURIComponent(site)}`),
  importResults: (body: { file?: unknown; qr?: string }) =>
    req<ImportOut>('/api/results/import', { method: 'POST', body: JSON.stringify(body) }),
  result: (sid: number, student_id: number) => req<ResultOut>(`/api/sessions/${sid}/result?student_id=${student_id}`),
  // teacher preview: nothing is stored, the browser keeps the lesson and the answers
  previewPlay: (data: unknown) => req<PlayData>('/api/preview/play', { method: 'POST', body: JSON.stringify({ data }) }),
  previewAnswer: (data: unknown, task_id: string, answer: unknown, best: number, tries: number) =>
    req<AttemptOut>('/api/preview/answer', { method: 'POST', body: JSON.stringify({ data, task_id, answer, best, tries }) }),
  previewResult: (data: unknown, attempts: Record<string, AttemptOut>) =>
    req<ResultOut>('/api/preview/result', {
      method: 'POST',
      body: JSON.stringify({
        data,
        attempts: Object.fromEntries(Object.entries(attempts).map(([k, a]) => [k, { points: a.points, status: a.status, ticks: a.ticks }])),
      }),
    }),
  lessons: () => req<LessonListItem[]>('/api/lessons'),
  lesson: (id: number) => req<LessonFull>(`/api/lessons/${id}`),
  saveLesson: (source_md: string, data: unknown, id?: number, link?: { quarter_plan_id: number; plan_row: number }) =>
    req<LessonListItem>(id ? `/api/lessons/${id}` : '/api/lessons', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify({ source_md, data, ...link }),
    }),
  // homework and «Догони урок»
  quarterReport: (classId: number, quarter: number | null) =>
    req<QuarterReport>(`/api/classes/${classId}/quarter-report${quarter ? `?quarter=${quarter}` : ''}`),
  studentReport: (id: number, quarter: number | null) =>
    req<StudentReport>(`/api/students/${id}/report${quarter ? `?quarter=${quarter}` : ''}`),
  studentProgress: (id: number) => req<Progress>(`/api/students/${id}/progress`),
  giveHelpBadge: (id: number) => req<Progress>(`/api/students/${id}/badges`, { method: 'POST', body: JSON.stringify({ code: 'peer_help' }) }),
  todo: (student_id: number) => req<TodoOut>(`/api/students/${student_id}/todo`),
  giveHomework: (sid: number, give: boolean, due: string | null) =>
    req<{ given?: string; due?: string | null }>(`/api/sessions/${sid}/homework`, { method: 'POST', body: JSON.stringify({ give, due }) }),
  hw: (sid: number, student_id: number) => req<StudentHw>(`/api/sessions/${sid}/hw?student_id=${student_id}`),
  hwUpload: async (sid: number, student_id: number, file: Blob, name: string) => {
    const fd = new FormData()
    fd.append('file', file, name)
    const res = await fetch(`/api/sessions/${sid}/hw/files?student_id=${student_id}`, { method: 'POST', body: fd })
    if (!res.ok) {
      const detail = await res.json().then((x) => x.detail as string, () => '')
      throw Object.assign(new Error(detail || res.statusText), { status: res.status, detail })
    }
    return res.json() as Promise<HwWork>
  },
  hwDelete: (sid: number, student_id: number, fid: string) =>
    req<HwWork>(`/api/sessions/${sid}/hw/files/${fid}?student_id=${student_id}`, { method: 'DELETE' }),
  hwSubmit: (sid: number, student_id: number, note: string) =>
    req<StudentHw>(`/api/sessions/${sid}/hw/submit`, { method: 'POST', body: JSON.stringify({ student_id, note }) }),
  hwBoard: (sid: number) => req<HwBoard>(`/api/sessions/${sid}/hw/board`),
  hwReview: (sid: number, body: { student_id: number; ticks: boolean[]; comment: string; mark: number | null; pin: string; checked: boolean }) =>
    req<HwSummary & { work: HwWork }>(`/api/sessions/${sid}/hw/review`, { method: 'POST', body: JSON.stringify(body) }),
  classes: () => req<ClassItem[]>('/api/classes'),
  students: (classId: number) => req<StudentItem[]>(`/api/classes/${classId}/students`),
  login: (student_id: number, pin?: string) =>
    req<StudentSession>('/api/student/login', { method: 'POST', body: JSON.stringify({ student_id, pin }) }),
}

/** Age UI mode from grade: 1–4 junior, 5–9 middle, 10–11 senior. */
export function ageMode(grade: number): 'junior' | 'middle' | 'senior' {
  return grade <= 4 ? 'junior' : grade <= 9 ? 'middle' : 'senior'
}
