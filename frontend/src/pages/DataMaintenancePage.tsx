/** 数据维护父页：只挂载当前路由，低频业务延迟加载时保留分类与标题。 */
import { Suspense } from 'react'
import { Box, Tab, Tabs, Typography } from '@mui/material'
import { Outlet, useLocation } from 'react-router-dom'
import { useAppNavigate } from '../hooks/useAppNavigate'
import ErrorBoundary from '../components/ErrorBoundary'
import LoadingState from '../components/LoadingState'

const categories = [
  { path: 'knowledge', title: '知识点复核', action: '核对题干提及' },
  { path: 'formula-review', title: '公式复核', action: '对照来源原图' },
  { path: 'sources', title: '来源文件', action: '查原卷与补录' },
  { path: 'stats', title: '题库统计', action: '查看题目覆盖' },
]
export default function DataMaintenancePage() {
  const location = useLocation()
  const navigate = useAppNavigate()
  const current = categories.find(category => location.pathname === '/manage/' + category.path) ?? categories[0]
  return <Box>
    <Typography className="qb-page-title" component="h1" sx={{ mb: 2 }}>数据维护</Typography>
    <Tabs sx={{ borderBottom: '1px solid', borderColor: 'divider',
      '& .MuiTabs-flexContainer': { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: { xs: 0, sm: 1 } },
      '& .MuiTab-root': { minWidth: 0, px: { xs: .25, sm: 1.5 }, alignItems: { sm: 'flex-start' } } }} aria-label="数据维护分类" value={current.path}
      onChange={(_event, path: string) => navigate('/manage/' + path + location.search, { state: location.state })}>
      {categories.map(category => <Tab key={category.path} value={category.path} aria-label={category.title} label={<>
          <Typography component="span" variant="body2" fontWeight={650}>{category.title}</Typography>
          <Typography component="span" variant="caption" color="text.secondary" sx={{ display: { xs: 'none', sm: 'block' } }}>{category.action}</Typography>
        </>}
        id={'maintenance-tab-' + category.path} aria-controls={'maintenance-panel-' + category.path} />)}
    </Tabs>
    <Box role="tabpanel" id={'maintenance-panel-' + current.path}
      aria-labelledby={'maintenance-tab-' + current.path} sx={{ mt: 2 }}>
      <ErrorBoundary resetKeys={[location.pathname]}>
        <Suspense fallback={<Box><Typography component="h2" className="qb-section-title">{current.title}</Typography><LoadingState label="页面加载中…" /></Box>}>
          <Outlet />
        </Suspense>
      </ErrorBoundary>
    </Box>
  </Box>
}
