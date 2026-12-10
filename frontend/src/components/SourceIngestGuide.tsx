import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Accordion, AccordionSummary, AccordionDetails, Alert, Box, Button, Typography } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { IS_ONLINE } from '../lib/deployMode'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'
import { qk } from '../api/queryKeys'
import type { HealthData } from '../api/types'
import { usePermission } from '../hooks/usePermission'
import { SourceUpload } from './SourceUpload'

const ingest = 'python -m bank.ingest "./原卷" --db "./我的题库/bank.db" --work-dir "./我的题库/来源"'
const launch = '$env:QB_DB_PATH = (Resolve-Path "./我的题库/bank.db").Path\npython -m webui'

export function SourceIngestGuide({ onOpen }: { onOpen: (id: number) => void }) {
  const [params, setParams] = useSearchParams()
  const [feedback, setFeedback] = useState('')
  const [targetChanged, setTargetChanged] = useState(false)
  const expanded = params.get('guide') === '1'
  const canEdit = usePermission('source.edit')
  const health = useQuery({
    queryKey: qk.health(),
    queryFn: () => api.get<HealthData>('/api/health'),
    enabled: expanded && !IS_ONLINE,
    refetchOnMount: 'always',
  })
  const online = IS_ONLINE || health.data?.edition === 'online'
  const change = (_: unknown, open: boolean) => {
    const next = new URLSearchParams(params)
    if (open) next.set('guide', '1')
    else next.delete('guide')
    setParams(next, { replace: true })
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ingest)
      setFeedback('已复制建库命令')
    } catch {
      setFeedback('请选择下方命令文本并复制。')
    }
  }
  return (
    <Accordion className="qb-surface" expanded={expanded} onChange={change} disableGutters elevation={0}
      sx={{ my: 2, '&:before': { display: 'none' } }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />} id="source-guide-title" aria-controls="source-guide-content">
        <Typography component="span" className="qb-panel-title">怎样加入原卷</Typography>
      </AccordionSummary>
      <AccordionDetails>
        {targetChanged && <Alert severity="warning" onClose={() => setTargetChanged(false)} sx={{ mb: 1 }}>
          当前题库已切换，请重新选择原卷并核对目标题库。
        </Alert>}
        {online || !canEdit ? <Typography sx={{ mb: 1 }}>请将原卷交给题库管理员，由管理员在服务器上批量接入。</Typography>
          : health.data?.edition === 'local' && health.data.db
            ? <SourceUpload key={health.data.db} database={health.data.db} onOpen={onOpen} refreshTarget={() => {
              setTargetChanged(true)
              void health.refetch()
            }} />
            : <Typography role="status">{health.isError ? <Button onClick={() => health.refetch()}>重新读取当前题库</Button> : '正在读取当前题库…'}</Typography>}
        <details><summary>批量导入与命令行步骤</summary>
        <Box component="ol" sx={{ pl: 2.5, m: 0, '& li + li': { mt: 1.5 },
          '& pre': { m: 0, my: 1, p: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', bgcolor: 'action.hover' } }}>
          <li>将 Word 原卷（.docx）放入「原卷」目录。在项目根目录打开 PowerShell。</li>
          <li>创建或补充自己的题库。命令写入「我的题库」；要补充已有私有库，使用那份库的路径和来源工作目录。
            <pre>{ingest}</pre><Button size="small" variant="outlined" onClick={copy}>复制建库命令</Button>
            <Typography component="span" role="status" variant="body2" sx={{ ml: 1 }}>{feedback}</Typography>
          </li>
          <li>查看终端逐份列出的来源和新增题数。修好失败文件后可重跑同一命令。请一起保留数据库和「来源」目录，核对公式和图片时需要原卷。</li>
          <li>关闭先前的服务，在同一 PowerShell 中启动刚建好的题库。也可以在「系统设置 → 高级」填写数据库路径，保存并重启服务。
            <pre>{launch}</pre>
          </li>
        </Box>
        </details>
      </AccordionDetails>
    </Accordion>
  )
}
