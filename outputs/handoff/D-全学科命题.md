# 交接：全学科命题流程 / 开发

## 我做了什么

1. `bank/blueprints.py:54` 在显式指定学科时校验范围并将其纳入确认依据，`:92` 让题型统计与配额试配共用来源学科条件，`:180` 将确定的学科写入新卷。API 保留原请求、原响应、确认事务及历史请求回放。
2. `frontend/src/pages/BlueprintPage.tsx:43` 依据 URL 学科隔离待确认意图；更换学科保留卷名并重新选择题型，旧响应不会打开确认按钮。卷头并排展示卷名与学科，每行配额与卷面总量相邻。无候选时可以转到真实原卷接入指引。
3. `frontend/src/pages/SearchPage.tsx:244` 切换条件清勾选并撤下旧结果。关键词与真实学科选择置于卷头，已用条件可以逐一移除。结果以题干、来源、状态和操作为阅读顺序。完整度提示根据库内实际分布显示；有难度标注的科目库不会再看到“暂不能按难度筛选”。
4. `frontend/src/pages/PaperBuilderPage.tsx:452` 将卷名、真实题数和分值与导出操作集中到工具区。宽屏并列显示题单和候选，窄屏可独立打开筛选抽屉和试卷面板。`frontend/src/pages/QuestionDetailPage.tsx:196` 将实际学科与文件名提到卷头，在单列正文内阅读与编辑，版本历史保留原入口。
5. `frontend/src/pages/ExportPage.tsx:161` 依次展示版式、逐卷问题和预览。`frontend/src/components/ExportDrawer.tsx` 将文件设置置前，长内容可纵向滚动。`frontend/src/components/ExportResultPanel.tsx:27` 给已生成文件提供路径复制操作。

## 产出物

- 领域、路由与前端 API：`bank/blueprints.py`、`webui/routers/blueprints.py`、`frontend/src/api/{blueprints,queryKeys}.ts`。
- 五页：`frontend/src/pages/{BlueprintPage,SearchPage,QuestionDetailPage,PaperBuilderPage,ExportPage}.tsx`。
- 组件：`frontend/src/components/{SubjectField,FilterSidebar,CoverageBanner,QuestionCard,ExportDrawer,ExportResultPanel}.tsx`。
- 回归用例：`tests/test_blueprints.py:100`、`frontend/tests/unit/pages/BlueprintPage.test.tsx:40`、`frontend/tests/unit/CoverageBanner.test.tsx`。
- 本地开发证据在 `.tmp_d2_subject/`。包括两科自建库和对应 DOCX 源、`matrix.json`、20 张视口图、教师操作过程截图、`npm-test.log`、`build.log`、`export/数学课堂自测_学生版_d7b07aa4.docx`。缓存键 `d7b07aa4975a59f1e386d0346318f58d5c1227aa3978b8ba18223eb5aa704b60` 对应原始纸面 PDF 和 PNG。

## 验收标准（给下一个角色）

- 运行 `python -m unittest tests.test_blueprints`。开发本机 11 项通过，覆盖有学科/全库、非法值、来源重标、单科缺口、重放与跨意图冲突。独立验证建议另建多来源同题型库，用 SQL 分组统计并在确认前换科。
- 从历史 QA 保存的 `.qa_product_t_1209/legacy.db` 新建私有副本，读取既有 `blueprint_requests` 记录。按同目录 `legacy.py` 的原始无学科请求“领域比对”重新试配。实得预览摘要 `bbd702adb3f33745a173a1b8334b2f29b41c01666841d2ccd8de1d3b11ee6696`，库内历史指纹 `1734d114aa8764acbf8b36bdc3873825e1983d7edad91fdada790764e129aa5a`。用该记录原 request_id 确认，返回 `paper_id=3,replayed=true`，卷数仍为 4。
- 本次样本数学有 2 道简答题，语文有 1 道。浏览器要求数学 3 题时实际候选 2、已选 2、缺 1，确认按钮禁用。改为 2 题后确认，逐题 JOIN 为 `数学/1/数学`、`数学/2/数学`。工作台把其中一道从 2 分改为 5 分，成品包含两题的题干、分值 5、2 及总分 7。实际学生版 DOCX SHA-256 为 `a9c41493211f97b5d529d00baa80f6826a31e252cd720e1082f559c264f67070`。PDF Creator / Producer 都是 Microsoft Word 2021，1 页，预览元数据记录 5640ms。
- Chrome 中 390px 先勾选语文题，切换数学后清勾选并仅显示数学题，能开关筛选、进入详情修改解析并查看 v2，以及打开和关闭试卷面板。五个页面在 1366 浅/深、1024 浅、390 深共 20 个组合均无整体横向溢出和 pageerror，减少动效模式下内容完整。交互轮和视口轮分别校验了私有入口 `index-CAL6KByR.js`、`index-CWWDBDsI.js`。
- `frontend` 下 `npx tsc --noEmit` 通过，私有目录生产构建成功。开发复测时的共享源码 `npm test` 为 node:test 26 项与 Vitest 394 项全部通过。交付库 SHA-256 为 `9cc5e0aede402fc6e31ffad3ed53accd2f5416114a8bc8b741c9eac6823af598`。

