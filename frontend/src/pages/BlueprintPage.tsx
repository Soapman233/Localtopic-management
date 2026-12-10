import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Box, Button, Checkbox, Divider, FormControlLabel, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material'
import Add from '@mui/icons-material/Add'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { SubjectField } from '../components/SubjectField'
import { blueprintError, createBlueprint, getBlueprintOptions, newRequestId, previewBlueprint, type Blueprint, type BlueprintSection, type BlueprintPreview, type CreateBlueprintRequest } from '../api/blueprints'
import { describeApiError, ErrorCode, errorCodeOf, errorDataOf } from '../api/errors'
import type { ExportDiagnostics } from '../api/types'
import { qk } from '../api/queryKeys'
import { useAuth } from '../app/auth/AuthProvider'
import { roleCan } from '../lib/permissions'
import { usePaperStore } from '../store/paperStore'
import { BlueprintPreviewPanel } from '../components/BlueprintPreviewPanel'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'

function blankSection(qtype = ''): BlueprintSection {
  return { qtype, count: 1, score: 2, require_answer: false }
}

function readPending(key: string): CreateBlueprintRequest | null {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (typeof data?.request_id === 'string' && typeof data.preview_digest === 'string'
      && typeof data.blueprint?.title === 'string' && Array.isArray(data.blueprint.sections)
      && !blueprintError(data.blueprint)) return data
  } catch { /* 损坏或不可用的浏览器存储不会阻断新建。 */ }
  return null
}
function savePending(key: string, request: CreateBlueprintRequest | null) {
  try {
    if (request) sessionStorage.setItem(key, JSON.stringify(request))
    else sessionStorage.removeItem(key)
  } catch { /* 隐私模式下仍可在本页面重试。 */ }
}

export default function BlueprintPage() {
  const { user, role } = useAuth()
  const [params, setParams] = useSearchParams()
  const subject = params.get('subject')?.trim() || undefined
  const [draftTitle, setDraftTitle] = useState('')
  const storageKey = 'qb-blueprint-confirm:' + (user?.id ?? 'local') + (subject ? ':subject:' + encodeURIComponent(subject) : '')
  return <BlueprintEditor key={storageKey} storageKey={storageKey} subject={subject} draftTitle={draftTitle}
    onScopeChange={(next, title) => {
      setDraftTitle(title)
      const query = new URLSearchParams(params)
      if (next) query.set('subject', next)
      else query.delete('subject')
      setParams(query)
    }} canCreate={roleCan(role, 'paper.edit')} />
}

