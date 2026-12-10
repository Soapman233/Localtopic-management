import { lazy, Suspense, useState } from 'react'
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import ArrowForward from '@mui/icons-material/ArrowForward'
import ArrowOutward from '@mui/icons-material/ArrowOutward'
import ArticleOutlined from '@mui/icons-material/ArticleOutlined'
import CalendarTodayOutlined from '@mui/icons-material/CalendarTodayOutlined'
import Search from '@mui/icons-material/Search'
import { builderPathForPaper } from '../app/routeMetadata'
import { listPapers } from '../api/papers'
import { getFacets } from '../api/search'
import { qk } from '../api/queryKeys'
import type { Paper } from '../api/types'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'
import { EmptyState } from '../components/EmptyState'
import { usePaperStore } from '../store/paperStore'
import { usePaperLibraryStore } from '../store/paperLibraryStore'
import { useAuth } from '../app/auth/AuthProvider'
import { roleCan } from '../lib/permissions'
import teachingDesk from '../assets/teaching-desk.webp'
import './workbench.css'

const NewManualPaperDialog = lazy(() => import('../components/NewManualPaperDialog'))

function PaperRow({ paper, current, onOpen }: {
  paper: Paper
  current: boolean
  onOpen: (id: number, preview?: boolean) => void
}) {
  const details = [
    current && '上次打开', paper.subject,
    !!paper.section_count && paper.section_count + ' 大题',
    (paper.item_count ?? 0) + ' 题',
    paper.unscored_count ? paper.unscored_count + ' 题待设分' : (paper.total_score ?? 0) + ' 分',
    !!paper.stale_count && paper.stale_count + ' 题有更新',
  ].filter(Boolean)
  return <li className="wb-paper-row">
    <span className="wb-file-icon" aria-hidden="true"><ArticleOutlined /></span>
    <Box sx={{ minWidth: 0 }}>
      <Typography component="h3" className="qb-panel-title" variant="subtitle1" sx={{ overflowWrap: 'anywhere' }}>
        <button className="wb-paper-title" aria-label={'继续编辑 ' + paper.title} onClick={() => onOpen(paper.id)}>{paper.title}</button>
      </Typography>
      <Typography variant="body2" color="text.secondary">{details.join(' · ')}</Typography>
    </Box>
    <Button size="small" color="inherit" endIcon={<ArrowOutward />} aria-label={'预览试卷 ' + paper.title} onClick={() => onOpen(paper.id, true)}>预览</Button>
  </li>
}

