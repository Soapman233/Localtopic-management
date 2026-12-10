import { useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, Stack, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../api/client'
import { getJob } from '../api/export'
import { qk } from '../api/queryKeys'
import { importSource, type SourceImportResult } from '../api/sources'
import type { HealthData } from '../api/types'

const sessionKey = 'source-import-job-v1'
type Ticket = { jobId: string; db: string }

function savedJob(): Ticket | null {
  try {
    const ticket = JSON.parse(sessionStorage.getItem(sessionKey) ?? 'null')
    return typeof ticket?.jobId === 'string' && typeof ticket?.db === 'string' ? ticket : null
  } catch { return null }
}

export function SourceUpload({ database, onOpen, refreshTarget }: {
  database: string
  onOpen: (id: number) => void
  refreshTarget: () => void
}) {
  const qc = useQueryClient()
  const chooser = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [message, setMessage] = useState('')
  const [ticket, setTicket] = useState(savedJob)
  const jobId = ticket?.db === database ? ticket.jobId : null
  const job = useQuery({
    queryKey: qk.job(jobId),
    enabled: Boolean(jobId),
    queryFn: () => getJob(jobId!),
    retry: false,
    refetchInterval: ({ state }) =>
      !state.error && ['pending', 'running'].includes(state.data?.status ?? '') ? 1000 : false,
  })
  const result = job.data?.status === 'done' ? job.data.result as SourceImportResult : null
  useEffect(() => {
    if (!result) return
    for (const key of [qk.sources(), qk.source(result.source_id), qk.searchRoot(), qk.facetsRoot(),
      qk.blueprintOptions(), qk.stats(), qk.coverage(), qk.reviewRoot(), qk.labelsRoot()]) {
      void qc.invalidateQueries({ queryKey: key })
    }
  }, [qc, result])

  const upload = useMutation({
    mutationFn: (selected: File) => importSource(selected, database),
    onSuccess: ({ job_id }) => {
      const next = { jobId: job_id, db: database }
      sessionStorage.setItem(sessionKey, JSON.stringify(next))
      setTicket(next)
      setFile(null)
    },
    onError: (error: Error) => {
      setMessage(error.message)
      if (error instanceof ApiError && error.code === 40910) {
        setFile(null)
        refreshTarget()
      }
    },
  })
  const open = async () => {
    if (!result) return
    try {
      const health = await api.get<HealthData>('/api/health')
      qc.setQueryData(qk.health(), health)
      if (health.edition === 'local' && health.db === ticket?.db) onOpen(result.source_id)
      else setMessage('当前题库已切换，请到原题库查看上次的导入结果。')
    } catch (error) { setMessage((error as Error).message) }
  }
  const busy = upload.isPending || (Boolean(jobId) && (job.isPending || job.data?.status === 'pending' || job.data?.status === 'running') && !job.isError)
  const missing = job.error instanceof ApiError && job.error.code === 40405

  return (
    <Stack spacing={1.5} sx={{ mb: 2, overflowWrap: 'anywhere' }}>
      <Typography>从电脑选择一份 Word 原卷（.docx，最大 32 MiB）。题库会保留原卷副本。</Typography>
      <Box>
        <Button variant="outlined" disabled={busy} onClick={() => chooser.current?.click()}>
          {file ? '重新选择原卷' : '选择 DOCX 原卷'}
        </Button>
        <input ref={chooser} hidden type="file" accept=".docx" aria-label="选择 DOCX 原卷" disabled={busy}
          onChange={(event) => {
            const selected = event.target.files?.[0]
            event.target.value = ''
            if (!selected) return
            setTicket(null)
            sessionStorage.removeItem(sessionKey)
            const valid = /\.docx$/i.test(selected.name) && selected.size > 0 && selected.size <= 32 * 1024 * 1024
            setFile(valid ? selected : null)
            setMessage(valid ? '' : '请选择非空的 DOCX 原卷，大小不能超过 32 MiB。')
          }} />
      </Box>
      {file && <Box sx={{ p: 1.5, bgcolor: 'action.hover' }}>
        <Typography fontWeight={600}>{file.name}</Typography>
        <Typography variant="body2" sx={{ my: 1 }}>将导入当前题库 {database}</Typography>
        <Stack direction="row" spacing={1}>
          <Button variant="contained" disabled={busy} onClick={() => { setMessage(''); upload.mutate(file) }}>确认导入</Button>
          <Button disabled={busy} onClick={() => { setFile(null); setMessage('') }}>取消</Button>
        </Stack>
      </Box>}
      {busy && <Typography role="status">{upload.isPending ? '正在上传原卷…' : '正在识别题目，返回本页可查看结果…'}</Typography>}
      {message && <Alert severity="error">{message}</Alert>}
      {job.isError && <Alert severity="warning" action={!missing &&
        <Button onClick={() => job.refetch()}>重新查询</Button>}>
        {missing ? '服务重启或作业已失效。请查看来源列表，或重新选择同一份原卷。' : '无法查询导入进度，请重试。'}
      </Alert>}
      {ticket && ticket.db !== database && <Alert severity="info">当前题库已切换，请到原题库查看上次的导入结果。</Alert>}
      {job.data?.status === 'error' && <Alert severity="error">{job.data.error} 可重新选择原卷。</Alert>}
      {result && <Alert severity={result.stored_count ? 'success' : 'warning'}>
        <Typography fontWeight={600}>{result.status === 'existing' ? '这份原卷已在题库中' : '原卷已导入'} · {result.file_name}</Typography>
        <Typography variant="body2">本次新增 {result.new_count} 题，来源内共 {result.stored_count} 题。</Typography>
        {result.stored_count === 0 && <Typography variant="body2">没有识别到题目，请检查原卷中的题号和正文。</Typography>}
        <Button size="small" onClick={open}>查看这份来源</Button>
      </Alert>}
    </Stack>
  )
}
