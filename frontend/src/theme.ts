import { createTheme, getContrastRatio } from '@mui/material/styles'

/**
 * 设计令牌单一来源（Single Source of Truth）。
 *
 * 背景：此前 `tailwind.config.js` 与 `theme.ts` 各自维护一套 token，但全库 0 处使用 Tailwind
 * 工具类，形成「第二套设计 token + 无消费方」的冗余。现已移除 Tailwind，所有 token 收敛到此处。
 *
 * 约定：本常量是**纯数据**（`as const`），不得写入 React 或副作用，便于被测试直接加载与跨端消费。
 * 组件通过 `useTheme()` 读取（下方 `buildTheme` 把 token 映射到 MUI `palette`）。
 */
export const tokens = {
  // ══════════════════════════════════════════════════════════════════════════
  // P5-2：WCAG 2 AA 对比度治理（可计算，不靠肉眼）。
  //
  // 核心问题：鲜艳的语义色（绿 #22C55E / 橙 #F59E0B / 红 #EF4444）作**浅色底上的文字**
  // 时对比度只有 2.15–3.76:1，未达 AA 正文 4.5:1。但同一种色作**深色文字的背景填充**
  // 却完全够用（深字压鲜艳底 5.6–9.8:1）。
  //
  // 因此把「填充角色」与「文字角色」拆成两套值：
  //   · `success/warning/error`（鲜艳）  = **填充值**，只作大色块填充（filled 徽章底、图表等）。
  //   · `successText/warningText/errorText`（深色）= **文字值**，作浅底上的文字/图标/描边。
  // MUI 的 `palette.<color>.main` 被 outlined 徽章文字、图标、`Typography color`、Alert 共用，
  // 故 `.main` 统一取**文字安全值**；filled 徽章底色由 `MuiChip.styleOverrides` 回填鲜艳值（见下）。
  //
  // 实测比值见 `tests/visual/contrast-pairs.json`（`npm run contrast` 门禁，0 组不达标）。
  // ══════════════════════════════════════════════════════════════════════════

  // ── 品牌主色 ────────────────────────────────────────────────────────────────
  /**
   * 默认钴蓝。一般文字、书标与实心按钮的对比度在浅深色主题门禁中复算。
   *
   * ⚠️ P0/T02 起本值只是**默认值**：`buildTheme` 会把**任意**合法用户主色按模式收敛到
   * 达标区间（见 `fitPrimary`），不再「原样采用」。
   */
  primary: '#2F63EA',
  /**
   * 原品牌主色（`#3370FF`）：因白字对比度 4.28:1 不达标而**不再用于白字/正文**。
   *
   * ⚠️ **历史参考值，不参与构建**：本 token **不被 `buildTheme` 消费**，
   * 仅作「主色为何从 `#3370FF` 下调」的**决策留痕**。
   * **不要**拿它去覆盖 `primary`——那会把对比度回退到不达标状态。
   */
  primaryBrand: '#3370FF',

  // ── 语义色：填充值（鲜艳，保留品牌观感；仅作非文字填充）────────────────────
  /** 成功绿「填充值」。作浅底文字仅 2.28:1，**禁止**作文字/图标，仅作 filled 徽章底等填充。 */
  success: '#22C55E',
  /** 警示橙「填充值」。作浅底文字仅 2.15:1，**禁止**作文字/图标。 */
  warning: '#F59E0B',
  /** 错误红「填充值」。作浅底文字仅 3.76:1，**禁止**作文字/图标。 */
  error: '#EF4444',

  // ── 语义色：文字安全值（浅色模式，用于 palette.<color>.main）────────────────
  /** 成功绿「文字值」：白底 5.02:1。 */
  successText: '#15803D',
  /** 警示橙「文字值」：白底 5.22:1 / 警示 Alert 底 4.68:1。 */
  warningText: '#B15008',
  /** 错误红「文字值」：白底 5.22:1。 */
  errorText: '#D32222',

  // ── 语义色：文字安全值（深色模式；浅底上的深色值在深底上不达标，故另配浅色）──
  /** 成功绿「深色模式文字值」：`#151A23` 上 10.77:1。 */
  successTextDark: '#4ADE80',
  /** 警示橙「深色模式文字值」：`#151A23` 上 11.23:1。 */
  warningTextDark: '#FBBF24',
  /** 错误红「深色模式文字值」：`#151A23` 上 6.79:1。 */
  errorTextDark: '#F87171',

  // ── 中性灰 ─────────────────────────────────────────────────────────────────
  /**
   * 中性灰「文字值」：白底 4.97:1 / 页面底色 `#F8F8F5` 上 4.60:1，两种底都达标。
   * 注：常见取值 `#6B7280` 在页面底色上仅 4.47:1（差 0.03），故取 `#667085`。
   * 白纸上的拖拽手柄通过 --qb-paper-handle 消费此值。
   */
  neutral: '#667085',
  /** 中性灰「禁用态」值：SC 1.4.3 明确豁免 disabled 控件，故保留浅灰以维持禁用观感。 */
  neutralDisabled: '#9CA3AF',
  /** 未标注徽章既有描边，集中定义供组件复用。 */
  neutralBorder: '#D0D3D9',
  /** 页面底色（浅色模式）。 */
  bg: '#F8F8F5',

  shell: {
    light: { ink: '#202737', muted: '#566172', line: '#DCDDDC', strongLine: '#BCC3CD' },
    dark: { ink: '#F2F3F6', muted: '#B6C1D1', line: '#394454', strongLine: '#647185' },
  },

  // 间距与动效统一来源；旧路由保留 ease 曲线。
  space: { 0: 0, half: 4, 1: 8, 2: 16, 3: 24, 4: 32, 6: 48, 8: 64 },
  motion: {
    fast: 120, base: 180, slow: 240,
    ease: 'cubic-bezier(0.2, 0, 0, 1)', easeOut: 'ease-out', easeIn: 'ease-in', legacyRouteEase: 'ease',
  },
  // 普通界面的历史画布与悬浮阴影，迁移后保持既有视觉。
  canvas: { light: '#EDEFF2', dark: '#1b1b1b' },
  cardHoverShadow: '0 4px 12px rgba(0,0,0,.10)',

  // ── 圆角（来源：原 theme.ts radius + 原 tailwind.config.js borderRadius.card）──
  /** 基础圆角，接入 MUI `shape.borderRadius`。 */
  radius: 10,

  // 页面标题角色以 rem 输出，随浏览器的默认字号缩放。
  fontSize: { page: 28, pageNarrow: 24, h6: 20, subtitle1: 16, body2: 14, caption: 12, micro: 11 },
} as const

