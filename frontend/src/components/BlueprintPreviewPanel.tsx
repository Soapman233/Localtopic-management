import { lazy, Suspense } from 'react'
import { Box, Button, Divider, Link, Paper, Stack, Typography } from '@mui/material'
import type { BlueprintPreview, SectionPreview } from '../api/blueprints'

const FormulaText = lazy(() => import('./KatexFormula').then(module => ({ default: module.FormulaText })))

function Excerpt({ item }: { item: SectionPreview['items'][number] }) {
  // 旧服务按字符截断，摘要末尾可能只保留了半个公式标记。
  const text = item.excerpt.replace(/⟦(?:F\d*)?$/, '')
  if (!/⟦F\d+⟧/.test(text)) return <>{text || '题干摘要为空，请打开题目核对。'}</>
  return <Suspense fallback="正在显示公式…">
    <FormulaText text={text} formulas={item.excerpt_formulas} promptOnError />
  </Suspense>
}

export function BlueprintPreviewPanel({ preview, canCreate, busy, onCreate, onShuffle }: {
  preview: BlueprintPreview
  canCreate: boolean
  busy: boolean
  onCreate: () => void
  onShuffle: () => void
}) {
  return <Paper component="section" className="qb-surface" variant="outlined" aria-labelledby="selection-title" sx={{ p: { xs: 2, md: 3 } }}>
    <Stack spacing={2}>
      <Box>
        <Typography id="selection-title" component="h2" className="qb-section-title" variant="h6">拟选题目</Typography>
        <Typography variant="body2" role="status" color={preview.ready ? 'text.secondary' : 'warning.main'}>
          已选 {preview.selected_count} / {preview.requested_count} 题 · 要求总分 {preview.total_score} 分 · {preview.ready ? '配额已满足' : '还缺 ' + (preview.requested_count - preview.selected_count) + ' 题'}
        </Typography>
      </Box>
      <Typography variant="body2" color="text.secondary">候选数按题型与答案收录条件统计。生成试卷时会检查内容和来源。</Typography>
      {preview.sections.map(s => <Box key={s.qtype}>
        <Divider sx={{ mb: 2 }} />
        <Typography component="h3" className="qb-panel-title" variant="subtitle1">{s.qtype}</Typography>
        <Typography variant="body2" color="text.secondary">需 {s.count} 题 · 候选 {s.candidate_count} 题 · 选中 {s.selected_count} 题 · 缺 {s.shortage} 题</Typography>
        {s.items.length > 0 && <Box component="ul" sx={{ listStyle: 'none', pl: 0, my: 1 }}>
          {s.items.map(item => <Box component="li" key={item.question_id} sx={{ py: 1, overflowWrap: 'anywhere' }}>
            <Typography variant="body2"><Excerpt item={item} /></Typography>
            <Link href={'#/question/' + item.question_id} target="_blank" rel="noopener" variant="caption" aria-label={'新窗口核对题 ' + item.question_id + ' 与来源'}>
              题 #{item.question_id} · 第 {item.version} 版 · {item.source_name || '来源待补充'}
            </Link>
          </Box>)}
        </Box>}
      </Box>)}
      <Divider />
      {!preview.ready && <Typography variant="body2">请减少缺题行的题数，或调整题型与答案条件后重新预览。</Typography>}
      {!canCreate && <Typography variant="body2">当前账号可预览配题。生成试卷需要编辑权限。</Typography>}
      <Stack direction="row" gap={1} flexWrap="wrap">
        <Button variant="contained" disabled={!preview.ready || !canCreate || busy} onClick={onCreate}>{busy ? '正在生成…' : '确认生成试卷'}</Button>
        <Button disabled={busy} onClick={onShuffle}>换一组</Button>
      </Stack>
    </Stack>
  </Paper>
}
