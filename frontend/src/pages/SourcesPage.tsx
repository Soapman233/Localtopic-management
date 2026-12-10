/** P7 来源文件管理页（PRD P1-7 / P2-3）。
 *
 * 覆盖需求：
 * - P1-7：文件列表（题量 / 覆盖 / 状态）+ 单文件详情；
 * - P2-3：文件级元数据（年级 / 教材）批量回填（一次改该文件全部题）；
 * - PRD 5.1：能看出**哪些文件的元数据缺失**（帮助老师知道去哪补）。
 *
 * 关键产品约束（PRD 3.2 / Q3）：年级、教材是**文件级**字段——改一题 = 改该来源文件下全部题。
 * 故保存前必须先经 ``/api/sources/{id}/impact`` 预检影响题数，并二次确认（``confirm=true``）。
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Pagination,
  Paper,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { useSearchParams } from 'react-router-dom'
import EditIcon from '@mui/icons-material/Edit'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import Accordion from '@mui/material/Accordion'
import AccordionSummary from '@mui/material/AccordionSummary'
import AccordionDetails from '@mui/material/AccordionDetails'
import { useAppNavigate } from '../hooks/useAppNavigate'
import { getSource, getSourceImpact, listSources, updateSourceMetadata, type SourceMetadataBody } from '../api/sources'
import { SourceIngestGuide } from '../components/SourceIngestGuide'
import type { SourceDetail, SourceFileMeta, SourceRow } from '../api/types'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'
import { usePermission } from '../hooks/usePermission'
import { describeDenied } from '../lib/permissions'
import { qk } from '../api/queryKeys'

/** 只读态包装（§3.2/§4.2）：无权限时用 Tooltip 说明「为什么不能操作」，
 *  有权限时**原样返回子元素**（DOM 与布局零变化）。⚠️ 子元素须自行 `disabled`。 */
function hint(node: ReactElement, reason?: string): ReactElement {
  return reason == null ? node : (
    <Tooltip title={reason}>
      <span style={{ display: 'inline-flex' }}>{node}</span>
    </Tooltip>
  )
}

/** 判断文件级字段是否缺失（``NULL`` / 空串 / 哨兵值「待补充」）。 */
function isMissing(v: string | null | undefined): boolean {
  const s = (v ?? '').trim()
  return s === '' || s === '待补充'
}

/** 每页渲染的行数（T06）。
 *
 * 实测：209 行全量渲染使页高达到 **9,788px**（1366）/ 13,009px（1024），
 * 是全站最高页面的 5.8 倍。改为分页后每页 25 行，页高落到 2,000px 以内。
 * 取 25（规范给的区间是 20–50）——既能一屏看完，又不至于翻页过频。
 */
const PAGE_SIZE = 25
type MetadataPatch = Omit<SourceMetadataBody, 'confirm'>
type SourceChange = { patch: MetadataPatch; confirmSubject?: boolean }

function pctText(bucket?: { n: number; total: number; pct: number } | null): string {
  if (!bucket) return '—'
  return `${bucket.pct}%（${bucket.n}/${bucket.total}）`
}

/** 缺失单元格：用「—」表示缺失（**不只靠颜色**），并给出可访问的文字说明。 */
function MissingCell({ field }: { field: string }) {
  return (
    <Tooltip title={`${field}缺失，可点开本行回填（不影响关键词检索）`}>
      <Box component="span" aria-label={`${field}缺失`} sx={{ color: 'text.secondary' }}>
        —
      </Box>
    </Tooltip>
  )
}

