import type { Issue } from './types'

/** Text for the AI chat: validator issues + current file, asking for a corrected full file. */
export function fixPrompt(src: string, issues: Issue[]): string {
  const list = issues.map(
    (i) => `- [${i.level === 'error' ? 'ОШИБКА' : 'предупреждение'}] ${i.block}${i.line ? `, строка ${i.line}` : ''}: ${i.message}`,
  )
  return [
    'Исправь файл BilimAll (урок или план четверти). Валидатор нашёл проблемы:',
    ...list,
    '',
    'Исправь все ошибки (и по возможности предупреждения), сохрани формат и всё остальное содержание. Выведи файл целиком одним блоком кода, без пояснений.',
    '',
    'Текущий файл:',
    '```',
    src,
    '```',
  ].join('\n')
}
