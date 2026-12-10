# 交接：现状与参考 / 研究员

## 我做了什么

1. 核对 13 个页面组件及入口。工作区、按题型拟卷、找题、题目详情、组卷和预览组成命题流程。维护容器包含知识点复核、公式复核、来源、统计四个子页，设置和线上登录各自独立。旧书签转发保留查询串，维护子页使用二级标题。入口见 `frontend/src/router.tsx:36`、`frontend/src/pages/DataMaintenancePage.tsx:20`。
2. 定位专科品牌。HTML 初始标题、应用栏、各路由标题均固定写「初中物理」，拟卷示例使用物理；找题已经具备真实学科分面，详情可以显示归属，来源列表在多学科库仅汇总有哪些学科，逐行缺少学科区分。统计页学科分布的点击回调丢弃了选中的学科。见 `frontend/index.html:6`、`frontend/src/App.tsx:238`、`frontend/src/app/routeMetadata.ts:2`、`frontend/src/pages/BlueprintPage.tsx:162`、`frontend/src/components/FilterSidebar.tsx:38`、`frontend/src/pages/SourcesPage.tsx:413`、`frontend/src/pages/StatsPage.tsx:324`。
3. 以 SQLite URI `mode=ro` 按来源学段、学科汇总，唯一组合为初中物理，209 份来源、5,492 题。检索可以按来源学科过滤。蓝图只接收标题、随机种子和各大题题型/配额/分值/答案要求，选题遍历全库，当前接口没有学科条件。导入时未识别的学科会回退为物理。见 `bank/query.py:26`、`bank/blueprints.py:53`、`bank/blueprints.py:87`、`bank/blueprints.py:125`、`bank/metadata.py:126`。
4. 核对既有动效。暖路由、安全页面、系统允许动画三者满足才切换淡入淡出。结构预览测量层与列表拖拽需要保持稳定。既有设计规范 §2.5、§2.6、§3.5、§4.4 包含扁平层级、减少动画、键盘及首屏预算。见 `frontend/src/app/routeTransitions.ts:8` 与 `deliverables/设计语言与人机交互规范-2026-10-13.md:148`。

### 设计参考与应用

- 国内 Ant Design 用动效指明操作结果和层级变化，离场反馈应简短。可用于导航选中、筛选展开和列表增删；使用项目现有动效令牌。 [Ant Design 动效](https://ant.design/docs/spec/motion/)
- 英国 Oak National Academy 的教师入口提供学段、学科浏览以及搜索。适合迁移的是让真实学科成为直接可见的找题条件，多科来源可在列表中直接区分。 [Oak National Academy 教师资源](https://www.thenational.academy/)
- GOV.UK 对多任务流程使用动词、明确次序和可访问的完成状态。可用「找题」「按题型组卷」「继续编辑」区分教师意图，配额、配题预览与确认成卷分别放在相应步骤。 [GOV.UK 多任务模式](https://design-system.service.gov.uk/patterns/complete-multiple-tasks/)

## 产出物

- `outputs/handoff/R-全学科界面.md`

## 验收标准（给下一个角色）

- 用自建含语文和英语的临时库或网络夹具，验证学科筛选、刷新保留、切换及清除，核对命中题目的实际来源。进入来源列表，能把每一份文件与学科对应起来。
- 蓝图如果沿用现有接口，显示从全库按题型挑选，并提供按学科手选的真实路径。若要求按学科自动选题，应先冻结可选字段及候选、数量、预览和确认的一致性契约。
- 每个页面从实际路由检查标题、主操作、键盘焦点及窄屏适配；维护子页保留父子标题层级。再对相同页面使用系统减少动态效果切换。浏览器验收前比对实际入口 chunk，记录冷载字节和请求数。

## 我没做/做不到的

本阶段调查限源码、只读数据和参考网站。尚无实际教师可用性观察，不能报告教学任务完成率或培训耗时。

## 遗留风险

「全学科界面」的达成可通过不同学科夹具验收。真实多学科导入质量还受学科回退和题型识别影响；如需要更改入库识别，需独立验收历史文件。新增视觉样式涉及预览页时应限定作用域，校验分页测量和导出前预览门禁。
