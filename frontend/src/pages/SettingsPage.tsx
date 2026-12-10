/** P9 系统设置页（PRD P1-9）。
 *
 * 覆盖需求：DB 路径、默认导出目录 / 模板、KaTeX 与界面偏好。
 * 读写 ``outputs/webui/settings.json``（``GET/PUT /api/settings``）。
 *
 * B4-5 重构（内容优先的工具型极简）：
 * - 拆为两个 Tab：**外观 / 高级**，默认「外观」；
 * - 「外观」展示深色模式、主色（预设 + 自定义）与默认模板；
 * - 「高级」展示数据库位置、导出目录、公式渲染配置，**默认只读**；显式「编辑高级设置」后才可改；
 * - **保存按 Tab 分离**：外观只提交 `theme` / `default_template`，高级只提交**被修改的**字段；
 * - 删除「联调 / 副本」教师文案，保留数据库改动的**重启与路径有效性**提醒；
 * - **不静默迁移**用户已保存的主色（沿用其现值，仅在用户主动选择时改变）。
 *
 * ⚠️ 风险边界：只禁用输入不足以防止误提交——故保存范围由**代码显式限定**；
 * 「编辑高级设置」只是界面解锁，**不代表获得额外授权**，后端权限约束不变。
 */
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Box,
  Button,
  Divider,
  FormControlLabel,
  MenuItem,
  Paper,
  ScopedCssBaseline,
  Select,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material'
import { useMediaQuery } from '@mui/material'
import { usePermission } from '../hooks/usePermission'
import CheckIcon from '@mui/icons-material/Check'
import SaveIcon from '@mui/icons-material/Save'
import EditIcon from '@mui/icons-material/Edit'
import { getContrastRatio, ThemeProvider, useTheme } from '@mui/material/styles'
import { getSettings, updateSettings } from '../api/settings'
import { TEMPLATES } from '../api/types'
import type { SettingsData } from '../api/types'
import { ErrorState } from '../components/ErrorState'
import { LoadingState } from '../components/LoadingState'
import { qk } from '../api/queryKeys'
import { tokens, buildTheme } from '../theme'

interface FormState {
  db_path: string
  export_dir: string
  default_template: string
  katex_throw_on_error: boolean
  katex_strict: boolean
  theme_primary: string
  theme_dark: boolean
}

/**
 * 主色预设。**每一组都经过对比度门禁**（见 `tests/visual/contrast-pairs.json`）：
 * 白字压底色 ≥ 4.5:1，且作浅底文字（白卡片 / 页面底色）≥ 4.5:1。
 * 自定义主色仍允许输入，但保存前不强制校验（沿用历史行为，避免阻断老师）。
 */
const PRIMARY_PRESETS: { hex: string; label: string }[] = [
  { hex: '#2F63EA', label: '蓝' },
  { hex: '#0E7490', label: '青' },
  { hex: '#15803D', label: '绿' },
  { hex: '#7C3AED', label: '紫' },
  { hex: '#9A3412', label: '棕' },
]

/** 推荐主色（与 `tokens.primary` 同源，避免两处字面量漂移）。 */
const RECOMMENDED_PRIMARY = tokens.primary

/**
 * 主色**原色**的最小对比度（UI 评审 F2 定义的三处关键组合，浅色基准）：
 * 白字压主色 / 主色作文字压白卡片 / 压页面底色。
 *
 * P0/T02：`settings.json` 可能存着旧默认或用户自选的不达标主色（如 `#3370FF` 白字仅 4.28:1、
 * 压当前页面底色仍低于 4.5:1），必须**显式标注**——不能「看起来没问题」。
 * 格式非法时返回达标值（合法性由后端 `validate_settings` 兜底）。
 */
function minPrimaryContrast(hex: string): number {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return 21
  // 白卡片比页面底色亮，故「压白卡片」恒高于「压页面底色」，取后两者即可覆盖三种组合。
  return Math.min(getContrastRatio('#FFFFFF', hex), getContrastRatio(hex, tokens.bg))
}