/**
 * 鲜艳填充色上的文字色（深字压鲜艳底）。
 * 实测：#22C55E 9.22:1 / #F59E0B 9.78:1 / #EF4444 5.58:1，均 ≥ 4.5:1。
 * 这是 MUI `getContrastText()` 对这三个鲜艳底色的既有选择，保持与历史 filled 徽章观感一致。
 */
const ON_VIVID_FILL = 'rgba(0, 0, 0, 0.87)'

/**
 * 白字用于书标、主按钮和选中徽章的安全填充。
 * 深色模式的正文主色会提亮；这些实心表面在两种模式均采用可承载白字的 primary.dark。
 */
const ON_SOLID_FILL = '#FFFFFF'

/** 深色模式的页面底色 / 卡片底色。同时是主色收敛的目标底，集中定义避免两处字面量漂移。 */
const DARK_BG = '#151A23'
const DARK_PAPER = '#1C2430'

/** 将指定比例的前景色混入不透明背景，CSS 与对比度门禁共用最终色值。 */
function blend(background: string, foreground: string, amount: number): string {
  return '#' + [1, 3, 5].map(i => {
    const base = parseInt(background.slice(i, i + 2), 16)
    const tint = parseInt(foreground.slice(i, i + 2), 16)
    return Math.round(base + (tint - base) * amount).toString(16).padStart(2, '0')
  }).join('')
}

