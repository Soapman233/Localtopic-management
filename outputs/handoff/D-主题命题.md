# 交接：命题流程主题统一 / 开发 D2

## 我做了什么

1. 将六个页面的一级标题接入同一书脊标记、字号和字重。命题首页仅将品牌插画接入深色处理；近期试卷保留文档行，概览使用共用工作面。蓝图的要求表、合计摘要和试配结果使用分区标题及工作面。入口为 `frontend/src/pages/WorkbenchPage.tsx:78`、`BlueprintPage.tsx:160`、`frontend/src/components/BlueprintPreviewPanel.tsx:23`。
2. 找题和组卷的候选题共用连续结果行，外缘收圆、内部细线分隔。选中行取已保存的品牌底色，筛选标签提供可读选中态。找题批量条在窄屏将操作组整体换行。见 `frontend/src/components/QuestionCard.tsx:130`、`FilterSidebar.tsx:123`、`frontend/src/pages/SearchPage.tsx:449`。
3. 保留题目详情的 720px 阅读版心，返回、题号、题型、编辑集中在标题区。详情异常态、导出无卷态与正常态共用页题尺度。导出版式与预览分区使用中性描边工作面。见 `frontend/src/pages/QuestionDetailPage.tsx:143`、`ExportPage.tsx:99`、`ExportPage.tsx:160`。
4. 组卷的排版/清单切换、试卷设置及纸面形成一个编辑区，清单条目平铺；像素预览与排版预览共用主题画布色。白纸上的正常分值、焦点和边线取对白色合格的主色，分值输入框为固定白底。见 `frontend/src/pages/PaperBuilderPage.tsx:323`、`frontend/src/components/LivePreviewPanel.tsx:383`、`PreviewViewer.tsx:65`、`livePreview/livePreview.css:142`。

## 产出物

- 上述六页及 `frontend/src/pages/workbench.css`、`frontend/src/components/{BlueprintPreviewPanel,FilterSidebar,QuestionCard,ExportDrawer,PaperLibraryDrawer,PaperPanel,PaperSettings,PaperPanelItemRow,LivePreviewPanel,PreviewViewer}.tsx`、`frontend/src/components/livePreview/livePreview.css`。
- 自测文件位于私有目录 `.qa_theme_flow/`。包含 `capture.cjs`、`states.cjs`、`evidence.json`、`extra.json`、`frontend-test.log` 及 `screens/` 中 1366、1024、390 三组分辨率原图。桌面六页与深色窄屏六页并排图分别为 `screens/overview-1366.jpg` 和 `screens/overview-390.jpg`。

## 验收标准（给下一个角色）

- 基线：系统 python 缺少 FastAPI 等依赖；改用项目专用 kb Python 完整运行 `-m unittest discover -s tests`，478 项、477 通过、1 跳过。交付库 SHA-256 检查前后均为 `9cc5e0aede402fc6e31ffad3ed53accd2f5416114a8bc8b741c9eac6823af598`。
- 在 frontend 执行 `npx tsc --noEmit`、`npm test`、`npm run contrast`、`npm run gate:colors`。本轮类型检查通过，node:test 26 项通过，Vitest 51 个文件 402 项通过，静态对比度 117 组通过，硬编码门禁 failures 为空。
- 独立构建 `npx vite build --outDir ../.qa_theme_flow/dist --emptyOutDir`。浏览器逐实例断言服务的 index.html 实际引用本地文件，旧入口为 `index-BZEWAF45.js`，本包验收入口为 `index-OgJj4Wat.js`。题库副本从交付库创建并迁移，设置、缓存和导出地址均指向私有目录。
- 使用副本 1 号卷分别检查 1366×768 浅色、1024×768 浅色与 390×844 紫色深色六页；每次实际生成蓝图预览、勾选第一道搜索结果、打开组卷版面/导出抽屉。三组逐页根 scrollWidth 等于可见宽度。实测六页 h1 在两个较宽视口为 28px/700，在 390 视口为 24px/700。打开无效卷号的导出空态、无效题号的详情错误态、无匹配词的搜索空态后均为 24px。390 下展开并按 Esc 关闭筛选抽屉；紫色深色勾选行实得 rgb(50,50,68)，与主题选中槽 #323244 一致。
- 前后比较 1 号卷同模板，旧版与三种新版视口均为 4 页，首张纸固有宽高 794×1123 CSS px，首段 30.96px 行高，首个公式可见文本均为 F甲（含相同排版占位符）；白底黑字。独立 T 可换其他含公式的卷与缩放条件复核。

## 我没做/做不到的

自测使用私有构建和副本，正式集成由主控组织。紫色主题由副本的设置 API 写入；从设置表单保存并恢复焦点、刷新后持久化的整站验证由独立 T 执行。纸面测量针对给定样卷；本包未重新生成或验证 Word/WPS 导出。

## 遗留风险

主控集成时若其他角色又调整共享主题，入口文件名会改变。应以最终部署实例为准，重新比对入口并检查选中行、白纸改分、390px 试卷抽屉和导览面板的实算样式。
