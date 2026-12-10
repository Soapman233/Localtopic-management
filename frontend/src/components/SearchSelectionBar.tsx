import { Box, Button, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline'
import CloseIcon from '@mui/icons-material/Close'
import type { RefObject } from 'react'

export type AddFeedback =
  | { kind: 'success'; id: number; title: string; subject?: string | null; count: number; singleId?: number }
  | { kind: 'uncertain'; id: number; singleId?: number; read: 'idle' | 'loading' | 'failed' }
  | { kind: 'error'; message: string }

interface Props {
  count: number
  sectionSelected: boolean
  submitting: boolean
  feedback: AddFeedback | null
  denied?: string
  selectionButton: RefObject<HTMLButtonElement>
  viewButton: RefObject<HTMLButtonElement>
  onAdd: () => void
  onClear: () => void
  onView: () => void
  onDismiss: () => void
  onActionFocus: (element: HTMLElement) => void
}

/** 就近保留一个可跳过的 Tab 停靠点，从当前题直达视口中的操作。 */
export function SearchActionShortcut({ receipt, target }: { receipt?: boolean; target: RefObject<HTMLButtonElement> }) {
  return <Button size="small" variant="contained" onClick={() => target.current?.focus({ preventScroll: true })}
    sx={{ position: 'absolute', zIndex: 1, ...(receipt ? { right: 16 } : { left: 16 }),
      '&:not(:focus-visible)': { clipPath: 'inset(50%)', pointerEvents: 'none' } }}>
    {receipt ? '前往加题回执' : '前往选题操作'}
  </Button>
}

/** 在结果列底部保留自身高度，深滚时贴近视口，滚至页末时让出分页。 */
export function SearchSelectionBar({
  count, sectionSelected, submitting, feedback, denied, onAdd, onClear, onView, onDismiss, onActionFocus,
  selectionButton, viewButton,
}: Props) {
  if (!count && !submitting && !feedback) return null
  const uncertain = feedback?.kind === 'uncertain'
  const reading = uncertain && feedback.read === 'loading'
  const readFailed = uncertain && feedback.read === 'failed'
  const batch = <Button ref={denied ? undefined : selectionButton} size="small" variant="contained" data-testid="add-selected"
    disabled={!!denied} aria-disabled={submitting || undefined} onClick={onAdd}>
    加入所选（{count}）
  </Button>
  return (
    <Box component="section" aria-label="选题操作" data-testid="search-selection-motion"
      onFocusCapture={event => onActionFocus(event.target)}
      sx={{
        position: 'sticky', bottom: 'max(8px, env(safe-area-inset-bottom))', zIndex: 2, mt: 1,
        p: 1.25, bgcolor: 'background.paper', border: 1, borderColor: 'divider',
        borderRadius: 'var(--qb-surface-radius)', boxShadow: 2,
        '@media (prefers-reduced-motion: no-preference)': {
          animation: 'qb-route-in var(--qb-motion-fast) var(--qb-route-ease)',
        },
      }}>
      {count > 0 && <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1}>
        <Typography role="status" variant="body2" sx={{ flex: '1 1 auto' }}>
          已勾选 {count} 题{sectionSelected && '（目标大题已选）'}
        </Typography>
        {!uncertain && <>
          {denied ? <Tooltip title={denied}><span>{batch}</span></Tooltip> : batch}
          <Button ref={denied ? selectionButton : undefined} size="small" onClick={onClear}>清空</Button>
        </>}
      </Stack>}
      {submitting && <Typography role="status" variant="body2" sx={{ mt: count ? 1 : 0 }}>
        正在加入试卷…
      </Typography>}
      {feedback && <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1}
        sx={count ? { mt: 1, pt: 1, borderTop: 1, borderColor: 'divider' } : undefined}>
        <Stack direction="row" gap={0.75} alignItems="flex-start" sx={{ minWidth: 0, flex: '1 1 210px' }}>
          {feedback.kind === 'success' && <CheckCircleOutlineIcon color="success" fontSize="small" />}
          <Typography role={feedback.kind === 'error' ? 'alert' : 'status'} variant="body2"
            color={feedback.kind === 'error' ? 'error.main' : 'text.primary'}
            sx={{ overflowWrap: 'anywhere', maxHeight: '20vh', overflowY: 'auto' }}>
            {feedback.kind === 'success' && `已将 ${feedback.count} 道题加入《${feedback.title}》`}
            {feedback.kind === 'error' && feedback.message}
            {uncertain && '未能确认是否已加入，请先查看目标试卷，核对后再决定是否加入。'}
            {readFailed && ' 暂时无法读取目标试卷。'}
          </Typography>
        </Stack>
        <Stack direction="row" alignItems="center" spacing={0.5} sx={{ ml: 'auto' }}>
          {feedback.kind !== 'error' && <Button ref={viewButton} size="small" variant={uncertain ? 'contained' : 'outlined'}
            aria-disabled={reading || undefined} onClick={onView} data-testid="go-to-paper">
            {reading ? '正在读取…' : readFailed ? '重新读取试卷' : '查看试卷'}
          </Button>}
          <IconButton size="small" aria-label="关闭反馈" onClick={onDismiss}><CloseIcon fontSize="small" /></IconButton>
        </Stack>
      </Stack>}
    </Box>
  )
}