function BlueprintEditor({ storageKey, canCreate, subject, draftTitle, onScopeChange }: {
  storageKey: string; canCreate: boolean; subject?: string; draftTitle: string
  onScopeChange: (subject: string | undefined, title: string) => void
}) {
  const [pending, setPending] = useState(() => {
    const saved = readPending(storageKey)
    return saved?.blueprint.subject === subject ? saved : null
  })
  const [blueprint, setBlueprint] = useState<Blueprint>(() => pending?.blueprint ?? {
    title: draftTitle, ...(subject ? { subject } : {}), seed: newRequestId(), sections: [blankSection()],
  })
  const [preview, setPreview] = useState<BlueprintPreview | null>(null)
  const [busy, setBusy] = useState<'preview' | 'create' | null>(null)
  const [message, setMessage] = useState('')
  const [issues, setIssues] = useState<ExportDiagnostics['issues']>([])
  const serial = useRef(0)
  const creating = useRef(false)
  const previewHeading = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const options = useQuery({ queryKey: qk.blueprintOptions(subject), queryFn: () => getBlueprintOptions(subject) })
  const scopeQuery = subject ? '?' + new URLSearchParams({ subject }) : ''
  const types = options.data?.qtypes ?? []
  const requested = blueprint.sections.reduce((sum, s) => sum + s.count, 0)
  const score = blueprint.sections.reduce((sum, s) => sum + s.count * Math.round(s.score * 100), 0) / 100
  const setCurrentPaperId = usePaperStore(s => s.setCurrentPaperId)
  const setTargetSectionId = usePaperStore(s => s.setTargetSectionId)
  useEffect(() => () => { serial.current++ }, [])
  useEffect(() => {
    if (preview) previewHeading.current?.focus()
  }, [preview])

  function resetIntent() {
    serial.current++
    setPending(null)
    savePending(storageKey, null)
    setPreview(null)
    setMessage('')
    setIssues([])
    setBusy(null)
  }
  function edit(next: Blueprint) {
    resetIntent()
    setBlueprint(next)
  }
  function editSection(index: number, patch: Partial<BlueprintSection>) {
    edit({ ...blueprint, sections: blueprint.sections.map((s, i) => i === index ? { ...s, ...patch } : s) })
  }
  async function calculate(shuffle = false) {
    const next = { ...blueprint, title: blueprint.title.trim(), seed: shuffle ? newRequestId() : blueprint.seed }
    edit(next)
    const problem = blueprintError(next)
    if (problem) { setMessage(problem); return }
    const token = serial.current
    setBusy('preview')
    try {
      const result = await previewBlueprint(next)
      if (token === serial.current) setPreview(result)
    } catch (error) {
      if (token === serial.current) setMessage(describeApiError(error))
    } finally {
      if (token === serial.current) setBusy(null)
    }
  }
  async function confirm() {
    if (!canCreate || creating.current || (!pending && !preview?.ready)) return
    const request = pending ?? { blueprint, preview_digest: preview!.preview_digest, request_id: newRequestId() }
    const token = serial.current
    creating.current = true
    setPending(request)
    savePending(storageKey, request)
    setBusy('create')
    setMessage('')
    setIssues([])
    try {
      const result = await createBlueprint(request)
      void qc.invalidateQueries({ queryKey: qk.papers() })
      if (token !== serial.current) return
      savePending(storageKey, null)
      setCurrentPaperId(result.paper_id)
      setTargetSectionId(null)
      navigate('/builder' + scopeQuery, { state: { blueprintPaperId: result.paper_id } })
    } catch (error) {
      if (token !== serial.current) return
      const code = errorCodeOf(error)
      if (code === ErrorCode.ExportContentBlocked || code === ErrorCode.BlueprintShortage || code === ErrorCode.BlueprintChanged || code === ErrorCode.BlueprintIntent || code === ErrorCode.InvalidBlueprint) {
        resetIntent()
        if (code === ErrorCode.ExportContentBlocked) {
          const diagnostics = errorDataOf(error) as ExportDiagnostics | null
          setIssues(diagnostics?.issues?.filter(issue => issue.severity === 'blocker') ?? [])
        }
        setMessage(describeApiError(error))
      } else {
        setMessage(describeApiError(error))
      }
    } finally {
      creating.current = false
      if (token === serial.current) setBusy(null)
    }
  }
  const locked = !!pending || busy === 'create'
  const unusedType = types.find(t => !blueprint.sections.some(s => s.qtype === t.qtype))

  return <Stack spacing={3} sx={{ mx: 'auto', maxWidth: 1200, pb: 4 }}>
    <Box>
      <Button component={Link} to={'/workbench' + scopeQuery} size="small" color="inherit" sx={{ mb: 1 }}>返回命题工作区</Button>
      <Typography component="h1" className="qb-page-title" variant="h5" gutterBottom>命题蓝图</Typography>
      <Typography variant="body2" color="text.secondary">安排各大题的配额，再核对本卷拟用的题目。</Typography>
    </Box>
    {pending && <Alert severity="info"><Stack spacing={1}>
      <Typography variant="body2">{busy === 'create' ? '正在确认生成' : '上次生成结果待确认'} · {pending.blueprint.title}</Typography>
      {!canCreate && <Typography variant="body2">生成试卷需要编辑权限。</Typography>}
      <Typography variant="body2">使用原请求继续，已生成的试卷会直接打开。</Typography>
      <Stack direction="row" flexWrap="wrap" gap={1}>
        <Button disabled={!canCreate || busy === 'create'} onClick={confirm}>继续确认</Button>
        <Button disabled={busy === 'create'} color="inherit" onClick={resetIntent}>放弃此次请求</Button>
      </Stack>
    </Stack></Alert>}
    {message && <Alert severity="error">{message}
      {issues.map((issue, i) => <Typography key={i} variant="body2">题 #{issue.question_id} · {issue.message} {issue.suggested_action}</Typography>)}
      {issues.length > 0 && <Button size="small" onClick={() => calculate(true)}>换一组并重新预览</Button>}
    </Alert>}
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 3fr) minmax(200px, 1fr)' }, gap: 2, alignItems: 'start' }}>
      <Paper component="section" className="qb-surface" elevation={0} sx={{ p: { xs: 2, md: 3 }, minWidth: 0 }}>
        <Stack spacing={2}>
          <Typography component="h2" className="qb-section-title" variant="h6">组卷要求</Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          <TextField fullWidth label="试卷名称" placeholder="如：八年级阶段练习" size="small" value={blueprint.title}
            disabled={locked} onChange={e => edit({ ...blueprint, title: e.target.value })} inputProps={{ maxLength: 200 }} />
          <SubjectField subject={subject} disabled={busy === 'create'} onChange={next => onScopeChange(next, blueprint.title)} />
          </Stack>
          {options.isPending ? <LoadingState label="正在读取可选题型…" /> : options.isError ? <ErrorState error={options.error} title="题型加载失败" onRetry={() => options.refetch()} /> :
          !types.length ? <Box><Typography color="text.secondary">{subject ? subject + '暂无可配题型，可切换学科或加入原卷。' : '题库暂无可配题型。'}</Typography>
            <Button component={Link} to="/manage/sources?guide=1">查看接入步骤</Button></Box> :
          blueprint.sections.map((s, i) => <Stack key={i} spacing={1} component="fieldset" sx={{ p: 0, m: 0, minWidth: 0, border: 0 }}>
            <Divider />
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography component="h3" className="qb-panel-title" variant="subtitle1">第 {i + 1} 大题</Typography>
              {blueprint.sections.length > 1 && <Button size="small" color="inherit" disabled={locked} aria-label={'移除第 ' + (i + 1) + ' 大题'} onClick={() => edit({ ...blueprint, sections: blueprint.sections.filter((_, j) => j !== i) })}>移除</Button>}
            </Stack>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr) minmax(0, 1fr)', sm: 'minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr)' }, gap: 1 }}>
              <TextField select size="small" label="题型" disabled={locked} value={s.qtype} onChange={e => editSection(i, { qtype: e.target.value })}
                sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' } }}>
                {types.map(t => <MenuItem value={t.qtype} key={t.qtype} disabled={blueprint.sections.some((other, j) => i !== j && other.qtype === t.qtype)}>{t.qtype}（{t.count} 题）</MenuItem>)}
              </TextField>
              <TextField type="number" size="small" label="题数" value={s.count || ''} disabled={locked} inputProps={{ min: 1, max: 100, step: 1 }} onChange={e => editSection(i, { count: Number(e.target.value) })} />
              <TextField type="number" size="small" label="单题分值" value={s.score || ''} disabled={locked} inputProps={{ min: 0.01, max: 100, step: 0.01 }} onChange={e => editSection(i, { score: Number(e.target.value) })} />
            </Box>
            <FormControlLabel control={<Checkbox size="small" disabled={locked} checked={s.require_answer} onChange={e => editSection(i, { require_answer: e.target.checked })} />} label="仅使用已收录答案的题" />
          </Stack>)}
          {types.length > 0 && <Button startIcon={<Add />} variant="outlined" sx={{ alignSelf: 'flex-start' }}
            disabled={locked || !unusedType || blueprint.sections.length >= 20} onClick={() => edit({ ...blueprint, sections: [...blueprint.sections, blankSection(unusedType?.qtype)] })}>添加大题</Button>}
        </Stack>
      </Paper>
      <Paper className="qb-surface qb-surface-muted" elevation={0} component="aside" sx={{ p: { xs: 2, md: 3 } }}>
        <Stack spacing={2}>
          <Typography component="h2" className="qb-section-title" variant="h6">蓝图合计</Typography>
          <Stack direction="row" spacing={4} sx={{ fontVariantNumeric: 'tabular-nums' }}>
            <Box><Typography variant="h5" component="div">{requested}</Typography><Typography variant="caption" color="text.secondary">题数</Typography></Box>
            <Box><Typography variant="h5" component="div">{score}</Typography><Typography variant="caption" color="text.secondary">总分</Typography></Box>
          </Stack>
          <Divider />
          <Typography variant="body2" color="text.secondary">先看每道大题能配齐多少题。确认生成后可在工作台逐题调整。</Typography>
          <Button variant={preview ? 'outlined' : 'contained'} disabled={locked || busy === 'preview' || !types.length} onClick={() => calculate()}>{busy === 'preview' ? '正在配题…' : preview ? '重新预览' : '预览配题'}</Button>
          <Button component={Link} size="small" color="inherit" to={'/search' + scopeQuery}>手动找题</Button>
        </Stack>
      </Paper>
    </Box>
    {preview && !pending && <Box ref={previewHeading} tabIndex={-1} sx={{ scrollMarginTop: 8 }}><BlueprintPreviewPanel preview={preview} canCreate={canCreate} busy={locked} onCreate={confirm} onShuffle={() => calculate(true)} /></Box>}
  </Stack>
}