/**
 * P0/T02：把**任意**合法主色收敛到「与承载底色 `bg` 对比度 ≥ 4.5:1」的派生值。
 *
 * 背景（UI 评审 F2）：`settings.json` 可能存着旧默认 / 用户自选主色（如 `#3370FF`），
 * 原实现「对合法 hex 原样采用」→ 白字压主色仅 4.28:1，作文字在白底 4.28:1 / 页面底 3.96:1 /
 * 深色卡片 3.89:1 —— **11 类元素不达 WCAG AA**。此处不再原样采用：
 * - 承载底偏亮（浅色模式 `#F8F8F5`）→ 逐步**加深**；
 * - 承载底偏暗（深色模式 `#1C2430`）→ 逐步**提亮**。
 *
 * 填充值对浅色页面校验。正文色再对当前模式的着色底校验，以支持导航与筛选项。
 * 用户保存的**原值不改动**（不做静默迁移），只改变渲染取值。
 */
function fitPrimary(color: string, bg: string): string {
  const toward = getContrastRatio('#000000', bg) > getContrastRatio('#ffffff', bg) ? '#000000' : '#ffffff'
  let out = color
  // MUI 对相对亮度作三位小数舍入，给实际 sRGB 对比度留出余量。
  for (let i = 0; i < 40 && getContrastRatio(out, bg) < 4.54; i += 1) out = blend(out, toward, 0.04)
  return out
}