## 我没做/做不到的

开发验证使用合成的两科材料与真实浏览器，未组织真实教师试用。最终集成构建、全量 Python、颜色门禁、独立角色验收以及文件头清单由主控协调。

## 遗留风险

初次私有服务因预加载历史测试模块而挂载了旧页面，入口校验立即中止了该轮。修正应用工厂并比对入口后才执行浏览器取证。该探针另有一次把自己的单卷渲染缓存落到本地共用预览目录，已核对卷名、键与成品 SHA，迁回专用缓存目录并断言共用位置已清除；私服已明确覆盖实际使用的缓存根路径。

## 2026-12-10 修订 2 · 首页手动开始新卷

- 反证来自 `T-全学科界面.md` 的 T1。旧入口在数学卷仍被选中时，能从首页语文入口直接向数学卷写题。本次按 G1 修订 2 改为可写教师先命名、创建，再找题。只读入口可直接浏览所选学科。
- `frontend/src/pages/WorkbenchPage.tsx:25` 按需加载命名弹窗。`frontend/src/components/NewManualPaperDialog.tsx:30` 防止同一次回车或双击产生多份卷，网络中断时给出按卷名找回入口。返回有效卷编号后在同一次持久化更新中写入新卷编号并清除原目标大题，然后进入找题。`frontend/src/pages/SearchPage.tsx:253` 将卷 ID、大题 ID 与单选/批量题号固定在同一加题请求中；教师临时选卷时清除以前的目标大题。
- 基线 `python -m unittest discover -s tests` 为 478 项、477 通过、1 跳过。前端 `npx tsc --noEmit` 通过，`npx vitest run tests/unit/pages/WorkbenchPage.test.tsx` 7 项通过。用例含取消、重复提交、按科/全库的请求字段、持久化、明确失败、响应中断、只读入口。此次返工没有后端改动。
- 以私有构建和独立样本库运行 Chrome，先逐字节核对 `index-CT01PbKP.js`。从打开的数学卷 #1 指定有效目标大题 #1，回首页选语文，打开新卷弹窗并按 Esc，测得无 POST，卷数、原卷所有条目与当前目标均未变化。第二次输入“手选语文校验”，按 Enter，只产生一份语文卷 #2。刷新找题页后，单选 #3、批量 #4/#5，都写入 `/api/papers/2/questions` 且不传大题 ID。SQL 逐行读回三个条目都在未分组，数学卷所有字段（含顺序、分值、原快照）逐项相同。
- 再通过全局切换器明确选回数学卷，在工作台选目标大题 #1，从侧栏“找题”追加 #6，实得 `POST /api/papers/1/questions` 及 `section_id=1`，SQL 读回原有条目仍相同，语文卷仍为 3 题，pageerror 为 0。
- 私有探针、浏览器截图及冷载清单位于 `.tmp_d2_newpaper/`，入口 23,862 B，14 个静态请求、823,598 B，JS 727,807 B。首页冷载未拉取新卷弹窗或动效库。交付库 SHA-256 仍为 `9cc5e0aede402fc6e31ffad3ed53accd2f5416114a8bc8b741c9eac6823af598`。正式集成构建及独立 T/V 复测另行记录。
