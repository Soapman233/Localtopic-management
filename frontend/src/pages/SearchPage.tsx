/** P1 检索页（题库浏览）。
 *
 * 覆盖需求：P0-1（关键词检索 + 分页）、P0-2（左侧固定筛选栏）、P0-3（结果卡 + 状态徽章）、
 * P0-13（数据状态可见性：覆盖率提示 + 待补充桶 + 徽章）、P1-6（严格模式）、P1-4（难度标注入口）。
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Drawer,
  MenuItem,
  Pagination,
  Select,
  Stack,
  TextField,
  Toolbar,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import FilterListIcon from '@mui/icons-material/FilterList'
import { useAppNavigate } from '../hooks/useAppNavigate'
import { AnimatedList } from '../components/AnimatedList'
import { FilterSidebar } from '../components/FilterSidebar'
import { CoverageBanner } from '../components/CoverageBanner'
import { GradeGapNotice } from '../components/GradeGapNotice'
import { QuestionCard } from '../components/QuestionCard'
import { SubjectField } from '../components/SubjectField'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'
import { useCoverageQuery, useFacetsQuery, useSearchQuery } from '../hooks/useSearch'
import { addQuestions, createPaper, getPaper, listPapers } from '../api/papers'
import { setDifficulty } from '../api/questions'
import { DIFFICULTIES, type Paper, type SearchItem } from '../api/types'
import { usePaperStore } from '../store/paperStore'
import { useUiStore } from '../store/uiStore'
import { useSettingsStore } from '../store/settingsStore'
import { describeApiError, isApiError } from '../api/errors'
import { builderPathForPaper } from '../app/routeMetadata'
import { SearchActionShortcut, SearchSelectionBar, type AddFeedback } from '../components/SearchSelectionBar'
import { usePermission } from '../hooks/usePermission'
import { describeDenied } from '../lib/permissions'
import { useQuestionFilters } from '../hooks/useQuestionFilters'
import { isDebugMode } from '../lib/glossary'
import { qk } from '../api/queryKeys'
import type { SearchParams } from '../api/search'

const PAGE_SIZE = 20
const receiptOptions = { envelopeStatus: 200 }
const rejectionCodes = new Set([40000, 40101, 40102, 40301, 40402, 40403, 40904])

function isTargetPaper(paper: Paper | null | undefined, id: number) {
  return paper?.id === id && typeof paper.title === 'string' && !!paper.title.trim() &&
    (paper.subject == null || typeof paper.subject === 'string') &&
    Array.isArray(paper.items) && paper.summary?.item_count === paper.items.length &&
    paper.items.every(item => Number.isSafeInteger(item?.id) && Number.isSafeInteger(item?.question_id))
}

const filterLabels = {
  stage: '学段', grade: '年级', textbook: '教材', chapter: '章节', qtype: '题型',
  difficulty: '难度', section: '大题', has_answer: '有答案', has_analysis: '有解析',
  needs_review: '待复核', grade_missing: '年级待补充', textbook_missing: '教材待补充',
  chapter_missing: '章节待补充', qtype_missing: '题型待补充', difficulty_missing: '难度待补充',
} satisfies Partial<Record<keyof SearchParams, string>>

/** 难度标注对话框（P1-4 单题入口）。 */
function DifficultyDialog({
  target,
  onClose,
  onDone,
}: {
  target: SearchItem | null
  onClose: () => void
  onDone: () => void
}) {
  const [level, setLevel] = useState<string>('中')
  const mutation = useMutation({
    mutationFn: () => setDifficulty(target!.id, level),
    onSuccess: () => {
      onDone()
      onClose()
    },
  })
  return (
    <Dialog open={target !== null} onClose={onClose}>
      <DialogTitle>标注难度（题 {target?.number ?? target?.id}）</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          难度需教研组人工标注，系统不做自动推断。
        </Typography>
        <Select size="small" value={level} onChange={(e) => setLevel(e.target.value)} fullWidth>
          {DIFFICULTIES.map((d) => (
            <MenuItem key={d} value={d}>
              {d}
            </MenuItem>
          ))}
        </Select>
        {mutation.isError && (
          <Alert severity="error" sx={{ mt: 1 }}>
            {(mutation.error as Error).message}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>取消</Button>
        <Button variant="contained" disabled={mutation.isPending} onClick={() => mutation.mutate()}>
          确定
        </Button>
      </DialogActions>
    </Dialog>
  )
}

/** 「加入试卷」选择对话框：无当前试卷时选择或新建。 */
function PickPaperDialog({
  open,
  subject,
  onClose,
  onPick,
}: {
  open: boolean
  subject?: string
  onClose: () => void
  onPick: (paperId: number) => void
}) {
  const qc = useQueryClient()
  const [title, setTitle] = useState('')
  const [papers, setPapers] = useState<{ id: number; title: string }[]>([])
  useEffect(() => {
    if (open) {
      listPapers()
        .then((list) => setPapers(list.map((p) => ({ id: p.id, title: p.title }))))
        .catch(() => setPapers([]))
    }
  }, [open])
  const createMutation = useMutation({
    // P0-2：新建试卷套用设置页的「默认模板」。
    mutationFn: () => createPaper({ title: title.trim() || '未命名试卷', subject, template: useSettingsStore.getState().defaultTemplate }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: qk.papers() }) },
  })
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>选择试卷</DialogTitle>
      <DialogContent>
        <Stack spacing={1} sx={{ mt: 1 }}>
          {papers.length === 0 && (
            <EmptyState dense title="还没有试卷" description="在下方输入标题新建一份试卷。" />
          )}
          {papers.map((p) => (
            <Button
              key={p.id}
              disabled={createMutation.isPending}
              variant="outlined"
              onClick={() => {
                onPick(p.id)
                onClose()
              }}
            >
              {p.title}
            </Button>
          ))}
          <TextField
            size="small"
            label="新建试卷标题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Button
            variant="contained"
            disabled={createMutation.isPending}
            onClick={() => createMutation.mutate(undefined, { onSuccess: paper => onPick(paper.id) })}
          >
            新建并加入
          </Button>
          {createMutation.isError && <Alert severity="error">{describeApiError(createMutation.error)}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>取消</Button>
      </DialogActions>
    </Dialog>
  )
}