/** 文件级元数据编辑对话框（含影响题数二次确认）。 */
function SourceDetailDialog({
  sourceId,
  onClose,
  onToast,
}: {
  sourceId: number | null
  onClose: () => void
  onToast: (kind: 'success' | 'error', text: string) => void
}) {
  const navigate = useAppNavigate()
  const qc = useQueryClient()
  // T25 只读态：只读账号无 `source.edit` → 文件级元数据回填不可用并说明原因。
  const canEdit = usePermission('source.edit')
  const editDenied = canEdit ? undefined : describeDenied('source.edit')
  const [subject, setSubject] = useState('')
  const [grade, setGrade] = useState('')
  const [textbook, setTextbook] = useState('')
  const [inited, setInited] = useState(false)
  // 文件级元数据编辑的二次确认状态。
  const [confirmState, setConfirmState] = useState<(SourceChange & { affected: number }) | null>(null)

  const detailQ = useQuery({
    queryKey: qk.source(sourceId),
    queryFn: () => getSource(sourceId as number),
    enabled: sourceId != null,
  })

  const detail = detailQ.data as SourceDetail | undefined
  // 首次拿到详情后回填表单。
  //
  // ★ P0-3 修复：此前在**渲染期**做 `if (detail && !inited)` 赋值，且组件未按 sourceId 重挂载
  //   → 打开第 2 个来源文件时 `inited` 仍为 true，年级/教材输入框**仍是上一个文件的值**，
  //   误保存会写错文件（数据污染风险）。现改为：
  //   ① 用 effect 回填（不在渲染期 setState）；② 父级以 `key={sourceId}` 重挂载（见文件末尾）。
  useEffect(() => {
    if (detail && !inited) {
      setSubject(detail.source.subject ?? '')
      setGrade(detail.source.grade ?? '')
      setTextbook(detail.source.textbook ?? '')
      setInited(true)
    }
  }, [detail, inited])

  const saveMut = useMutation({
    mutationFn: (args: SourceChange) =>
      updateSourceMetadata(sourceId as number, { ...args.patch, confirm: true }),
    onSuccess: (res, change) => {
      const update = change.confirmSubject ? `已确认学科「${res.source.subject}」` : '已更新文件级元数据'
      onToast('success', `${update}，影响 ${res.affected_questions} 道题`)
      setConfirmState(null)
      qc.setQueryData<SourceDetail>(qk.source(sourceId), old => old && { ...old, source: res.source })
      qc.invalidateQueries({ queryKey: qk.source(sourceId) })
      qc.invalidateQueries({ queryKey: qk.sources() })
      qc.invalidateQueries({ queryKey: qk.coverage() })
      qc.invalidateQueries({ queryKey: qk.stats() })
      qc.invalidateQueries({ queryKey: qk.facetsRoot() })
      qc.invalidateQueries({ queryKey: qk.searchRoot() })
      qc.invalidateQueries({ queryKey: qk.questionRoot() })
      qc.invalidateQueries({ queryKey: qk.blueprintOptions() })
    },
    onError: (err) => {
      onToast('error', `保存失败：${(err as Error).message}`)
      setConfirmState(null)
    },
  })

  const impactMut = useMutation({
    mutationFn: ({ patch }: SourceChange) => {
      const field = patch.subject !== undefined ? 'subject' : patch.grade !== undefined ? 'grade' : 'textbook'
      return getSourceImpact(sourceId as number, field)
    },
  })
  const busy = impactMut.isPending || saveMut.isPending
  const preview = (change: SourceChange) => {
    // 当前来源关闭或切换后，组件卸载，随本次 mutate 注册的回调也随之移除。
    impactMut.mutate(change, {
      onSuccess: impact => setConfirmState({ ...change, affected: impact.affected_questions }),
    })
  }

  const handleSave = () => {
    if (!detail) return
    const patch: MetadataPatch = {}
    if (subject.trim() !== (detail.source.subject ?? '')) patch.subject = subject.trim()
    const g = grade.trim()
    const t = textbook.trim()
    if (g !== (detail.source.grade ?? '')) patch.grade = g
    if (t !== (detail.source.textbook ?? '')) patch.textbook = t
    if (Object.keys(patch).length === 0) {
      onToast('error', '没有检测到变更')
      return
    }
    preview({ patch })
  }

  const src: SourceFileMeta | undefined = detail?.source
  const storedSubject = src?.subject ?? ''
  const canConfirmSubject = canEdit && !isMissing(storedSubject)
    && src?.subject_source !== 'manual' && subject.trim() === storedSubject

  return (
    <>
      <Dialog open={sourceId != null} onClose={onClose} fullWidth maxWidth="md">
        <DialogTitle>来源文件详情</DialogTitle>
        <DialogContent dividers>
          {detailQ.isLoading && <LoadingState dense label="正在加载来源文件详情…" />}
          {detailQ.isError && (
            <ErrorState
              error={detailQ.error}
              title="加载失败"
              onRetry={() => detailQ.refetch()}
              retryLabel="重试"
            />
          )}
          {detail && src && (
            <Box>
              <Typography className="qb-panel-title" component="h3" gutterBottom>
                {src.file_name}
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
                <Chip size="small" label={`题量 ${detail.questions_count}`} />
                <Chip size="small" label={`公式 ${detail.formulas_count}`} />
                {src.stage && <Chip size="small" variant="outlined" label={src.stage} />}
                {src.subject && <Chip size="small" variant="outlined" label={src.subject} />}
                {src.imported_at && <Chip size="small" variant="outlined" label={`导入 ${src.imported_at}`} />}
              </Stack>
              {/* 绝对路径默认折叠：首屏只给文件名与关键数值，路径按需展开（可读可复制）。 */}
              <Accordion className="qb-surface" disableGutters elevation={0} sx={{ mt: 1, '&:before': { display: 'none' } }}>
                <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ minHeight: 40, '& .MuiAccordionSummary-content': { my: 0.5 } }}>
                  <Typography variant="body2" color="text.secondary">文件位置</Typography>
                </AccordionSummary>
                <AccordionDetails sx={{ pt: 0 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', wordBreak: 'break-all', userSelect: 'text' }}>
                    {src.path ?? '（未知）'}
                  </Typography>
                </AccordionDetails>
              </Accordion>

              {/* 该来源内的覆盖率 */}
              <Typography className="qb-panel-title" component="h3" sx={{ mt: 2 }}>
                该来源覆盖率
              </Typography>
              <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
                <Typography variant="body2">章节 {pctText(detail.coverage.chapter)}</Typography>
                <Typography variant="body2">题型 {pctText(detail.coverage.qtype)}</Typography>
                <Typography variant="body2">答案 {pctText(detail.coverage.answer)}</Typography>
              </Stack>

              {/* 文件级元数据编辑（P2-3） */}
              <Paper className="qb-surface" variant="outlined" sx={{ p: 2, mt: 2 }}>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
                  <EditIcon fontSize="small" color="action" />
                  <Typography className="qb-panel-title" component="h3">更正来源信息</Typography>
                </Stack>
                <Alert severity="warning" sx={{ mb: 1 }}>
                  学科、年级和教材属于<strong>来源文件级</strong>字段。保存前请核对该文件下全部 <strong>{detail.questions_count}</strong> 道题的归属。
                </Alert>
                <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap alignItems="flex-end">
                  <Stack spacing={0.5} alignItems="flex-start">
                    <TextField size="small" label="学科" value={subject} disabled={!canEdit || busy}
                      onChange={e => setSubject(e.target.value)} helperText="可填写自定义学科，留空表示待补充" />
                    {src.subject_source === 'manual' && (
                      <Typography variant="caption" color="text.secondary">教师已确认 · {src.subject || '学科待补充'}</Typography>
                    )}
                    {canConfirmSubject && (
                      <Button size="small" variant="outlined" disabled={busy}
                        onClick={() => preview({ patch: { subject: storedSubject }, confirmSubject: true })}>
                        确认当前学科「{storedSubject}」
                      </Button>
                    )}
                  </Stack>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      年级
                    </Typography>
                    <TextField
                      size="small"
                      value={grade}
                      disabled={!canEdit || busy}
                      onChange={(e) => setGrade(e.target.value)}
                      placeholder="如 八年级下册"
                      sx={{ display: 'block', width: '100%' }}
                    />
                    <Typography variant="caption" color="text.secondary">
                      当前来源：{src.grade_source ?? '（无）'}
                    </Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      教材
                    </Typography>
                    <TextField
                      size="small"
                      value={textbook}
                      disabled={!canEdit || busy}
                      onChange={(e) => setTextbook(e.target.value)}
                      placeholder="如 苏科版"
                      sx={{ display: 'block', width: '100%' }}
                    />
                    <Typography variant="caption" color="text.secondary">
                      当前来源：{src.textbook_source ?? '（无）'}
                    </Typography>
                  </Box>
                  {hint(
                    <Button
                      variant="contained"
                      disabled={!canEdit || busy}
                      onClick={handleSave}
                    >
                      保存文件级元数据
                    </Button>,
                    editDenied,
                  )}
                </Stack>
                {impactMut.isError && <Alert severity="error" sx={{ mt: 1 }}>
                  预检失败：{impactMut.error.message}
                </Alert>}
              </Paper>

              {/* 题目 id 预览 */}
              <Typography className="qb-panel-title" component="h3" sx={{ mt: 2 }}>
                题目预览（前 {detail.question_ids_preview.length} 题）
              </Typography>
              <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                {detail.question_ids_preview.map((qid) => (
                  <Chip
                    key={qid}
                    size="small"
                    variant="outlined"
                    label={`题 ${qid}`}
                    onClick={() => navigate(`/question/${qid}`)}
                    sx={{ cursor: 'pointer' }}
                  />
                ))}
              </Stack>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>关闭</Button>
        </DialogActions>
      </Dialog>

      {/* 文件级元数据编辑：显示影响题数并二次确认（PRD 3.2） */}
      <ConfirmDialog
        open={confirmState !== null}
        title={confirmState?.confirmSubject ? '确认来源学科' : '文件级元数据修改确认'}
        impactPrefix="将影响"
        impactCount={confirmState?.affected ?? 0}
        impactLabel="道题"
        confirmText={confirmState?.confirmSubject ? '确认学科' : '确认修改'}
        confirmColor="warning"
        loading={saveMut.isPending}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => confirmState && saveMut.mutate(confirmState)}
      >
        {confirmState?.confirmSubject
          ? <>确认「{src?.file_name}」的学科为「{confirmState.patch.subject}」，作为该来源的教师核对记录。</>
          : <>本次修改会应用于「{src?.file_name}」下的全部 {confirmState?.affected ?? 0} 道题。
              {confirmState?.patch.subject !== undefined && <>学科将更新为「{confirmState.patch.subject || '待补充'}」。</>}
            </>}
      </ConfirmDialog>
    </>
  )
}

/** P7 来源文件管理页。 */
/** 嵌入维护父页时主标题为 h2；独立使用保留 h1，不改变视觉排版。 */
export default function SourcesPage({ headingLevel = 1 }: { headingLevel?: 1 | 2 } = {}) {
  const pageHeading = headingLevel === 1 ? 'h1' : 'h2'
  const [params, setParams] = useSearchParams()
  const showGuide = () => {
    const next = new URLSearchParams(params)
    next.set('guide', '1')
    setParams(next, { replace: true })
    document.querySelector<HTMLElement>('#source-guide-title')?.focus()
  }
  const [keyword, setKeyword] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [page, setPage] = useState(1)
  const [activeId, setActiveId] = useState<number | null>(null)
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  const sourcesQ = useQuery({ queryKey: qk.sources(), queryFn: () => listSources(0) })

  const rows = useMemo(() => {
    const all = sourcesQ.data ?? []
    const kw = keyword.trim()
    return all.filter((r) => {
      if (onlyMissing && !(isMissing(r.subject) || isMissing(r.grade) || isMissing(r.textbook))) return false
      if (kw && !r.file_name.includes(kw)) return false
      return true
    })
  }, [sourcesQ.data, keyword, onlyMissing])

  const totalFiles = sourcesQ.data?.length ?? 0
  const missingFiles = (sourcesQ.data ?? []).filter(
    (r) => isMissing(r.subject) || isMissing(r.grade) || isMissing(r.textbook),
  ).length

  const common = sourcesQ.data?.[0]
  const sameScope = Boolean(common && !isMissing(common.subject) &&
    sourcesQ.data?.every(row => row.stage === common.stage && row.subject === common.subject))
  // T06：分页。筛选变化时回到第 1 页；`safePage` 兜底防止筛选后页码越界（不写状态、纯派生）。
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const pagedRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }} flexWrap="wrap" useFlexGap>
        <Typography className={headingLevel === 1 ? 'qb-page-title' : 'qb-section-title'} component={pageHeading}>来源文件管理</Typography>
        <Chip size="small" variant="outlined" label={`文件 ${totalFiles}`} />
        {/* T04：「元数据缺失 N」是**聚合计数**，不是需要立刻行动的状态 → 中性描边，
            不再用橙色填充（语义色只留给单项状态，见设计规范 §2.1 铁律 2）。 */}
        <Chip size="small" variant="outlined" label={`元数据缺失 ${missingFiles}`} />
      </Stack>

      <SourceIngestGuide onOpen={setActiveId} />
      <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5} alignItems={{ sm: 'center' }} sx={{ mb: 1 }}>
        <TextField size="small" label="按文件名筛选" placeholder="按文件名筛选…" value={keyword}
          onChange={e => { setKeyword(e.target.value); setPage(1) }} sx={{ flex: 1, maxWidth: 500 }} />
        <FormControlLabel control={<Switch checked={onlyMissing}
          onChange={e => { setOnlyMissing(e.target.checked); setPage(1) }} />} label="仅看元数据缺失" />
      </Stack>
      {sourcesQ.data && <Typography variant="body2" color="text.secondary" sx={{ my: 1 }}>
        显示 {rows.length} / {totalFiles} 份
        {sameScope && <> · 全库一致：{[common?.stage, common?.subject].filter(Boolean).join(' / ')}</>}
        {missingFiles > 0 && <> · {missingFiles} 份待补充学科、年级或教材</>}
      </Typography>}
      {toast && (
        <Alert severity={toast.kind} sx={{ mb: 1 }} onClose={() => setToast(null)}>
          {toast.text}
        </Alert>
      )}

      {sourcesQ.isLoading && <LoadingState label="正在加载来源文件…" />}
      {sourcesQ.isError && (
        <ErrorState
          error={sourcesQ.error}
          title="加载来源文件失败"
          onRetry={() => sourcesQ.refetch()}
        />
      )}

      {sourcesQ.data && (
        <TableContainer component={Paper} className="qb-surface" variant="outlined">
          <Table size="small" stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell>文件名</TableCell>
                {!sameScope && <TableCell>学段 / 学科</TableCell>}
                <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>年级</TableCell>
                <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>教材</TableCell>
                <TableCell align="right">题量</TableCell>
                <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }} align="right">公式</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {/* T06：只渲染当前页。缺失事实仍由「年级 / 教材」两列的 `—` 逐行表达
                  （`MissingCell` 带可访问名），顶部「仅看元数据缺失」筛选保留；
                  原「元数据状态」列 174/209 行同值（83%），逐行徽章不提供信息，已删除。 */}
              {pagedRows.map((r: SourceRow) => {
                const gMissing = isMissing(r.grade)
                const tMissing = isMissing(r.textbook)
                return (
                  <TableRow
                    key={r.id}
                    hover
                    sx={{ cursor: 'pointer' }}
                    onClick={() => setActiveId(r.id)}
                  >
                    <TableCell sx={{ maxWidth: 320, wordBreak: 'break-all' }}>
                      <Button size="small" sx={{ textAlign: 'left', justifyContent: 'start', minWidth: 0, p: 0 }} onClick={() => setActiveId(r.id)}>
                        {r.file_name}
                      </Button>
                    </TableCell>
                    {!sameScope && <TableCell sx={{ minWidth: 74 }}>
                      {r.stage && <Typography display="block" variant="caption" color="text.secondary">{r.stage}</Typography>}
                      {isMissing(r.subject) ? '学科待补充' : r.subject}
                    </TableCell>}
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                      {gMissing ? <MissingCell field="年级" /> : r.grade}
                    </TableCell>
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                      {tMissing ? <MissingCell field="教材" /> : r.textbook}
                    </TableCell>
                    <TableCell align="right">{r.questions_count}</TableCell>
                    <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }} align="right">{r.formulas_count}</TableCell>
                  </TableRow>
                )
              })}
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={sameScope ? 5 : 6}>
                    <EmptyState
                      dense
                      title="没有匹配的来源文件"
                      description={
                        keyword.trim() || onlyMissing
                          ? '试试清除筛选条件，或换个文件名关键词。'
                          : '当前题库还没有来源文件。'
                      }
                      actionLabel={keyword.trim() || onlyMissing ? '清除筛选' : '查看接入步骤'}
                      onAction={() => {
                        if (!keyword.trim() && !onlyMissing) { showGuide(); return }
                        setKeyword('')
                        setOnlyMissing(false)
                        setPage(1)
                      }}
                    />
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* T06：分页（默认每页 25 行）。计数为 1 页时不渲染，避免占位噪音。 */}
      {pageCount > 1 && (
        <Stack direction="row" spacing={2} alignItems="center" justifyContent="center" flexWrap="wrap" useFlexGap sx={{ mt: 2 }}>
          <Typography variant="caption" color="text.secondary">
            第 {safePage} / {pageCount} 页 · 本页 {pagedRows.length} 行
          </Typography>
          <Pagination page={safePage} count={pageCount} onChange={(_e, p) => setPage(p)} color="primary" size="small" />
        </Stack>
      )}

      <SourceDetailDialog
        key={activeId ?? 'none'}
        sourceId={activeId}
        onClose={() => setActiveId(null)}
        onToast={(kind, text) => setToast({ kind, text })}
      />
    </Box>
  )
}
