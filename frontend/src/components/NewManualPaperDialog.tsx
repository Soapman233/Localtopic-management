import { useRef, useState } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { createPaper } from '../api/papers'
import { ApiError } from '../api/client'
import { describeApiError } from '../api/errors'
import { qk } from '../api/queryKeys'
import { usePaperLibraryStore } from '../store/paperLibraryStore'
import { usePaperStore } from '../store/paperStore'
import { useSettingsStore } from '../store/settingsStore'

export default function NewManualPaperDialog({ subject, onClose }: { subject: string; onClose: () => void }) {
  const [title, setTitle] = useState(subject ? subject + '练习' : '课堂练习')
  const submitting = useRef(false)
  const qc = useQueryClient()
  const navigate = useNavigate()
  const create = useMutation({
    retry: false,
    mutationFn: async () => {
      const paper = await createPaper({ title: title.trim(), template: useSettingsStore.getState().defaultTemplate,
        ...(subject ? { subject } : {}) })
      if (!Number.isSafeInteger(paper?.id) || paper.id <= 0) throw new Error('未收到有效的试卷编号')
      return paper
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: qk.papers() }) },
    onError: () => { submitting.current = false },
  })
  const uncertain = create.isError && (!(create.error instanceof ApiError) || create.error.status === 0 || create.error.status >= 500)
  function submit() {
    if (submitting.current || !title.trim() || uncertain) return
    submitting.current = true
    // mutate 的本次回调只在当前弹窗仍挂载时运行，离开页面后的响应不会改变选中的卷。
    create.mutate(undefined, { onSuccess: paper => {
      usePaperStore.setState({ currentPaperId: paper.id, targetSectionId: null })
      onClose()
      navigate('/search' + (subject ? '?' + new URLSearchParams({ subject }) : ''))
    } })
  }
  return <Dialog open fullWidth maxWidth="xs" aria-labelledby="new-manual-paper-title"
    onClose={() => { if (!submitting.current) onClose() }}>
    <form onSubmit={event => { event.preventDefault(); submit() }}>
      <DialogTitle id="new-manual-paper-title">新建试卷</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>选题范围 · {subject || '全部学科'}</Typography>
        <TextField autoFocus fullWidth size="small" label="试卷名称" value={title} disabled={create.isPending || uncertain}
          onChange={event => setTitle(event.target.value)} />
        {create.isError && <Alert severity={uncertain ? 'warning' : 'error'} sx={{ mt: 2, overflowWrap: 'anywhere' }}>
          {uncertain ? <>创建结果尚未确认。请到全部试卷中查找「{title.trim()}」。
            <Button size="small" onClick={() => { onClose(); usePaperLibraryStore.getState().openPaperLibrary() }}>查看全部试卷</Button>
          </> : describeApiError(create.error)}
        </Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={create.isPending}>取消</Button>
        <Button type="submit" variant="contained" disabled={!title.trim() || create.isPending || uncertain}>
          {create.isPending ? '正在创建…' : '创建并找题'}
        </Button>
      </DialogActions>
    </form>
  </Dialog>
}