/** P1 检索页。 */
export default function SearchPage() {
  const navigate = useAppNavigate()
  const qc = useQueryClient()
  const { currentPaperId, targetSectionId } = usePaperStore()
  const { coverageDismissed, setCoverageDismissed, strictKp, setStrictKp } = useUiStore()

  // T24b 响应式（规范 §2.8 断点）：`<lg`（<1200px）时左侧筛选栏折叠为抽屉（默认关闭），
  // 结果区独占整宽；`≥1200px` 保持双栏「边筛边看」——1366（教师主流机型）仍是双栏。
  const theme = useTheme()
  const narrow = useMediaQuery(theme.breakpoints.down('lg'))
  const [filtersOpen, setFiltersOpen] = useState(false)

  // 检索条件状态（关键词防抖 / URL 同步 / query 与 facets 参数）——与组卷页共用同一实现（§1.6）。
  const {
    keywordInput,
    setKeywordInput,
    filters,
    setFilters,
    page,
    setPage,
    queryParams,
    facetsParams,
    reset: resetFilters,
    hasActiveFilters,
  } = useQuestionFilters({ pageSize: PAGE_SIZE })

  const [annotateTarget, setAnnotateTarget] = useState<SearchItem | null>(null)
  const [pendingAddIds, setPendingAddIds] = useState<number[]>([])
  // 每次重新勾选都有自己的标记。请求在途时，取消后重新勾选同一题也算一次新选择。
  const [selectedIds, setSelectedIds] = useState(new Map<number, symbol>())
  const [feedback, setFeedback] = useState<AddFeedback | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const request = useRef<symbol | null>(null)
  const results = useRef<HTMLDivElement>(null)
  const recentCheckbox = useRef<HTMLInputElement | null>(null)
  const focusedAction = useRef<HTMLElement | null>(null)
  const selectionButton = useRef<HTMLButtonElement>(null)
  const viewButton = useRef<HTMLButtonElement>(null)
  const completedAction = useRef<Element | null>(null)
  function clearAll() {
    resetFilters()
    setStrictKp(false)
  }

  const searchQ = useSearchQuery(queryParams)
  const facetsQ = useFacetsQuery(facetsParams)
  const coverageQ = useCoverageQuery()
  const filterScope = JSON.stringify(facetsParams)
  useLayoutEffect(() => {
    setSelectedIds(new Map())
    setPendingAddIds([])
    setFeedback(null)
    setSubmitting(false)
    return () => { request.current = null }
  }, [filterScope])

  useLayoutEffect(() => usePaperStore.subscribe((next, prev) => {
    if (next.currentPaperId !== prev.currentPaperId || next.targetSectionId !== prev.targetSectionId) {
      request.current = null
      setSubmitting(false)
      setPendingAddIds([])
      setFeedback(current => current?.kind === 'uncertain' && current.read === 'loading'
        ? { ...current, read: 'idle' } : current)
    }
  }), [])

  // 工具条动作消失后，只归还确实失去的焦点，并核对复选框仍在视口且没有被遮挡。
  useLayoutEffect(() => {
    if (!focusedAction.current || focusedAction.current.isConnected) return
    const followReceipt = completedAction.current === focusedAction.current
    focusedAction.current = null
    if (document.activeElement !== document.body) return
    if (followReceipt && viewButton.current) {
      viewButton.current.focus({ preventScroll: true })
      return
    }
    const checks = Array.from(results.current?.querySelectorAll<HTMLInputElement>('input[type=checkbox]') ?? [])
    if (recentCheckbox.current) checks.unshift(recentCheckbox.current)
    const visible = checks.find(check => {
      if (!check.isConnected) return false
      const r = check.getBoundingClientRect()
      return document.elementFromPoint?.(r.x + r.width / 2, r.y + r.height / 2) === check
    })
    visible?.focus({ preventScroll: true })
  })

  // T25 只读态：只读账号下「加入 / 标注难度」控件直接 `disabled` 并给出说明（§3.2 / §4.2），
  // 不再"点了才被拒"（原为 `usePermissionGuard` 的点击后提示）。
  // ⚠️ 这只是体验层——**真正的强制在后端**（服务端会以 403 拒绝写操作）。
  const canAdd = usePermission('paper.edit')
  const canAnnotate = usePermission('question.edit')
  const addDenied = canAdd ? undefined : describeDenied('paper.edit')
  const annotateDenied = canAnnotate ? undefined : describeDenied('question.edit')
  const uncertain = feedback?.kind === 'uncertain'

  async function submit(paperId: number, ids: number[], sectionId: number | null) {
    if (!canAdd || uncertain || request.current || !ids.length) return
    const token = Symbol()
    request.current = token
    completedAction.current = null
    setSubmitting(true)
    setFeedback(null)
    const singleId = ids.length === 1 ? ids[0] : undefined
    let outcome: AddFeedback
    try {
      const paper = await addQuestions(paperId, { question_ids: ids, section_id: sectionId ?? undefined }, receiptOptions)
      if (!isTargetPaper(paper, paperId) || !ids.every(id => paper.items.some(item => item.question_id === id))) {
        throw new Error('加题回包无法核实')
      }
      outcome = { kind: 'success', id: paperId, title: paper.title, subject: paper.subject, count: ids.length, singleId }
    } catch (error) {
      const rejected = isApiError(error) && rejectionCodes.has(error.code) && Math.floor(error.code / 100) === error.status
      outcome = rejected ? { kind: 'error', message: describeApiError(error) }
        : { kind: 'uncertain', id: paperId, singleId, read: 'idle' }
    }

    // 响应丢失也可能发生在提交事务之后。即使页面已换，仍要按请求中的卷号重新核对。
    if (outcome.kind !== 'error') {
      void qc.invalidateQueries({ queryKey: qk.paper(paperId) })
      void qc.invalidateQueries({ queryKey: qk.papers() })
      void qc.invalidateQueries({ queryKey: qk.exportDataRoot() })
      useUiStore.getState().invalidatePreview(paperId)
    }
    if (request.current !== token) return
    request.current = null
    setSubmitting(false)
    if (document.activeElement === selectionButton.current) completedAction.current = selectionButton.current
    setFeedback(outcome)
    if (outcome.kind === 'success') {
      setSelectedIds(current => {
        const next = new Map(current)
        for (const id of ids) {
          if (current.get(id) === selectedIds.get(id)) next.delete(id)
        }
        return next
      })
    }
  }

  function startAdd(ids: number[]) {
    if (!canAdd || uncertain || request.current || !ids.length) return
    if (currentPaperId === null) setPendingAddIds(ids)
    else void submit(currentPaperId, ids, targetSectionId)
  }

  async function viewPaper() {
    if (!feedback || feedback.kind === 'error' || request.current) return
    let subject: Paper['subject']
    if (feedback.kind === 'uncertain') {
      const token = Symbol()
      request.current = token
      setFeedback({ ...feedback, read: 'loading' })
      try {
        const paper = await getPaper(feedback.id, receiptOptions)
        if (request.current !== token) return
        if (!isTargetPaper(paper, feedback.id)) throw new Error('目标试卷资料不完整')
        subject = paper.subject
      } catch {
        if (request.current === token) setFeedback({ ...feedback, read: 'failed' })
        return
      } finally {
        if (request.current === token) request.current = null
      }
    } else {
      subject = feedback.subject
    }
    if (usePaperStore.getState().currentPaperId !== feedback.id) {
      usePaperStore.setState({ currentPaperId: feedback.id, targetSectionId: null })
    }
    navigate(builderPathForPaper(subject))
  }

  const toggleSelect = (item: SearchItem, checked: boolean) =>
    setSelectedIds(prev => {
      const next = new Map(prev)
      if (checked) next.set(item.id, Symbol())
      else next.delete(item.id)
      return next
    })

  const total = searchQ.data?.total ?? 0
  const items = searchQ.isPlaceholderData ? [] : searchQ.data?.items ?? []
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  // /api/search 现已下发 per-item 的 has_answer / has_analysis（B2 已修），结果卡正常展示
  // 答案/解析徽章；此判断仅作防御性兜底——若后端某次未下发，则不展示徽章（绝不猜成「无答案」）。
  const answerStatusAvailable = items.some((i) => i.has_answer !== undefined || i.answer != null)

  return (
    <Box sx={{ maxWidth: 1440, mx: 'auto' }}>
      <Typography className="qb-page-title" variant="h5" component="h1" sx={{ mb: 2 }}>找题</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
        <SubjectField subject={filters.subject} onChange={subject => {
          setFilters(f => ({ ...f, subject }))
          setPage(1)
        }} />
        <TextField
          size="small"
          label="关键词"
          placeholder="搜索题干关键词"
          value={keywordInput}
          onChange={(e) => setKeywordInput(e.target.value)}
          sx={{ minWidth: 0, flex: 1 }}
        />
        {/* T24b：窄屏（<1200px）下筛选栏收进抽屉，用此按钮开合（规范 §2.8）。 */}
        {narrow && (
          <Button
            variant="outlined"
            startIcon={<FilterListIcon />}
            onClick={() => setFiltersOpen(true)}
            data-testid="open-filters"
            aria-expanded={filtersOpen}
            aria-controls="search-filters-drawer"
          >
            筛选
          </Button>
        )}
      </Stack>

      <CoverageBanner
        coverage={coverageQ.data ?? facetsQ.data?.coverage}
        dismissed={coverageDismissed}
        onDismiss={() => setCoverageDismissed(true)}
      />

      <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start' }}>
        {/* T24b：宽屏（≥1200px）筛选栏内联常驻；窄屏收进抽屉（见文件末尾），结果区独占整宽。 */}
        {!narrow && (
          <FilterSidebar
            facets={facetsQ.data}
            loading={facetsQ.isLoading}
            filters={filters}
            onChange={(patch) => {
              setFilters((f) => ({ ...f, ...patch }))
              setPage(1)
            }}
            strictKp={strictKp}
            onStrictKpChange={setStrictKp}
            onReset={clearAll}
          />
        )}

        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Stack direction="row" alignItems="center" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
            <Typography variant="body2" color="text.secondary">
              {searchQ.isPlaceholderData ? '正在更新题目…' : <>共 <strong>{total.toLocaleString('zh-CN')}</strong> 题</>}
            </Typography>
            {(Object.keys(filterLabels) as (keyof typeof filterLabels)[]).filter(key => filters[key]).map(key =>
              <Chip key={key} size="small" label={typeof filters[key] === 'string' ? filterLabels[key] + ' · ' + filters[key] : filterLabels[key]}
                onDelete={() => { setFilters(f => ({ ...f, [key]: undefined })); setPage(1) }} />)}
            {strictKp && <Chip size="small" label="仅已确认知识点" onDelete={() => setStrictKp(false)} />}
            {(hasActiveFilters || strictKp) && <Button size="small" onClick={clearAll}>清除全部条件</Button>}
            {/* 后台刷新（已有数据、`isFetching`）用行内小 spinner；首屏加载改由下方 LoadingState 表达。 */}
            {searchQ.isFetching && !searchQ.isLoading && <CircularProgress size={16} />}
          </Stack>

          <GradeGapNotice
            gap={searchQ.data?.grade_gap}
            filters={filters}
            pending={searchQ.isFetching || searchQ.isPlaceholderData || searchQ.isError}
            onChange={(patch) => {
              setFilters((f) => ({ ...f, ...patch }))
              setPage(1)
            }}
          />

          {!answerStatusAvailable && items.length > 0 && (
            <Alert severity="info" sx={{ mb: 1, py: 0.25 }}>
              答案/解析信息暂不可用，结果卡暂不显示相关标记。
              {isDebugMode() && <>未能从 <code>/api/search</code> 获取 <code>has_answer / has_analysis</code> 标志。</>}
              可用左侧「仅看有答案 / 仅看有解析」按内容筛选。
            </Alert>
          )}

          {searchQ.isError && (
            <Box sx={{ mb: 2 }}>
              <ErrorState
                error={searchQ.error}
                title="检索失败"
                description="请确认后端服务已启动，或稍后重试。"
                onRetry={() => searchQ.refetch()}
              />
            </Box>
          )}

          {/* T26（规范 §3.2 七态 / §4.2 强制复用四态组件）：首屏加载（`isLoading` 且尚无数据）
              用统一的 <LoadingState />，不再只显示一个裸的行内 spinner。
              后台刷新（已有数据、`isFetching`）仍用上方行内小 spinner，避免结果区整块闪空。 */}
          {searchQ.isLoading && <LoadingState label="正在检索题库…" />}

          {!searchQ.isLoading && !searchQ.isPlaceholderData && items.length === 0 && !searchQ.isError && (
            <EmptyState
              title="没有匹配的题目"
              description="试试调整关键词，或清除筛选条件。"
              actionLabel={hasActiveFilters || strictKp ? '清除筛选' : undefined}
              onAction={clearAll}
            />
          )}

          <Box className={items.length ? 'qb-surface' : undefined} ref={results}
            onFocusCapture={e => {
              recentCheckbox.current = e.target.closest('.MuiCard-root')?.querySelector<HTMLInputElement>('input[type=checkbox]') ?? null
            }}>
            <AnimatedList scope={JSON.stringify(queryParams)} stable={!searchQ.isLoading && !searchQ.isFetching && !searchQ.isError && !searchQ.isPlaceholderData}
              ids={items.map(item => item.id)} testId="search-results-motion">
            {items.map((item) => (
              <QuestionCard
                key={item.id}
                item={item}
                onAdd={item => startAdd([item.id])}
                addDisabledReason={addDenied}
                onDetail={(it) => navigate(`/question/${it.id}`)}
                onAnnotate={(it) => setAnnotateTarget(it)}
                annotateDisabledReason={annotateDenied}
                selectable
                selected={selectedIds.has(item.id)}
                selectionShortcut={selectedIds.has(item.id) ? <SearchActionShortcut target={uncertain ? viewButton : selectionButton} /> : undefined}
                receiptShortcut={feedback && feedback.kind !== 'error' && feedback.singleId === item.id
                  ? <SearchActionShortcut receipt target={viewButton} /> : undefined}
                onSelectChange={toggleSelect}
                adding={submitting || uncertain}
              />
            ))}

            </AnimatedList>
          </Box>

          {pageCount > 1 && (
            <Stack alignItems="center" sx={{ mt: 2 }}>
              <Pagination page={page} count={pageCount} onChange={(_e, p) => setPage(p)} color="primary" />
            </Stack>
          )}
          <SearchSelectionBar count={selectedIds.size} sectionSelected={targetSectionId !== null}
            submitting={submitting} feedback={feedback} denied={addDenied}
            selectionButton={selectionButton} viewButton={viewButton}
            onAdd={() => startAdd([...selectedIds.keys()])} onClear={() => setSelectedIds(new Map())}
            onDismiss={() => { request.current = null; setFeedback(null) }} onView={viewPaper}
            onActionFocus={element => { focusedAction.current = element }} />
        </Box>
      </Box>

      <DifficultyDialog
        target={annotateTarget}
        onClose={() => setAnnotateTarget(null)}
        onDone={() => {
          qc.invalidateQueries({ queryKey: qk.searchRoot() })
          qc.invalidateQueries({ queryKey: qk.facetsRoot() })
        }}
      />

      {pendingAddIds.length > 0 && <PickPaperDialog
        open
        subject={filters.subject}
        onClose={() => setPendingAddIds([])}
        onPick={(paperId) => {
          usePaperStore.setState({ currentPaperId: paperId, targetSectionId: null })
          setPendingAddIds([])
          void submit(paperId, pendingAddIds, null)
        }}
      />}

      {/* T24b：窄屏（<1200px）筛选栏折叠为左侧抽屉（规范 §2.8）。默认关闭，由顶部「筛选」按钮打开；
          筛选变更即时生效（不自动关闭，方便连续多选）。 */}
      {narrow && (
        <Drawer
          anchor="left"
          open={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          PaperProps={{ role: 'dialog', 'aria-labelledby': 'search-filters-drawer-title' }}
        >
          <Box id="search-filters-drawer" sx={{ width: 300, p: 1.5, height: '100%', overflow: 'auto' }}>
            {/* ⚠️ 固定顶栏（AppBar）的 zIndex 比 Drawer 高（项目刻意设置），会遮住抽屉顶部；
                按 MUI 惯例放一个 Toolbar 占位（见规范 §2.7）。 */}
            <Toolbar variant="dense" />
            <Stack direction="row" alignItems="center" sx={{ mb: 1 }}>
              <Typography id="search-filters-drawer-title" className="qb-section-title" variant="h6" component="h2" sx={{ flex: 1 }}>
                筛选条件
              </Typography>
              <Button size="small" onClick={() => setFiltersOpen(false)}>关闭</Button>
            </Stack>
            <FilterSidebar
              facets={facetsQ.data}
              loading={facetsQ.isLoading}
              filters={filters}
              onChange={(patch) => {
                setFilters((f) => ({ ...f, ...patch }))
                setPage(1)
              }}
              strictKp={strictKp}
              onStrictKpChange={setStrictKp}
              onReset={clearAll}
            />
          </Box>
        </Drawer>
      )}
    </Box>
  )
}