export default function WorkbenchPage() {
  const canCreate = roleCan(useAuth().role, 'paper.edit')
  const [manualSubject, setManualSubject] = useState<string | null>(null)
  const papers = useQuery({ queryKey: qk.papers(), queryFn: () => listPapers() })
  const facets = useQuery({ queryKey: qk.facets({}), queryFn: () => getFacets({}) })
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { currentPaperId, setCurrentPaperId, setTargetSectionId } = usePaperStore()
  const openLibrary = usePaperLibraryStore(s => s.openPaperLibrary)
  const list = papers.data ?? []
  const current = list.find(p => p.id === currentPaperId)
  const recent = (current ? [current, ...list.filter(p => p.id !== current.id)] : list).slice(0, 5)
  const subject = params.get('subject')?.trim() || ''
  const subjects = facets.data?.dimensions?.subject?.items ?? []
  const scope = subject ? '?' + new URLSearchParams({ subject }) : ''
  const coverage = facets.data?.coverage
  const empty = coverage?.questions_total === 0
  const date = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date())

  function openPaper(id: number, preview = false) {
    setCurrentPaperId(id)
    setTargetSectionId(null)
    navigate(preview ? '/export?paper_id=' + id : builderPathForPaper(list.find(p => p.id === id)?.subject))
  }

  return <div className="wb-page">
    <header className="wb-heading">
      <Typography className="qb-page-title" component="h1" variant="h4">命题工作区</Typography>
      <Typography variant="body2" color="text.secondary" className="wb-date"><CalendarTodayOutlined fontSize="inherit" />{date}</Typography>
    </header>

    <section className="wb-hero" aria-labelledby="wb-start">
      <div className="wb-hero-copy">
        <Typography id="wb-start" component="h2" variant="h4">{empty ? '接入第一份原卷' : '开始一份新试卷'}</Typography>
        <Typography variant="body1" color="text.secondary">{empty
          ? '从教学原卷中提取题目，建立自己的校本题库。'
          : '按题型、题量与分值拟卷，也可以从题库中逐题挑选。'}</Typography>
        {facets.isError && <ErrorState title="学科范围加载失败" error={facets.error} onRetry={() => facets.refetch()} />}
        {empty ? <Button variant="contained" endIcon={<ArrowForward />} component={Link} to="/manage/sources?guide=1">查看接入步骤</Button> : <>
          <TextField label="命题学科" select size="small" value={subject} disabled={facets.isPending}
            SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}
            sx={{ bgcolor: 'background.paper', borderRadius: 1, minWidth: 172, maxWidth: '100%' }}
            onChange={e => {
              const next = new URLSearchParams(params)
              if (e.target.value) next.set('subject', e.target.value)
              else next.delete('subject')
              setParams(next)
            }}>
            <MenuItem value="">全部学科</MenuItem>
            {subject && !subjects.some(s => s.key === subject) && <MenuItem value={subject} disabled>{subject}（当前无候选）</MenuItem>}
            {subjects.map(s => <MenuItem key={s.key} value={s.key}>{s.key} · {s.count} 题</MenuItem>)}
          </TextField>
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button component={Link} to={'/blueprint' + scope} variant="contained" endIcon={<ArrowForward />}>按题型组卷</Button>
            {canCreate
              ? <Button variant="outlined" color="inherit" startIcon={<Search />} onClick={() => setManualSubject(subject)}>手动找题</Button>
              : <Button component={Link} to={'/search' + scope} variant="outlined" color="inherit" startIcon={<Search />}>只读浏览题库</Button>}
          </Stack>
        </>}
      </div>
      <div className="wb-illustration" aria-hidden="true"><img className="qb-brand-art" src={teachingDesk} width="840" height="560" alt="" /></div>
    </section>

    {canCreate && manualSubject !== null && <Suspense fallback={<LoadingState dense label="正在打开新卷…" />}>
      <NewManualPaperDialog subject={manualSubject} onClose={() => setManualSubject(null)} />
    </Suspense>}
    <div className="wb-lower">
      <section className="wb-recent" aria-labelledby="recent-papers">
        <header className="wb-section-head">
          <Typography id="recent-papers" component="h2" className="qb-section-title" variant="h6">近期试卷</Typography>
          <Button color="inherit" size="small" endIcon={<ArrowForward />} onClick={openLibrary}>管理全部试卷</Button>
        </header>
        {papers.isPending ? <LoadingState label="正在读取试卷…" /> : papers.isError
          ? <ErrorState title="试卷列表加载失败" error={papers.error} onRetry={() => papers.refetch()} />
          : recent.length ? <ul className="wb-paper-list">{recent.map(p =>
            <PaperRow key={p.id} paper={p} current={p.id === currentPaperId} onOpen={openPaper} />)}</ul>
          : <EmptyState dense title="还没有试卷" description="创建试卷后，可以在这里按卷名继续编辑。"/>}
      </section>
      {coverage && <aside className="wb-inventory qb-surface" aria-labelledby="wb-stock">
        <header className="wb-section-head">
          <Typography id="wb-stock" component="h2" className="qb-section-title" variant="h6">题库概览</Typography>
          <Button color="inherit" size="small" component={Link} to="/manage/stats" aria-label="查看题库统计" endIcon={<ArrowOutward />}>统计</Button>
        </header>
        <dl className="wb-stock-list">
          <div><dt>收录题目</dt><dd>{coverage.questions_total.toLocaleString('zh-CN')}<small>题</small></dd></div>
          <div><dt>原卷来源</dt><dd>{coverage.source_files_total.toLocaleString('zh-CN')}<small>份</small></dd></div>
        </dl>
      </aside>}
    </div>
  </div>
}
