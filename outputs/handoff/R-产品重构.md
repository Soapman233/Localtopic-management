# 交接：产品重构调查 / R

2026-12-09，调查基线为 Git 提交 `6de6b0f`。

## 我做了什么

- 核对真实用户入口。`frontend/src/router.tsx:96` 挂载页面，`frontend/src/App.tsx:63` 提供工作台、检索、维护入口，`frontend/src/pages/PaperBuilderPage.tsx:168` 同时协调选题、当前试卷和布局。组卷老师已有手动选题与预览入口。
- 核对贯穿各层的能力。`pipeline/stage1.py:38` 处理源文件，`bank/query.py:530` 提供检索，`bank/paper.py:975` 生成基于快照的导出数据，`webui/routers/papers.py:150` 开放修订操作，`frontend/src/components/livePreview/ExportDiagnostics.tsx:104` 已经消费导出诊断。当前线上版在 `webui/auth.py:90` 起有角色控制。历史项目介绍中的部署与鉴权现状需要重新验收。
- 以 SQLite URI 只读访问交付库。5,492 道题，209 份来源，2 张组卷。1,673 道选择题，1,311 道填空题，628 道实验探究题，434 道计算解答题，1,345 道未分类。全库难度为「未标注」。以去首尾空白后的字段有内容为准，2,876 道有答案，3,212 道有解析。字段有内容只能证明已收录。
- 查阅国内产品操作手册、国际题库使用文档、标准化测评厂商产品资料与公开实现，比较教师的操作路径及可证明的技术选择。

## 产出物

`outputs/handoff/R-产品重构.md`。下表的技术结论限于所列版本、仓库和公开资料。

| 产品 / 案例 | 教师可以做什么 | 可核实的技术与架构 | 对本项目的启示 |
|---|---|---|---|
| 出卷网，国内 K12 | 按章节或知识点筛选，逐题加入试题篮，再预览、编辑试卷。另设细目表组卷入口 | 官方手册公开了 Web 工作流，此来源未披露后端语言、数据库及自动组卷算法 | 保留手选，补齐按教学目标和数量开始组卷的入口。[官方操作手册](https://www.chujuan.cn/help/article?id=47) |
| Moodle LMS，共享题库 | 按类别、题型和状态检索，查看版本、引用次数，在课程间按权限复用题目 | 官方主仓包含 PHP 和 JavaScript。管理员可通过题库插件配置数据列，使用权限与题目质量字段对教师可见 | 选题时呈现来历、版本和已知缺口，允许教师回到原题核实。[题库操作与版本](https://docs.moodle.org/en/Question_bank) · [官方源码](https://github.com/moodle/moodle) |
| TAO，模块化数字测评 | 可分别部署内容创作和考试交付模块，通过标准交换测评内容 | 官方产品资料明确 QTI、LTI 的用途；OAT 提供 Composer 构建包和 PHP QTI SDK。公开包反映相应组件，云服务部署拓扑未知 | 题目与组卷规则可独立于输出介质。把选题条件、候选结果、保存与排版拆为明确边界。[官方产品](https://www.taotesting.com/products/) · [构建仓库](https://github.com/oat-sa/package-tao) · [QTI SDK](https://github.com/oat-sa/qti-sdk) |

### 教师操作与实名部署案例

出卷网的双向细目表支持选用系统推荐或教师收藏的表，再预览题型、难度和知识点分布，编辑后生成试卷。这依赖题目有相应标注。本地库实测 5,492 道题全部缺难度，当前可先落地按题型、答案情况挑选以及候选短缺提示。[出卷网双向细目表](https://www.chujuan.cn/help/article?id=44)

OECD 的 PISA 2025 国家项目经理手册 §3.2.1 和 §3.3.2 记载，学校通过 TAO 平台实施测评，各国家项目组需要在平台上核对试题移植后的显示效果。这支持在本项目独立核验真实交付格式，教师能在选题、定稿和导出时指回同一份内容。[OECD 项目实施手册](https://www.oecd.org/content/dam/oecd/en/about/programmes/edu/pisa/pisa-database/survey-implementation-tools/pisa-2025/PISA-2025-National-Project-Manager-NPM-Manual-Part-1.pdf)

Google Cloud 的 OAT 客户案例披露了其云端部署架构。GKE 编排微服务，Bigtable 处理大规模实时数据，Pub/Sub 负责服务间消息，Cloud Storage 保存数据。该案例对应 OAT 的云平台；特定 PISA 考场的硬件、每个国家的部署配置及单校的资源消耗仍需单独证据。校内离线场景可以先复用“处理阶段可替换、输入和输出可追溯”的分工。[Google Cloud 客户案例](https://cloud.google.com/customers/openassessmenttechnologiestao)

### 建议产品方向

本校历史 Word 卷往往缺难度和章节，但已有可回溯的源文件、具体题目、公式和版本。可提供“先说明出卷条件、先看实际候选和缺口、确认后生成可编辑卷”的路径。题型、数量和答案收录情况可直接核实。候选不足时显示原因和差额，保留手动挑选，进入已有快照、诊断和定稿链路。差异化在教师能验证的一组连续操作，单独的搜索框、预览和 Word 下载已是已有能力。

当前依赖声明为 React、TypeScript、MUI、TanStack Query、Zustand、KaTeX、Vite，服务端为 FastAPI、Pydantic、SQLite，Windows 导出使用 Office COM。建议围绕建卷规则与教师工作流调整边界，保留经过验证的中文检索及公式管线。技术选型关注本校离线数据和可编辑文件的交付条件。

## 验收标准（给下一个角色）

- 在项目根目录执行 `git show 6de6b0f:frontend/src/App.tsx`、`git show 6de6b0f:webui/routers/papers.py`，核对已有导航、修订接口。产品验收须指出新增动作从哪个正常入口触发。
- 以 `sqlite3.connect("file:outputs/bank.db?mode=ro", uri=True)` 执行 `SELECT qtype, count(*) FROM questions GROUP BY qtype`、`SELECT difficulty,count(*) FROM questions GROUP BY difficulty` 及 `SELECT sum(length(trim(coalesce(answer,'')))>0), sum(length(trim(coalesce(analysis,'')))>0) FROM questions`，复核以上口径。
- 下游若选择按条件配题，应覆盖有充分候选、候选不足、零候选、含未知字段、取消、确认后重新打开原卷、重试，以及只读用户。确认建卷动作一律使用临时库副本。
- 对照三组外部资料逐项检查技术归属，区分 SDK、内容标准、平台功能与未公开的实现。

## 我没做/做不到的

未登录竞品付费账号，未测试竞品性能。本次只读调查未在 Word/WPS 中重新核定导出可编辑性，亦未修改项目实现或交付数据库。

## 遗留风险

题型来源可靠性和未知字段会直接影响规则配题结果。答案含有文本也可能带缺失公式。新增建卷入口若只串接“新建”与“加题”两个独立写请求，中途失败可能留下空卷；产品与架构应约定此场景的验收办法。
