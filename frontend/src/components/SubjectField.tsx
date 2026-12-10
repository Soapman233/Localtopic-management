import { MenuItem, TextField } from '@mui/material'
import { useFacetsQuery } from '../hooks/useSearch'

/** 从全库分面读取真实学科，切换学科时始终能选回全库。 */
export function SubjectField({ subject, onChange, disabled }: {
  subject?: string
  onChange: (subject?: string) => void
  disabled?: boolean
}) {
  const facets = useFacetsQuery({})
  const choices = facets.data?.dimensions?.subject?.items ?? []
  return <TextField select size="small" label="学科" disabled={disabled}
    value={subject ?? ''} onChange={event => onChange(event.target.value || undefined)}
    SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}
    error={facets.isError} helperText={facets.isError ? '学科列表读取失败' : undefined}
    sx={{ minWidth: 148, maxWidth: '100%' }}>
    <MenuItem value="">全部学科</MenuItem>
    {subject && !choices.some(choice => choice.key === subject) &&
      <MenuItem value={subject} disabled>{subject}</MenuItem>}
    {choices.map(choice => <MenuItem value={choice.key} key={choice.key}>
      {choice.key}（{choice.count.toLocaleString('zh-CN')} 题）
    </MenuItem>)}
  </TextField>
}
