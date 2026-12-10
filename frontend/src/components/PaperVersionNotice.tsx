import { useState } from 'react'
import { Alert, Button } from '@mui/material'
import { GLOSSARY, describeSnapshotStale } from '../lib/glossary'
import type { Paper } from '../api/types'
import { ConfirmDialog } from './ConfirmDialog'

export function PaperVersionNotice({ paper, canEdit, pending, onAdopt }: {
  paper: Paper
  canEdit: boolean
  pending?: boolean
  onAdopt: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const count = paper.items.filter(item => item.stale).length
  if (count === 0) return null
  return <>
    <Alert severity="info" sx={{ mb: 1 }} action={
      <Button size="small" color="inherit" disabled={!canEdit || pending} onClick={() => setConfirming(true)}>{GLOSSARY.lockedSnapshotAction}</Button>
    }>
      {describeSnapshotStale(count)}{!canEdit && '采用新版需要编辑权限。'}
    </Alert>
    <ConfirmDialog open={confirming && canEdit} title={GLOSSARY.lockedSnapshotAction} confirmText="确认采用"
      onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); if (canEdit && !pending) onAdopt() }}>
      《{paper.title}》有 {count} 题版本落后。采用后将按题库当前版本重建本卷可匹配题目的内容和答案，题序、分组和分值保留。请重新核对试卷并预览。
    </ConfirmDialog>
  </>
}
