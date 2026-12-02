import type { Lesson } from '../lesson/types'

export const PREVIEW_DRAFT = 'bilimall:preview-draft'

/** Remember a converted (maybe unsaved) lesson for the preview page. */
export function storePreviewDraft(lesson: Lesson) {
  try {
    localStorage.setItem(PREVIEW_DRAFT, JSON.stringify(lesson))
  } catch {
    /* storage unavailable: the page will say the lesson is missing */
  }
}
