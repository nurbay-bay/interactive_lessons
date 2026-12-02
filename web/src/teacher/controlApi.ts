/** M5: teacher-side calls for leading a lesson (board + projector). */
import { api, type ControlIn } from '../api'
import type { Control } from '../lesson/control'

export const openProjector = (sid: number) =>
  window.open(`/teacher/session/${sid}/projector`, `bilimall-projector-${sid}`, 'popup=yes,width=1280,height=760')

/** Sends one control change; `nobody_here` (409) when there is nobody to pick. */
export async function sendControl(sid: number, body: ControlIn): Promise<Control | 'nobody'> {
  try {
    return await api.control(sid, body)
  } catch (e) {
    if ((e as { status?: number }).status === 409) return 'nobody'
    throw e
  }
}
