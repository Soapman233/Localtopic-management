# 交接：全学科维护 / 开发 D3

## 我做了什么

- 重排维护导航、标签队列和公式核对区。四个页签支持方向键选项、Enter 切换并保留查询串。知识点先读题干证据，公式可同时查看来源预览及当前结果，小屏使用队列抽屉。见 `frontend/src/pages/DataMaintenancePage.tsx:22`、`KnowledgeReviewPage.tsx:360`、`FormulaReviewPage.tsx:382`。
- 来源目录显示混合学段和学科，未知学科可打开详情填写。预检、取消、确认、清空以及相关查询刷新都走现有 API。见 `frontend/src/pages/SourcesPage.tsx:165`、`bank/edit.py:454`、`webui/services/sources_svc.py:39`、`webui/schemas.py:242`。新来源依文件名、标题、原路径判定，强度相同且有多科时留空。物理章节兜底另核教材和学科。见 `bank/metadata.py:127`。
- 增加「怎样加入原卷」折叠区。空库有显式入口，直达 `/manage/sources?guide=1` 自动展开，可复制实际一步建库命令。显示重试、留存目录和打开私有库的步骤。见 `frontend/src/components/SourceIngestGuide.tsx:10`。
- 统计页区分按来源、按题、按关联或按公式的计数。学科等可筛选的分布链接使用对应值，空值没有跳转。设置改为宽屏侧栏和窄屏页签，试选外观可即时预览，保存仍区分外观与高级字段。见 `frontend/src/pages/StatsPage.tsx:308`、`SettingsPage.tsx:203`。

## 产出物

- 上述 6 个页面、新接入指引组件、来源前后端及 `frontend/src/api/sources.ts`、`frontend/src/api/types/governance.ts`、`webui/routers/sources.py`。
- `tests/test_source_subject.py`，以及现有前端来源和设置断言。设置的 h2 断言由 D1 先写入共享 A11y 测试，D3 实际运行核对。
- 隔离目录 `.qa_d3_subject/` 包含副本、空库、私有构建、各尺寸截图、实测脚本、`evidence.json`、`dark-report.json`。仅作本机验证。

## 验收标准（给下一个角色）

1. 在项目虚拟环境运行 `python -m unittest tests.test_source_subject tests.test_source_ingest tests.test_edit`。本次 **34/34**。专门覆盖同强度歧义、缺线索、物理与数学同用苏科版、显式清空、缺省保留、自定义学科、代理字符、超长值、非字符串、影响确认与历史版本完整性。旧两步 / 一步路径均包含于来源用例。
2. 在 frontend 运行 `npx tsc --noEmit` 和对应页面、B4、T25、FixRegression 的 Vitest。类型检查通过，七个文件 **49/49**。A11y 和设置另跑 **19/19**（部分用例重叠）。新增来源行和空态断言后单跑该文件 **5/5**。
3. 对比 HTTP 首页与私有磁盘入口，确认初次交互取到 `index-D2MZgNVK.js`。在 1366×768、1024×768、390×844 实际打开四个维护子页与设置，15 组文档宽度与视口相等，浏览器 pageerror 为 0。移动端打开标签队列、预检后取消，打开公式队列、跳题再返回，重复打开来源详情并保存。初始未知来源更正为「创意写作」，取消后 API 仍返回 NULL，确认后 SQL 计 19 题。统计链接保留该值。副本另有数学 18、物理 5,455。这里的三种学科为验证用人工赋值。
4. 对零来源、零题的有效临时库，实际点击「查看接入步骤」、复制并读回剪贴板，再用方向键和 Enter 切换统计页。URL 为 `/manage/stats?guide=1`。独立设置切深色并保存后读回 true，可在高级页定位数据库路径。
5. 修复集成发现的选中标签深色对比度后，再比对私有构建和 HTTP 入口 `index-BKesC6rl.js`，运行 `npm run gate:dark -- --url http://127.0.0.1:19394`。知识点、公式、来源、统计及设置分别检查 80、111、89、117、48 个文本节点，五页零失败，全门禁零失败。最终交付库 SHA 前 24 位 `9cc5e0aede402fc6e31ffad3`。

## 我没做/做不到的

开发实测仅覆盖软件交互；没有教师受试者。全量集成与独立 G3 由主控安排。Python 文件头和共享资产清单按 A 分工在合并后统一重嵌和登记。

## 遗留风险

原文件缺来源线索时仍需教师核对。旧版独立批量补全命令还存在另一处物理章节映射（`bank/enrich.py:278`），不属于当前冻结的接入和来源编辑接口，已向主控交接。
