import type { StudentSession } from '../api'

/** Logged-in student of this browser tab (sessionStorage: each tab/PC logs in separately). */
export function readStudent(): StudentSession | null {
  try {
    return JSON.parse(sessionStorage.getItem('student') || 'null')
  } catch {
    return null
  }
}
