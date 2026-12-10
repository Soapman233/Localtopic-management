# 交接：教师命题工作区 / D2

## 我做了什么

1. 在 `frontend/src/pages/WorkbenchPage.tsx:36`、`frontend/src/router.tsx` 和 `frontend/src/App.tsx` 建立默认命题工作区。首页可打开蓝图、手动找题、进入指定卷的编辑器或预览。使用同一份试卷列表和持久当前卷，显示真实题数、待设分数和陈旧数。README 首图和使用步骤已更新。
2. `frontend/src/pages/BlueprintPage.tsx:84` 与 `frontend/src/components/BlueprintPreviewPanel.tsx` 支持按题型逐行指定数量、分值、答案条件，展示候选、选中、缺口、题干摘要与来源。页面改条件会撤销旧响应的展示资格；重算复用 seed，换组新建 seed，来源可在新标签页核对。
3. `frontend/src/pages/BlueprintPage.tsx:100` 在确认时保存当前账号、本标签页专属的请求 ID 与要求，恢复时由人明确续办。成功转入指定试卷，清空目标大题；遇到过期、缺口和内容阻断可重算或换组。新增蓝图及相关错误类型在 `frontend/src/api/blueprints.ts`、`frontend/src/api/errors.ts`。
4. 从 `frontend/src/pages/PaperBuilderPage.tsx` 提取 `frontend/src/hooks/usePaperMutations.ts:26`，集中既有十类写操作的权限、缓存刷新和逐卷预览失效。新成卷提示随路由筛选同步保留。修订 1 在 `frontend/src/components/PaperVersionNotice.tsx:7` 实现，排版和清单均可进入，确认才向该卷发送 force=true。保留 API 省略参数的旧调用。
5. 真实截屏发现候选原题号与列表序号相邻，已取消候选区自动编号。实际浏览器走完整成卷、采用新版、改分；完成宽窄屏和深色渲染检查。

## 产出物

- 新界面与行为回归位于 `frontend/src/`、`frontend/tests/unit/pages/BlueprintPage.test.tsx`、`frontend/tests/unit/PaperVersionNotice.test.tsx` 及导航用例。
- `README.md`、`docs/screenshots/00-workbench.png` 是老师可读的入口介绍与正式首页截图。
- 本地副本与执行证据在 `.qa_blueprint_d2/`。截图覆盖 `workbench-1366.png`、`workbench-1024.png`、`workbench-dark-390.png`、`blueprint-dark-390.png`、`blueprint-form.png`、`blueprint-preview.png`、`blueprint-builder.png`。日志为 `ui.log`、`verify.log`、`front-tests.log` 和 `build.log`。

## 验收标准（给下一个角色）

- 在 frontend 执行 `npx tsc --noEmit`、`npm test`、`npm run build`。最终类型检查退出 0，Node 26/26、Vitest 389/389、对比度 84/84、生产构建退出 0。正式构建目录 `webui/static`。独立验证先比对服务 index 和该目录入口 `/assets/index-eXpq0vlr.js`。
- 新建 Chromium 上下文，1366×768 冷访根路径直达 `#/workbench`。最终静态请求 9 个、751,501 原始字节，含 HTML 828 B、CSS 29,994 B、JS 720,679 B，入口 21,948 B。统计排除 API 与 favicon。1024×768 从折叠菜单返回首页后用键盘 Enter 打开蓝图；390×844 深色首页、蓝图均通过无横向溢出断言。
- 在隔离副本指定 2 道选择各 2 分、1 道填空 3 分（填空仅有答案）。预览、换组均实际请求；两次选题 ID 序列不同。确认后落地编辑器，GET 详情为卷 3、三题、7 分，依次是 (1605,v1,2)、(5335,v1,2)、(3941,v1,3)。浏览器 pageerror 为零。复验迟到响应、只读权限、缺口和响应丢失跨重新挂载续办见蓝图用例。
- 副本实改 1605 答案并断言升版。首页陈旧数和卷详情均显示 1 题。编辑页打开采用对话框，取消后请求计数为 0，确认后唯一 POST 带 `?force=true`；第 1 题升至 v2，新答案已进入快照，列表陈旧数归零。清单中将首题 2 分改为 4 分，详情实返总分 9。独立 T 自建夹具并验证操作后的导出门禁。
- 完成时交付库 SHA256 为 `9cc5e0aede402fc6e31ffad3ed53accd2f5416114a8bc8b741c9eac6823af598`。所有写请求仅发往断言过库路径的独立副本。

### 修订 2 的执行证据

- 已核对主控收口日志，后端全套 `Ran 459 tests`、`OK (skipped=1)`，前端全套 26 项 node:test、389 项 Vitest 通过。README 与 AGENTS 的当前基线和首页实测已同步。资产负责人已按最终入口核验 195 项清单。

- `bank/blueprints.py::_excerpt` 从当前预览快照中仅返回可见题干内用到的 fid 和 latex，按引用顺序去重。160 字截断保全公式标记。临时库覆盖 F2 在 F1 前、重复引用、仅答案区的 F3、空公式、缺失映射及边界切割。执行 `python -m unittest tests.test_blueprints` 共 9 项通过。
- `BlueprintPreviewPanel.tsx` 仅在摘要有公式时按需加载 `FormulaText`。缺失、空值、语法错误和未知字形保留原题链接及核对提示。EF01 清除，EF0A 显示码位。前端组件测试覆盖旧响应和非法式。
- 在实际副本的蓝图界面选择填空题，用种子 `00000000-0000-4000-8000-0000000002b1` 稳定抽到 #2601。两项 MathML 乘方均有上标 22，其公式原文与 SQL 逐项一致。截图见 `.qa_blueprint_d2/formula-2601.png`，同次记录见 `.qa_blueprint_d2/formula-browser.log`。#2601 和普通题 #5552 预览的原题详情请求都为 0，#5552 的公式 JS、字体请求为 0。
- 深色侧栏当前项调整为主题正文色，顶栏待设分标签继承顶栏文字色。扩展 `gate-dark.mjs` 的浏览器路径以覆盖命题工作区、蓝图。比对服务与构建入口后，在 18742 副本执行 `npm run gate:all` 成功，暗色对比度对 978 处可见文本做 alpha 合成检查，阈值 4.5。记录位于 `.qa_blueprint_d2/formula-gates-final.log`，最终构建和前端测试记录分别为 `formula-build.log`、`formula-tests.log`。

## 我没做/做不到的

本角色未验证 Word/WPS 的桌面端编辑，也未衡量真实教师的命题用时。只读账号的 UI 权限、错误重试、缺口与迟到响应用可控组件测试执行；真实 HTTP 鉴权由领域与独立角色验证。

## 遗留风险

换组依赖候选规模；候选刚好够用时可能重复题目。源试卷缺失或内容准入无法通过时，即使配额足够，也要核对诊断或换组。历史待设分试卷在首页标记出数量。
