# 交接：主题统一 / 研究员

## 我做了什么

1. 对照 13 个页面、全局主题与现有截图。命题工作区、数据维护父页、系统设置正常态使用 34px 标题。找题、组卷、蓝图、导出有卷态、登录使用 24px，题目详情、导出无卷态和设置异常态使用 20px。由 MUI 实际构建的 h4/h5/h6 分别是 2.125/1.5/1.25rem。同一系统设置从加载异常恢复时标题会换档。入口见 `frontend/src/pages/WorkbenchPage.tsx:78`、`DataMaintenancePage.tsx:20`、`SettingsPage.tsx:149/199`、`SearchPage.tsx:313`、`PaperBuilderPage.tsx:452`、`BlueprintPage.tsx:160`、`ExportPage.tsx:99/123`、`QuestionDetailPage.tsx:175`、`LoginPage.tsx:93`。
2. 核对同一职能的面板。首页引导 16px、概览 12px（`frontend/src/pages/workbench.css:6/25`），登录卡采用 2 倍基础圆角，即 20px（`LoginPage.tsx:83`）。蓝图使用蓝顶线＋方角要求面板，配题后新增的候选面板则采用 10px 描边（`BlueprintPage.tsx:176`、`frontend/src/components/BlueprintPreviewPanel.tsx:23`）。导出配置区为方角顶线（`ExportPage.tsx:160`）。统计页首排是直角加彩色左线，下层覆盖率卡采用 10px 全描边（`StatsPage.tsx:53/238`）。题目详情白色正文为方角，紧邻的版本历史为圆角（`QuestionDetailPage.tsx:206`）。规范 §2.4/2.5 对普通卡片规定 10px、1px 描边、无装饰阴影。
3. 核对四个维护子页。知识点、公式、来源、统计依次在 `KnowledgeReviewPage.tsx:432`、`FormulaReviewPage.tsx:242`、`SourcesPage.tsx:409`、`StatsPage.tsx:212` 使用 20px 分区标题。父页按路由提供唯一 h1；公式真实截图可清楚区分维护分类导航、队列状态 Tab 和详情。来源表格、复核两栏、找题结果行有各自的数据密度。将阅读区、连续列表行、真实试卷页与外围容器分别验收。
4. 实际执行相同 `buildTheme` 的两种主色 × 两种明暗模式。浅色蓝/绿主色实为 `#2F63EA/#15803D`，而两种主色的选中底均为 `#E8EEFD`，引导底均为 `#EEF2FE`。深色蓝/绿主色为 `#5c85f0/#489b67`，选中底均为 `#29364B`，引导底均为 `#232D40`。固定颜色见 `frontend/src/theme.ts:84/183/234`，消费者包括 `index.css:21`、`workbench.css:6`、`DataMaintenancePage.tsx:24`、`LoginPage.tsx:84`。切换主色会产生交互控件与选中面使用不同色系的结果。
5. 逐图核验 `docs/screenshots/00-workbench.png`、`02-search.png`、`03-question-detail.png`、`04-export.png`、`05-stats.png`、`06-formula-review.png`，以及 `.qa_d3_subject/1366-settings.png`、`.qa_d1_evidence/login-1366-true.png`。04-export 是组卷页内打开的抽屉。旧的 `.qa_blueprint_d2/blueprint-form.png` 仍有蓝色顶栏，其外壳与当前源码已不同，因此蓝图现状依据源码分析，改后需新截图。

## 产出物

- `outputs/handoff/R-主题统一.md`

## 验收标准（给下一个角色）

- 先读取本次独立构建的 index.html 并比对测试服务器返回的入口 chunk。副本题库中在 1366px 与 390px 下进入首页、找题、蓝图、组卷、导出有卷/无卷、单题、维护四子页、设置和登录。记录 h1/h2 的字体、字号与间距以及外围面板圆角/描边，保留截图。维护父子标题应各处于相应语义层级，窗口不应横向溢出。
- 在蓝图生成配题后比较要求区与候选区，在统计首屏比较主指标与下层模块，通过页内操作切换状态。观察输入焦点框、展开菜单、窄屏抽屉和较长标题的可读性。检查试卷纸张实际预览与题干公式显示。
- 在测试副本设置非蓝主色，在同一浏览器会话观察工作区引导、导航选中项、维护当前分类及按钮；再切换深色。比较两次 `getComputedStyle(节点).backgroundColor` 的结果，并在每个新承载底上检查文字对比度。运行 `cd frontend` 后的 `npm run contrast`。

## 我没做/做不到的

- 本阶段只读审查已有图与源码，另以项目的 TypeScript 和 MUI 运行主题函数。未当作当前构建验收；旧截图中题数属于原测试副本。

## 遗留风险

- 工作区插画是同一份静态 WebP。深色实图中插画确实保留大块浅色，登录卡左半部尤其明显。应由产品决定固定插画配色与自选主色的边界。
- 单题的 720px 版心、组卷的双栏和预览画布有任务依据。全局修改 Paper 或所有 h2 容易误伤试卷测量、弹层或数据项，需按角色验收。