function toForm(s: SettingsData): FormState {
  return {
    db_path: s.db_path ?? '',
    export_dir: s.export_dir ?? '',
    default_template: s.default_template ?? '考试',
    katex_throw_on_error: Boolean(s.katex?.throw_on_error),
    katex_strict: Boolean(s.katex?.strict),
    // P5-2：默认主色同步为文字安全值 #2F63EA（原 #3370FF 白字仅 4.28:1，未达 AA）。
    theme_primary: String(s.theme?.primary ?? RECOMMENDED_PRIMARY),
    theme_dark: Boolean(s.theme?.dark),
  }
}

/** P9 系统设置页。 */
export default function SettingsPage() {
  const qc = useQueryClient()
  const wide = useMediaQuery(useTheme().breakpoints.up('md'))
  const canEdit = usePermission('settings.edit')
  const settingsQ = useQuery({ queryKey: qk.settings(), queryFn: () => getSettings() })
  const [form, setForm] = useState<FormState | null>(null)
  const [tab, setTab] = useState<'appearance' | 'advanced'>('appearance')
  const [advancedEditing, setAdvancedEditing] = useState(false)
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  // 首次加载后回填表单。
  useEffect(() => {
    if (settingsQ.data && form === null) setForm(toForm(settingsQ.data))
  }, [settingsQ.data, form])

  /** 保存成功后统一回填并同步缓存。 */
  const onSaved = (res: SettingsData, text: string) => {
    setForm(toForm(res))
    setToast({ kind: 'success', text })
    qc.setQueryData(qk.settings(), res)
    qc.invalidateQueries({ queryKey: qk.settings() })
  }

  /** 外观保存：**只提交** theme 与 default_template，不含高级字段。 */
  const saveAppearanceMut = useMutation({
    mutationFn: (f: FormState) =>
      updateSettings({
        default_template: f.default_template,
        theme: { primary: f.theme_primary, dark: f.theme_dark },
      }),
    onSuccess: (res) => onSaved(res, '外观设置已保存'),
    onError: (err) => setToast({ kind: 'error', text: `保存失败：${(err as Error).message}` }),
  })

  /** 高级保存：**只提交被修改的**高级字段（diff 后 patch），不再全量 PUT。 */
  const saveAdvancedMut = useMutation({
    mutationFn: (patch: Partial<SettingsData>) => updateSettings(patch),
    onSuccess: (res) => {
      onSaved(res, '高级设置已保存')
      setAdvancedEditing(false)
    },
    onError: (err) => setToast({ kind: 'error', text: `保存失败：${(err as Error).message}` }),
  })

  if (settingsQ.isError) {
    return (
      <Box>
        <Typography className="qb-page-title" component="h1" sx={{ mb: 2 }}>系统设置</Typography>
        <ErrorState
          error={settingsQ.error}
          title="加载设置失败"
          onRetry={() => settingsQ.refetch()}
        />
      </Box>
    )
  }
  if (settingsQ.isLoading || form === null) {
    return (
      <Box>
        <Typography className="qb-page-title" component="h1" sx={{ mb: 2 }}>
          系统设置
        </Typography>
        <LoadingState label="正在加载设置…" />
      </Box>
    )
  }

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f))

  /** 计算高级字段的变更补丁（无变更返回空对象）。 */
  const buildAdvancedPatch = (): Partial<SettingsData> => {
    const saved = settingsQ.data
    const patch: Partial<SettingsData> = {}
    if (!saved) return patch
    if (form.db_path !== saved.db_path) patch.db_path = form.db_path
    if (form.export_dir !== saved.export_dir) patch.export_dir = form.export_dir
    const katexChanged =
      form.katex_throw_on_error !== Boolean(saved.katex?.throw_on_error) ||
      form.katex_strict !== Boolean(saved.katex?.strict)
    if (katexChanged) {
      patch.katex = { throw_on_error: form.katex_throw_on_error, strict: form.katex_strict }
    }
    return patch
  }

  const handleSaveAdvanced = () => {
    const patch = buildAdvancedPatch()
    if (Object.keys(patch).length === 0) {
      setToast({ kind: 'error', text: '没有检测到变更' })
      return
    }
    saveAdvancedMut.mutate(patch)
  }

  return (
    <Box sx={{ maxWidth: 1120 }}>
      <Typography className="qb-page-title" component="h1" sx={{ mb: 2 }}>
        系统设置
      </Typography>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '168px minmax(0, 1fr)' }, gap: { xs: 1, md: 3 } }}>
      <Tabs className="qb-surface" orientation={wide ? 'vertical' : 'horizontal'}
        aria-label="设置分类"
        value={tab}
        onChange={(_e, v: 'appearance' | 'advanced') => setTab(v)}
        sx={{ alignSelf: 'start' }}
      >
        <Tab value="appearance" label="外观" id="settings-tab-appearance" aria-controls="settings-panel-appearance" />
        <Tab value="advanced" label="高级" id="settings-tab-advanced" aria-controls="settings-panel-advanced" />
      </Tabs>
      <Box>

      {toast && (
        <Alert severity={toast.kind} sx={{ mb: 2 }} onClose={() => setToast(null)}>
          {toast.text}
        </Alert>
      )}

      {!canEdit && <Alert severity="info" sx={{ mb: 1 }}>当前账号可查看设置。修改设置需要管理员权限。</Alert>}
      {/* ── 外观 ─────────────────────────────────────────────── */}
      {tab === 'appearance' && (
        <Box role="tabpanel" id="settings-panel-appearance" aria-labelledby="settings-tab-appearance">
          <ThemeProvider theme={buildTheme({ primary: /^#[0-9a-f]{6}$/i.test(form.theme_primary) ? form.theme_primary : tokens.primary, dark: form.theme_dark })}>
            <ScopedCssBaseline className="qb-surface qb-surface-muted" aria-label="所选外观预览" sx={{ p: 2, mb: 2 }}>
              <Typography variant="caption" color="text.secondary">外观预览</Typography>
              <Typography component="p" className="qb-section-title" sx={{ color: 'primary.main' }}>{form.default_template} · {form.theme_dark ? '深色模式' : '浅色模式'}</Typography>
            </ScopedCssBaseline>
          </ThemeProvider>
          <Paper className="qb-surface" variant="outlined" sx={{ p: 2, mb: 2 }}>
            <Typography className="qb-section-title" component="h2" gutterBottom>
              界面与新卷偏好
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
              保存后立即生效（主色与深色模式全局应用）。
            </Typography>

            <Typography variant="caption" color="text.secondary">
              主色
            </Typography>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
              {PRIMARY_PRESETS.map((p) => {
                const active = form.theme_primary.toUpperCase() === p.hex.toUpperCase()
                return (
                  <Button
                    key={p.hex}
                    size="small"
                    variant="outlined"
                    onClick={() => set('theme_primary', p.hex)}
                    aria-pressed={active}
                    aria-label={`主色 ${p.label}`}
                    sx={{ minWidth: 0, gap: 0.75, px: 1, bgcolor: active ? 'var(--qb-select)' : undefined }}
                  >
                    <Box component="span" aria-hidden sx={{ width: 14, height: 14, borderRadius: '50%', bgcolor: p.hex }} />
                    {p.label}
                    {active && <CheckIcon sx={{ fontSize: 14 }} />}
                  </Button>
                )
              })}
              {/* T10：自定义主色入口。原实现是裸 `<input type="color">`——只有 `aria-label`、**无可见标签**，
                  且原生控件是 48×32、直角、比预设色块宽约一倍的「长条」，与 5 个预设按钮
                  （39×31、圆角 10）形状不一致，观感像渲染错误（UI 评审 F9）。此处保留取色能力，改为：
                  ① 复用 MUI `Button`（`small` + `outlined`）→ 圆角 / 高度 / 描边与预设**同形状**；
                  ② 补**可见标签**「自定义」，让老师看得出这是做什么的；
                  ③ 原生 `input[type=color]` 退化为按钮内的色块，尺寸写**带单位字符串**（避免被当 spacing 乘数）。 */}
              <Button
                component="label"
                size="small"
                variant="outlined"
                aria-label="自定义主色"
                sx={{ minWidth: 0, px: 1, gap: 0.5 }}
              >
                <Box
                  component="input"
                  type="color"
                  value={form.theme_primary}
                  onChange={(e) => set('theme_primary', e.target.value)}
                  sx={{
                    width: '20px',
                    height: '20px',
                    p: 0,
                    border: 'none',
                    borderRadius: `${tokens.radius}px`,
                    bgcolor: 'transparent',
                    cursor: 'pointer',
                  }}
                />
                自定义
              </Button>
              <TextField
                size="small"
                inputProps={{ 'aria-label': '主色十六进制值' }}
                value={form.theme_primary}
                onChange={(e) => set('theme_primary', e.target.value)}
                sx={{ width: 140 }}
              />
            </Stack>

            {/* P0/T02：对**当前值不达标**给出显式标注 + 一键切到推荐主色。
                不做静默迁移——只有用户点按钮才改选择；且改的是表单值，仍需「保存外观设置」才落盘。 */}
            {minPrimaryContrast(form.theme_primary) < 4.5 && (
              <Alert
                severity="warning"
                sx={{ mb: 1 }}
                action={
                  <Button
                    size="small"
                    color="inherit"
                    sx={{ whiteSpace: 'nowrap' }}
                    onClick={() => set('theme_primary', RECOMMENDED_PRIMARY)}
                  >
                    使用推荐主色
                  </Button>
                }
              >
                当前主色 <strong>{form.theme_primary}</strong> 未达 WCAG AA 4.5:1
                （最低 {minPrimaryContrast(form.theme_primary).toFixed(2)}:1）。
                保存后界面会自动收敛到达标渲染；若想保留稳定的原色观感，建议切换到推荐主色{' '}
                <strong>{RECOMMENDED_PRIMARY}</strong>。
              </Alert>
            )}

            <FormControlLabel
              control={<Switch checked={form.theme_dark} onChange={(e) => set('theme_dark', e.target.checked)} />}
              label="深色模式"
            />

            <Box sx={{ mt: 1 }}>
              <Typography variant="caption" color="text.secondary">
                默认模板
              </Typography>
              {/* T07：原写法 `display:block` 让 Select 撑满容器，而 MUI 的内层展示 div
                  （`.MuiSelect-select`）是 `box-sizing: content-box` + `width:100%`，
                  它的 14px 左内边距 + 32px 右内边距会**加在 100% 之外**，使控件实际比容器宽 46px。
                  当容器接近视口右缘时（`/settings` @1024 实测：容器右缘 983、控件右缘 1029）
                  整页横向溢出 5px（`scrollWidth 1029 > clientWidth 1024`）。
                  这里改用**受控宽度**（3 个模板选项不需要 700px 宽），控件不再越出容器。
                  ⚠️ 宽度必须写带单位字符串/数字常量，不能写成会被当作 spacing 乘数的裸数字。 */}
              <Select
                size="small"
                inputProps={{ 'aria-label': '默认模板' }}
                value={form.default_template}
                onChange={(e) => set('default_template', e.target.value)}
                sx={{ display: 'block', minWidth: 200, maxWidth: 240 }}
              >
                {TEMPLATES.map((t) => (
                  <MenuItem key={t} value={t}>
                    {t}
                  </MenuItem>
                ))}
              </Select>
              {/* P0-2：默认模板已被「新建试卷」消费（组卷页 / 检索页建卷时读取），不再是空配置。 */}
              <Typography variant="caption" color="text.secondary">
                新建试卷时默认套用的模板。
              </Typography>
            </Box>
          </Paper>

          <Stack direction="row" spacing={2} alignItems="center">
            <Button
              variant="contained"
              startIcon={<SaveIcon />}
              disabled={!canEdit || saveAppearanceMut.isPending}
              onClick={() => form && saveAppearanceMut.mutate(form)}
            >
              保存外观设置
            </Button>
            <Button
              onClick={() => settingsQ.data && setForm(toForm(settingsQ.data))}
              disabled={!canEdit || saveAppearanceMut.isPending}
            >
              重置为已保存值
            </Button>
          </Stack>
        </Box>
      )}

      {/* ── 高级 ─────────────────────────────────────────────── */}
      {tab === 'advanced' && (
        <Box role="tabpanel" id="settings-panel-advanced" aria-labelledby="settings-tab-advanced">
          <Alert severity="info" sx={{ mb: 2 }}>
            高级设置默认<strong>只读</strong>，避免误改；如需修改请点击「编辑高级设置」。
          </Alert>

          <Paper className="qb-surface" variant="outlined" sx={{ p: 2, mb: 2 }}>
            <Typography className="qb-section-title" component="h2" gutterBottom>
              数据库
            </Typography>
            <TextField
              label="数据库路径（bank.db）"
              size="small"
              fullWidth
              value={form.db_path}
              onChange={(e) => set('db_path', e.target.value)}
              InputProps={{ readOnly: !advancedEditing }}
            />
            <Alert severity="warning" sx={{ mt: 1 }}>
              修改数据库路径后需<strong>重启服务</strong>方可生效；指向不存在的库将无法检索 / 编辑。
            </Alert>
          </Paper>

          <Paper className="qb-surface" variant="outlined" sx={{ p: 2, mb: 2 }}>
            <Typography className="qb-section-title" component="h2" gutterBottom>
              导出目录
            </Typography>
            <TextField
              label="默认导出目录"
              size="small"
              fullWidth
              value={form.export_dir}
              onChange={(e) => set('export_dir', e.target.value)}
              InputProps={{ readOnly: !advancedEditing }}
            />
          </Paper>

          <Paper className="qb-surface" variant="outlined" sx={{ p: 2, mb: 2 }}>
            <Typography className="qb-section-title" component="h2" gutterBottom>
              公式渲染（KaTeX）
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
              保存后立即生效：作用于试卷预览与导出中的公式渲染。
            </Typography>
            <FormControlLabel
              control={
                <Switch
                  checked={form.katex_throw_on_error}
                  disabled={!advancedEditing}
                  onChange={(e) => set('katex_throw_on_error', e.target.checked)}
                />
              }
              label="渲染失败时抛出错误（关闭则降级为红色源码）"
            />
            <Box>
              <FormControlLabel
                control={
                  <Switch
                    checked={form.katex_strict}
                    disabled={!advancedEditing}
                    onChange={(e) => set('katex_strict', e.target.checked)}
                  />
                }
                label="严格模式（对非标准 LaTeX 语法告警）"
              />
            </Box>
          </Paper>

          <Divider sx={{ mb: 2 }} />
          {!advancedEditing ? (
            <Button variant="outlined" disabled={!canEdit} startIcon={<EditIcon />} onClick={() => setAdvancedEditing(true)}>
              编辑高级设置
            </Button>
          ) : (
            <Stack direction="row" spacing={2} alignItems="center">
              <Button
                variant="contained"
                startIcon={<SaveIcon />}
                disabled={saveAdvancedMut.isPending}
                onClick={handleSaveAdvanced}
              >
                保存高级设置
              </Button>
              <Button
                disabled={saveAdvancedMut.isPending}
                onClick={() => {
                  if (settingsQ.data) setForm(toForm(settingsQ.data))
                  setAdvancedEditing(false)
                }}
              >
                取消
              </Button>
            </Stack>
          )}
        </Box>
      )}
      </Box>
      </Box>
    </Box>
  )
}
