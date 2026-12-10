# 交接：主题统一 / D3 维护与入口

## 我做了什么

- `frontend/src/pages/DataMaintenancePage.tsx:20` 的父页 h1、子页加载 h2 与知识点、公式、来源、统计已有路由标题按语义接入公共字号。四类导航与设置页签继承公共选择态。复核行用细分线和 `aria-current` 标明当前记录，定位见 `KnowledgeReviewPage.tsx:397`、`FormulaReviewPage.tsx:211`。
- `frontend/src/pages/StatsPage.tsx:36` 将两组指标分别放入单一工作面，宽屏等宽三列，窄屏依次纵向呈现。计数使用等宽数字。统计面板、来源整表与指南使用同一描边，长来源文件名在详情内换行，见 `SourcesPage.tsx:214/444`、`components/SourceIngestGuide.tsx:44`。
- `frontend/src/pages/SettingsPage.tsx:151/163/201` 统一错误、等待和正常标题。`SettingsPage.tsx:228` 为草稿预览设置局部主题变量。预设主色以真实色点示样，当前选择显示对勾，文字和勾从按钮继承可读前景。保留外观和高级设置各自的保存逻辑。
- `frontend/src/pages/LoginPage.tsx:82/89/93` 使用公共工作面、插画图框和一级标题；桌面深色滤镜仅限插画。390px 登录继续使用单栏。

## 产出物

- 上述七个页面和来源指南。按仓库相对路径，页面均在 `frontend/src/pages/`。
- `.qa_d3_theme/evidence.json`，`.qa_d3_theme/check.mjs`，`.qa_d3_theme/loading.mjs` 与该目录下的 PNG 原图。桌面摘图见 `.qa_d3_theme/review.jpg`，手机长来源详情见 `.qa_d3_theme/source-dialog-mobile.png`，深色来源公式见 `.qa_d3_theme/390-violet-dark-manage-formula-review.png`。
- 本机副本服务与前端产物位于 `.qa_d3_theme/`。实测本机入口 `index-DrdWjJUS.js`，线上入口 `index-BX7brGRl.js`，两个入口均逐字节比对服务和对应磁盘构建。

## 验收标准（给下一个角色）

- 在 `frontend/` 运行 `npx tsc --noEmit`（已通过）、`npm run gate:colors`（49 项已登记，0 个失败）和 `npx vitest run tests/unit/pages/StatsPage.test.tsx tests/unit/pages/SourcesPage.test.tsx tests/unit/pages/FormulaReviewPage.test.tsx tests/unit/pages/SettingsPage.test.tsx tests/unit/AuthLoginRoute.test.tsx tests/unit/B0LoginBoundary.test.tsx`（6 文件 31 项通过）。
- 自建副本，分别构建 local 与 `VITE_DEPLOY_MODE=online` 并比对入口。在 1366、1024、390 宽访问五个本机视图，并在 1366/390 访问登录。本轮共 17 个视图组合，每个可见 h1 唯一且桌面 28px/700、窄屏 24px/700，逐一测到的首个 `.qb-surface` 均为 1px/10px/无阴影，各视图根未溢出。四维护页内 h2 各为 20px。页签和复核抽屉可实际选中，窄屏来源详情 Esc 可退出。
- 设置经真实保存、刷新后，在「外观」Tab、维护「公式复核」Tab 和队列选中行取合成后的背景。默认蓝 `rgb(238,243,253)`，紫色浅色 `rgb(244,239,245)`，紫色深色 `rgb(50,50,68)`，每套三处一致。注意先确认目标状态且等待主题动画结束。保持已保存紫色深色，草稿输入绿色浅色：预览背景由 `rgb(21,26,35)` 变为 `rgb(248,248,245)`，外壳 accent 保持 `#b291ba`。阻滞设置响应时实测 28px 标题，放行后恢复表单。返回 503 时也实测 28px。
- 登录在线上启用会话鉴权的实例取证。设备偏好深色实测图面 `brightness(0.75) saturate(0.8)`。本机基线 478 项运行、1 skip 其余通过。交付库操作前后 SHA-256 前 24 位 `9cc5e0aede402fc6e31ffad3`。

## 我没做/做不到的

本包实测聚焦维护与设置操作，提交数据仅使用私有副本。完整命题流程、全站门禁和最终集成构建的独立验收交 T/V；开发测量对应上述两个入口文件。

## 遗留风险

不同长度的文件名和原图仍可能具有不同的换行与滚动效果。独立验证可另取没有空格的超长外文来源名称、含宽公式的复核项，分别核对手机详情、原图及局部滚动区域。

## 独立审查退回的补正（2026-12-10）

- **改动**。`frontend/src/components/AuthStatusNotice.tsx:21/31/33` 将两种线上运维状态接入整页 main、单一 h1 和公共描边工作面。鉴权损坏保留错误严重级别、说明、刷新与折叠技术细节，空库保留警告级别、建号命令与密码说明。`ErrorState.tsx:80` 处理调用者显式传入的 null 标题，已有默认标题及其他调用不受影响。`NewManualPaperDialog.tsx:48` 仅在创建异常自然语言提示内允许断开连续字符。
- **对照与实测**。改前 V 的 390px 两个线上状态都没有 h1，卡片有 elevation 阴影。80 位卷名在 210px 提示框内有 595px 横向滚动。改后本机 `index-C5MeaKm1.js` 和线上 `index-BaSSDr3O.js` 均比对远端 HTML、入口字节及私有磁盘构建。分别在 390×844 的登录路由、1366×768 的受保护设置路由构造两个鉴权响应，四次均得到唯一 h1，24/28px、700 字重。外卡均为 1px 边、10px 圆角、无阴影。点击刷新，两次实测都产生第 2 个鉴权请求。手机命令区可独立滚动 123px，页面根宽仍为 390px。
- **窄屏表单**。输入 84 个连续字母数字，真实触发一次 POST 并返回受控 503，断言请求中的卷名等于输入值。提示区实测可见宽 210px、内容宽 210px、横向可滚 0px。取消和查看全部试卷均可见，再次创建禁用；从查看全部试卷可离开新建弹窗。
- **验证与证据**。`npx tsc --noEmit` 退出 0。`npx vitest run tests/unit/AuthLoginRoute.test.tsx tests/unit/pages/WorkbenchPage.test.tsx tests/unit/B0LoginBoundary.test.tsx tests/unit/ErrorState.test.tsx` 4 文件 21 项通过。后端 478 项、1 skip，其余通过。交付库 SHA 前后均为 `9cc5e0aede402fc6e31ffad3`。对应私有探针 `.qa_d3_theme/check-edge.mjs`、`result-edge.json`、`edge-error-390.png`、`edge-uninitialized-390.png`、`edge-create-error-390.png`。
- **边界**。以上鉴权模式及 503 为受控响应，后台文件位于私有副本。最终生产构建由 T/V 独立复核。
