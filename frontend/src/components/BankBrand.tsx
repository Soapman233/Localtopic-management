import { Stack, Box, Typography } from '@mui/material'
import AutoStoriesOutlined from '@mui/icons-material/AutoStoriesOutlined'

export function BankBrand({ compact = false }: { compact?: boolean }) {
  return <Stack direction="row" alignItems="center" spacing={1.25} aria-label="校本题库">
    <Box aria-hidden="true" sx={{ borderRadius: '9px', display: 'grid', placeItems: 'center', width: compact ? 28 : 38, height: compact ? 28 : 38, bgcolor: 'primary.dark', color: 'primary.contrastText' }}>
      <AutoStoriesOutlined sx={{ fontSize: compact ? 18 : 24 }} />
    </Box>
    <Typography component="span" noWrap sx={{ fontWeight: 700, letterSpacing: '.035em', fontSize: compact ? 16 : 21 }}>校本题库</Typography>
  </Stack>
}
