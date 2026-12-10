import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  addQuestions,
  addSection,
  deleteSection,
  moveQuestion,
  moveSection,
  patchPaper,
  refreshSnapshots,
  removeQuestion,
  renameSection,
  setScore,
  type PaperPatchBody,
} from '../api/papers'
import { qk } from '../api/queryKeys'
import type { Paper } from '../api/types'
import { useUiStore } from '../store/uiStore'

/** 组卷页所需的全部写操作（以后端返回整卷为准）。
 *
 * **每次写操作成功后都会重新锁定导出门禁**（`invalidatePreview`），这是「强制预览」的关键。
 *
 * T25 只读态：`canEdit=false`（线上版只读账号）时，所有写操作**在发起请求前**即被拒绝，
 * 并抛出教师语言说明（由 `onError` 显示为内联 Alert）——不再发一个注定被后端 403 拒绝的请求。
 */
export function usePaperMutations(paperId: number | null, onError: (error: unknown) => void, denied?: string) {
  const qc = useQueryClient()
  const invalidate = (_data: unknown, _variables: unknown, changedPaperId?: number | null) => {
    if (changedPaperId == null) return
    qc.invalidateQueries({ queryKey: qk.paper(changedPaperId) })
    qc.invalidateQueries({ queryKey: qk.papers() })
    // 结构预览（排版视图）随内容变化刷新。
    qc.invalidateQueries({ queryKey: qk.exportDataForPaper(changedPaperId) })
    // ★ 强制预览门禁：任何影响内容的操作都重新锁定导出（§5-Q3②）。
    useUiStore.getState().invalidatePreview(changedPaperId)
  }
  const opts = {
    onSuccess: invalidate,
    onError: (e: unknown) => onError(e),
    // T25 只读账号守卫：`onMutate` 早于 `mutationFn` 执行，无写权限时在此直接拒绝，
    // 从而**不发出**注定被后端 403 的请求；错误经 `onError` 以教师语言内联提示（§3.2 只读态）。
    onMutate: () => {
      if (denied) throw new Error(denied)
      return paperId
    },
  }
  const add = useMutation({
    mutationFn: (v: { ids: number[]; sectionId?: number | null; position?: number | null }) => {
      const paper = qc.getQueryData<Paper>(qk.paper(paperId))
      const duplicateRows = v.ids.flatMap((qid, index) => {
        const positions = (paper?.items ?? []).filter(item => item.question_id === qid).map(item => item.seq)
        const repeated = v.ids.indexOf(qid) !== index
        return positions.length || repeated ? [`qid ${qid}：已有原序 ${positions.join(' / ') || '无'}${repeated ? '；本次清单内重复' : ''}`] : []
      })
      if (duplicateRows.length && !window.confirm(`清单有重复题，是否继续保留？\n${duplicateRows.join('\n')}`)) return Promise.reject(new Error('已取消加入重复题'))
      return addQuestions(paperId as number, {
        question_ids: v.ids,
        section_id: v.sectionId ?? undefined,
        position: v.position ?? undefined,
      })
    },
    ...opts,
  })
  const remove = useMutation({ mutationFn: (itemId: number) => removeQuestion(paperId as number, itemId), ...opts })
  const move = useMutation({
    mutationFn: (v: { itemId: number; position: number }) => moveQuestion(paperId as number, v.itemId, v.position),
    ...opts,
  })
  const score = useMutation({
    mutationFn: (v: { itemId: number; score: number | null }) => setScore(paperId as number, v.itemId, v.score),
    ...opts,
  })
  const addSec = useMutation({ mutationFn: (name: string) => addSection(paperId as number, { name }), ...opts })
  const renameSec = useMutation({
    mutationFn: (v: { sectionId: number; name: string }) => renameSection(paperId as number, v.sectionId, v.name),
    ...opts,
  })
  const moveSec = useMutation({
    mutationFn: (v: { sectionId: number; position: number }) => moveSection(paperId as number, v.sectionId, v.position),
    ...opts,
  })
  const delSec = useMutation({
    mutationFn: (v: { sectionId: number; force: boolean }) => deleteSection(paperId as number, v.sectionId, v.force),
    ...opts,
  })
  const refresh = useMutation({ mutationFn: () => refreshSnapshots(paperId as number, true), ...opts })
  const patch = useMutation({
    mutationFn: (body: PaperPatchBody) => patchPaper(paperId as number, body),
    ...opts,
  })
  return { add, remove, move, score, addSec, renameSec, moveSec, delSec, refresh, patch }
}