/** 读取已保存偏好；历史非法主色安全回退，避免主题构建导致白屏。 */
export function buildTheme(preferences?: { primary?: string; dark?: boolean }) {
  const dark = preferences?.dark === true
  const color = preferences?.primary ?? ''
  const raw = /^#[0-9a-fA-F]{6}$/.test(color) ? color : tokens.primary
  // 身份标识与实心按钮共用支持白字的填充色，正文主色按当前页面承载底派生。
  const paper = dark ? DARK_PAPER : ON_SOLID_FILL
  const page = dark ? DARK_BG : tokens.bg
  const primaryFill = fitPrimary(raw, tokens.bg)
  const accent = dark ? fitPrimary(raw, paper) : primaryFill
  const selected = blend(paper, accent, dark ? 0.16 : 0.08)
  const hero = blend(paper, accent, dark ? 0.10 : 0.06)
  const primary = fitPrimary(accent, selected)
  /**
   * 语义色 `.main` 按模式取「文字安全值」：
   * - 浅色模式取深色值（白底/浅底上作文字/图标/描边达标）；
   * - 深色模式取浅色值（`#151A23`/`#1C2430` 上作文字/图标达标）。
   * `contrastText` 显式指定，**不能**依赖 MUI 自动推导——MUI 的 `getContrastText` 阈值是 3:1，
   * 在深色 `.main` 上会误选深色文字（如 `#15803D` 上深字仅 4.18:1，不达标），必须钉死为白色。
   */
  const semantic = {
    success: dark ? tokens.successTextDark : tokens.successText,
    warning: dark ? tokens.warningTextDark : tokens.warningText,
    error: dark ? tokens.errorTextDark : tokens.errorText,
  }
  const { fast, base, slow, ease, easeOut, easeIn } = tokens.motion
  const shell = dark ? tokens.shell.dark : tokens.shell.light
  const variables = {
    '--qb-paper': paper, '--qb-sheet': ON_SOLID_FILL, '--qb-muted': shell.muted, '--qb-line': shell.line, '--qb-line-strong': shell.strongLine,
    '--qb-accent': primary, '--qb-fill': primaryFill, '--qb-hero': hero, '--qb-select': selected,
    '--qb-surface-muted': page, '--qb-canvas': dark ? tokens.canvas.dark : tokens.canvas.light,
    '--qb-art-filter': dark ? 'brightness(.75) saturate(.80)' : 'none',
    '--qb-art-border': dark ? shell.strongLine : 'transparent',
    '--qb-surface-radius': `${tokens.radius}px`, '--qb-paper-handle': tokens.neutral,
    '--qb-title-size': `${tokens.fontSize.page / 16}rem`, '--qb-title-narrow': `${tokens.fontSize.pageNarrow / 16}rem`,
    '--qb-section-size': `${tokens.fontSize.h6 / 16}rem`, '--qb-panel-size': `${tokens.fontSize.subtitle1 / 16}rem`,
    '--qb-motion-fast': `${fast}ms`, '--qb-route-ease': tokens.motion.legacyRouteEase,
  }
  const selectedStyle = { backgroundColor: selected, color: primary }
  const floatingPaper = { border: `1px solid ${shell.line}`, borderRadius: tokens.radius }
  return createTheme({
    spacing: tokens.space[1],
    transitions: {
      duration: { shortest: fast, short: fast, standard: base, shorter: base, complex: slow, enteringScreen: slow, leavingScreen: slow },
      easing: { easeInOut: ease, easeOut, easeIn, sharp: ease },
    },
    palette: {
      mode: dark ? 'dark' : 'light',
      text: { primary: shell.ink, secondary: shell.muted },
      divider: shell.line,
      primary: { main: primary, dark: primaryFill, contrastText: ON_SOLID_FILL },
      success: { main: semantic.success, contrastText: dark ? ON_VIVID_FILL : ON_SOLID_FILL },
      warning: { main: semantic.warning, contrastText: dark ? ON_VIVID_FILL : ON_SOLID_FILL },
      error: { main: semantic.error, contrastText: dark ? ON_VIVID_FILL : ON_SOLID_FILL },
      background: { default: page, paper },
    },
    shape: {
      borderRadius: tokens.radius,
    },
    typography: {
      h4: { fontWeight: 700, letterSpacing: '-0.035em' },
      h5: { fontWeight: 650, letterSpacing: '-0.02em' },
      h6: { fontWeight: 650, letterSpacing: '-0.015em' },
      button: { fontWeight: 600, textTransform: 'none' },
      fontFamily:
        "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', Roboto, Arial, sans-serif",
    },
    components: {
      MuiCssBaseline: { styleOverrides: { ':root': variables } },
      MuiScopedCssBaseline: { styleOverrides: { root: variables } },
      MuiDialog: { defaultProps: { PaperProps: { elevation: 2 } }, styleOverrides: { paper: floatingPaper } },
      MuiDrawer: { defaultProps: { elevation: 1 } },
      MuiDialogTitle: { styleOverrides: { root: { fontSize: variables['--qb-section-size'], lineHeight: 1.3, overflowWrap: 'anywhere' } } },
      MuiPopover: { defaultProps: { elevation: 1 }, styleOverrides: { paper: floatingPaper } },
      MuiMenuItem: { styleOverrides: { root: { '&.Mui-selected, &.Mui-selected:hover, &.Mui-selected.Mui-focusVisible': selectedStyle } } },
      MuiTab: { styleOverrides: { root: { '&.Mui-selected, &.Mui-selected:hover, &.Mui-selected.Mui-focusVisible': selectedStyle } } },
      MuiListItemButton: { styleOverrides: { root: {
        '&.Mui-selected, &.Mui-selected:hover, &.Mui-selected.Mui-focusVisible': selectedStyle,
      } } },
      MuiButtonBase: { styleOverrides: { root: {
        '&.Mui-focusVisible': { outline: `2px solid ${primary}`, outlineOffset: -2 },
      } } },
      MuiAppBar: { styleOverrides: { colorPrimary: { color: shell.ink, backgroundColor: paper } } },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          /**
           * 补回**键盘焦点指示**（L3 键盘 e2e 发现的真实缺陷）。
           *
           * 根因：MUI `Button` 的焦点样式是 `&.Mui-focusVisible { boxShadow: shadows[6] }`
           * （见 `@mui/material/Button/Button.js:114`），但 `disableElevation: true` 走的分支是
           * `&.Mui-focusVisible { boxShadow: 'none' }`（同文件 :176）——**把焦点指示抹掉了**；
           * 而 `ButtonBase` 又设了 `outline: 0`（`ButtonBase.js:51`）。
           * 两者叠加 ⇒ **所有 MUI Button 的键盘焦点完全不可见**（实测 `outline: none 0px`、背景与阴影无变化）。
           *
           * 这里补一个明确的焦点环。用 `outline` 而非 `box-shadow`：不受 disableElevation 影响，
           * 且不占据布局空间（`outlineOffset` 让它稍微外扩，视觉更清晰）。
           */
          root: ({ theme }) => ({
            borderRadius: 8,
            '&.Mui-focusVisible': {
              outline: `2px solid ${theme.palette.primary.main}`,
              outlineOffset: 2,
            },
          }),
          /**
           * P0/T02：「白字压主色」的**实心主按钮**改用填充安全值 `primary.dark`。
           * MUI 原逻辑底色取 `palette.<color>.main`（深色模式下那是被提亮的文字值 → 白字不达标），
           * 这里把底色换成恒按浅色底收敛的 `primary.dark`（白字 ≥4.5:1）。
           * 悬停时再压深填充色，保留白字的对比度。
           */
          containedPrimary: { backgroundColor: primaryFill, '&:hover': { backgroundColor: blend(primaryFill, '#000000', 0.12) } },
          // 深色主色描边按钮在 hover 叠层上改用正文色；保留原背景。
          ...(dark && { outlinedPrimary: ({ theme }) => ({ '&:hover': { color: theme.palette.text.primary } }) }),
        },
      },
      MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
      /**
       * P0/T02：分页**选中项**同理改用填充安全值（MUI 默认取 `primary.main` 作底 + `contrastText` 作字，
       * 深色模式下会变成白字压浅底）。`textPrimary` 是 `variant=text + color=primary` 的槽位名
       * （见 `@mui/material/PaginationItem/PaginationItem.js:27` 的 overridesResolver）。
       */
      MuiPaginationItem: {
        styleOverrides: {
          textPrimary: { '&.Mui-selected': { backgroundColor: primaryFill } },
        },
      },
      MuiChip: {
        styleOverrides: {
          /**
           * 「填充 vs 文字」分离的落地点。
           *
           * MUI 的 outlined 与 filled **共用** `palette.<color>.main` 一个槽位
           * （见 `@mui/material/Chip/Chip.js:230` 与 `:168`）：outlined 用 `.main` 作文字/描边，
           * filled 用 `.main` 作底色。但 `.main` 已被定为**文字安全深色**（供浅底文字/图标/Alert），
           * 若不做处理，filled 徽章底色会跟着变深。
           *
           * 这里把 filled 徽章的**底色**回填鲜艳填充值、文字用深色——filled 徽章视觉与改动前一致，
           * 同时 outlined 徽章自动用上文字安全色。实测深字压鲜艳底 9.22 / 9.78 / 5.58:1，均 ≥ 4.5:1。
           *
           * P0/T02：filled `primary` 徽章（如筛选栏选中的「全部」）底色改用**填充安全值** `primary.dark`
           * 并配白字——MUI 原逻辑取 `primary.main`，深色模式下那是被提亮的文字值，白字会掉到 3.6:1。
           */
          root: ({ ownerState }: { ownerState: { variant?: string; color?: string } }) => {
            if (ownerState.variant !== 'filled') return {}
            if (ownerState.color === 'primary') return { backgroundColor: primaryFill, color: ON_SOLID_FILL }
            const fill: Partial<Record<string, string>> = {
              success: tokens.success,
              warning: tokens.warning,
              error: tokens.error,
            }
            const bg = ownerState.color ? fill[ownerState.color] : undefined
            return bg ? { backgroundColor: bg, color: ON_VIVID_FILL } : {}
          },
        },
      },
    },
  })
}

export const theme = buildTheme()

export default theme
