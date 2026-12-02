/** A Python program the whole group writes together (M5): the usual Python tool (run, console, turtle) whose
 * editor is bound to the group's shared text. Everyone runs the program on their own screen. */
import type { Lang } from '../lesson/types'
import { PythonTool } from '../tools/python/PythonTool'
import { GroupDocBar } from './SharedText'
import { useGroupDoc } from './useGroupDoc'

export function SharedCode({ sid, studentId, gid, lang }: { sid: number; studentId: number; gid: number; lang: Lang }) {
  const { ytext, status, peers } = useGroupDoc(sid, studentId, gid, 'code')
  return (
    <div className="shared-code">
      <GroupDocBar status={status} peers={peers} />
      {ytext && <PythonTool starter="" storageKey={`shared-${sid}-${gid}`} checks={[]} lang={lang} shared={ytext} disabled={status === 'denied'} />}
    </div>
  )
}
