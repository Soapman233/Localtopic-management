# 交接：教师命题工作流 / A · G1

本契约冻结于 2026-12-09，对应 P01–P07、调查基线 6de6b0f。新增能力名为「命题蓝图」。工作台、手工编辑器、预览和导出共用同一个试卷 ID。

## 我做了什么

- 核对 `bank/paper.py:415` 的快照读写开关、`:730` 的加题门禁以及 `:545`、`:641`、`:802` 的提交点，冻结一个调用者可回滚的整卷写入边界。
- 核对 `webui/auth.py:643` 按路径和方法分类的角色授权、`webui/errors.py:138` 起现有错误码与 `webui/db.py:34` 的连接模式，冻结下列三个新增操作及权限。
- 核对 `webui/services/export_svc.py:81`、`:120` 的重复准备，`webui/services/papers.py:78` 的快照陈旧判断，`webui/__main__.py:38` 的旧库迁移。治理工作包不改冻结文件。
- 核对 `frontend/src/router.tsx:68`、`frontend/src/store/paperStore.ts:26` 的路由和当前卷选择，划分三个互不覆盖的开发边界。

## 产出物

本文件为接口、事务与交付分工的冻结稿。接口均使用既有成功信封 `{"code":0,"data":...,"message":"ok"}`，以下响应示例只展开 data。

### HTTP 与页面

| 路径 | 最低权限 | 用途 |
|---|---|---|
| GET /api/blueprints/options | read | 返回全库可选题型及计数，升序，空库返回空数组 |
| POST /api/blueprints/preview | read | 用同一 SQLite 读视图生成只读预览 |
| POST /api/blueprints/create | write | 验证确认依据，原子生成或返回原卷 |
| GET /api/papers | read | 向已有每条列表记录追加数值 stale_count，现有字段保留 |
| #/workbench、#/blueprint | 应用现有鉴权 | 默认首页及蓝图；#/builder 保留原手动编辑器，#/search、#/export 与治理旧书签兼容 |

options 示例 `{"qtypes":[{"qtype":"填空题","count":30},{"qtype":"选择题","count":42}]}`。归一化两端空白，NULL、纯空白题型与「未分类」归入「未分类」。允许显式选择该项；无对应题型时预览仍可报告零候选。所有条件基于当前题库，不假设难度、章节或答案正确性。

preview 请求为以下蓝图对象，全部字段必填。

```json
{"title":"浮力练习 A","seed":"24bfd41affc94a17","sections":[{"qtype":"选择题","count":2,"score":2,"require_answer":true},{"qtype":"填空题","count":1,"score":3,"require_answer":false}]}
```

标题 trim 后 1–200 字符，seed 为 1–64 个 ASCII 字母、数字、连字符或下划线，行数 1–20，各行题型 trim 后 1–80 字符。每类最多一行，同卷不得重复题型。count 为严格整数 1–100，全卷 ≤100 题；score 为正的有限 JSON 数字，≤100，最多两位小数，求和采用精确百分位；require_answer 为严格布尔。拒绝额外字段、类型错配与不合法数值。require_answer 仅匹配去除 Unicode 首尾空白后非空的 answer。各行候选数为满足题型与答案条件的全部当前题目数，匹配后再限量；内容准入留在确认阶段。按 seed 与题目 ID 做稳定散列排名，ID 二级破同序；同库同 seed 同行得到相同顺序。前端首次进入和「换一组」产生新 seed，普通重算保留。候选不足不跨题型补选。

preview 响应示例（单行请求 1 道题，各示例字段名固定）。

```json
{"ready":true,"requested_count":1,"selected_count":1,"total_score":2,"preview_digest":"0000000000000000000000000000000000000000000000000000000000000000","sections":[{"qtype":"选择题","count":1,"score":2,"require_answer":true,"candidate_count":42,"selected_count":1,"shortage":0,"items":[{"question_id":17,"version":2,"excerpt":"一艘轮船漂浮…","source_id":4,"source_name":"八上物理卷.docx"}]}]}
```

excerpt 取锁定内容可读摘要（最多 160 字）；source_id、source_name 可 null。total_score 是蓝图要求总分，包括缺口；ready 仅表示配额齐全。preview_digest 是小写 64 位 SHA256，绑定规范化要求、各行候选数、所选顺序及所选题完整快照摘要（含来源、公式、答案等）。示例全零为格式示意。一次预览应在单一只读事务内完成；不用数据库写操作记预览。

create 请求 `{"blueprint":<上述蓝图请求>,"preview_digest":"<64位小写十六进制>","request_id":"<标准UUID字符串>"}`。响应 `{"paper_id":52,"replayed":false}`；重放返回相同 ID 且 replayed=true。前端确认前生成 UUID，同一预览的网络错误/重复点击沿用，换条件或换组使预览和提交意图失效。保存待确认请求到 sessionStorage 可覆盖响应丢失后刷新重试；仅在所属操作恢复上下文中重发，避免打开页面自动写库。成功后清空待提交，刷新卷列表、设置 currentPaperId、清空 targetSectionId，进入 #/builder。手动找题、交付检查使用原工作流。viewer 能预览，创建按钮说明权限。

| HTTP / code | 条件、用户恢复动作 |
|---|---|
| 400 / 40010 | 蓝图、请求 ID 或摘要字段格式错误；修正指出的字段。对新增 POST 的有效 JSON 结构/类型错误均用该信封 |
| 409 / 40907 | 配额仍有不足；调整要求重算。data 为当前预览 |
| 409 / 40908 | 预览证据已变化；重新预览。data 为当前预览 |
| 409 / 40909 | 同请求 ID 不同请求，或已成卷后被删除；重新发起，禁止重建旧意图 |
| 409 / 40904 | 既有内容准入阻断，沿用现有 diagnostics 错误体；展示具体题及原因，可核对或换组 |
| 401 / 40101、40102；403 / 40301 | 沿用现有鉴权模式。只增精确匹配 /api/blueprints/preview 的只读 POST 白名单 |
| 503 / 50303 | Web 正常读遇到未迁移的历史题库，返回运行启动器完成迁移的操作提示；普通读不得改库。其余存储/环境失败沿用既有分类 |

### 数据一致性、旧库与领域边界

1. 确认的领域操作在已有正常写连接上开始 BEGIN IMMEDIATE（已有显式写事务使用其锁），进入保存点。创建幂等表可用事务内单条 CREATE TABLE IF NOT EXISTS，仅首次确认需要，避免已就绪的交付库在启动或首次预览时发生变化。唯一请求 ID、规范化蓝图和 digest 的指纹、可空的 paper_id 外键 ON DELETE SET NULL 持久保存于同一库。输入合法后先查重放，再复算候选；已有卷即使后来改题也可重放。不同请求指纹或已删除卷拒绝复用。新意图先判缺口再判摘要。数据库唯一约束和写锁做到跨连接串行，Python 锁不能单独承担幂等。
2. 在同一事务内建立 papers、按输入顺序建 paper_sections（名称为 qtype，序号从 1 开始）、全卷递增写 paper_questions、保存旧编辑器认可的快照与实际版本。使用 bank.paper 默认模板、模式、状态等；复用 _snapshot_question 的 readonly=True/False 模式，允许在**确认事务**内补缺失版本行。复用 bank.export_content 的实际检查和 require_export_allowed 对「答案解析版」的规则，可在临时卷成型后调用 inspect_paper 检查。阻断、过期、SQL 故障均回滚保存点（含幂等标记），最外层调用者提交。禁止在该操作中直接调用含 commit/executescript 的 create_paper/add_section/add_questions 或迁移函数。对旧库的结构迁移必须放在业务事务外、由明确写入口执行。旧卷删除后重试不能制造第二张卷。
3. Web connect_read/read_conn 使用支持特殊字符路径的 SQLite mode=ro，保留外键与忙等待；写连接单独开启。旧库只读路径先做必要的 schema 就绪判断，不做回填。启动器沿用显式迁移；直接应用工厂启动且连接未迁移副本时可用受控的 50303 与启动器恢复途径，不得隐式迁移健康交付库。只读查询旧题缺版本时走原只读兼容快照；若旧卷缺快照，相关详情、预览、导出需保留已有可读能力和明确诊断。共享 bank 层版本陈旧规则用于旧详情和卷列表（缺题、版本为空或不同则 stale）。保持列表过滤、排序与计数；按列表成批取结果。
4. 预览、导出同步阶段从一个函数取得合法试卷、模式、模板、经现有诊断准入的快照载荷和键。保留预览缓存命中免桥接、导出格式降级、后台执行与复制前摘要重验。HTTPS/服务部署、Office 引擎和数据标注不是本轮新接口。

### 三个开发工作包

| 角色 | 独占编辑路径和职责 |
|---|---|
| D1 领域与 API | 新 bank/blueprints.py，新增 webui/routers/blueprints.py，通过 webui/routers/__init__.py 或已有 papers 路由模块接入；独占 webui/auth.py、新蓝图 API 错误映射（在新路由本地引用现有 errors 接口）、tests/test_blueprints*.py。三个新接口和上述领域行为。避开 webui/app.py、webui/errors.py、webui/db.py 和旧 service。 |
| D2 产品界面 | frontend/ 下导航、路由、工作台、蓝图、旧编辑器衔接、前端测试与真实浏览器验证。旧页可直达，默认落地、恢复最近/其他卷、核心操作可在宽窄屏和键盘使用；实质调整入口任务层次及编辑器衔接。所有前端构建用独享 outDir，最终集成再统一发布构建；保持现有门禁，按新默认落地页适配涉及旧默认路由的断言。 |
| D3 内核治理 | webui/db.py、webui/services/papers.py、webui/services/export_svc.py、必要的现有 preview/只读服务、webui/app.py、webui/errors.py、webui/__main__.py、新 bank 快照状态查询模块及 tests/test_workflow_kernel*.py。独占 .workbuddy-ai/ 资产生成配置与 outputs/metadata/，等新 Python 资产与最终前端构建实际就绪后生成清单；各 D 自己维护其 Python 文件头。 |

三方各自写 D-*.md。D1 用既有路由挂载点、D3 用应用工厂，避免编辑同一文件。生产构建统一在集成阶段运行。若需改冻结文件、字段、授权或事务契约，回报 A 重新冻结。

## 验收标准（给下一个角色）

1. 按 P02/P03 在单独副本经领域和 HTTP 对照逐题核实 IDs、版本、摘要、来源、0/1/充足候选、空白答案、重复行、分数、换 seed 与重算。读前后核实三张试卷表行数和文件 SHA。两个不同 seed 在足够大的固定候选集上实测产生不同选择。
2. P04 的版本变化、第二条插入故障、连续和并发重放均须断言探针确实触发；连接关闭重开后核对三张表、版本行与幂等记录；再测同键不同参数，以及原卷已删除后的重试。用真实在线 viewer 拒绝创建；成功卷对照 SQL 和旧编辑器。执行 python -m unittest discover -s tests 后核实完整通过情况。
3. P05/P06 独立建旧结构副本，先从直接工厂读，再经启动器恢复，验证未迁移/迁移后行为。对 read_conn 做 DDL、DML、缺文件探针；对现有卷实际 bump、刷新再比较列表 stale_count 与详情条目；同卷预览/导出检查一致，缓存、后台摘要重验仍工作。
4. P01/P07 生产构建先核对入口 chunk 身份，再使用 1366×768、1024×768 和实际折叠菜单宽度走首页→蓝图→确认→改分/手选→诊断/导出。保留截图、静态首屏请求数和字节、类型检查、全量测试及交付库哈希。报告真实导出引擎运行范围。

## 我没做/做不到的

本阶段交付架构与契约。接口未部署，示例 ID、数量和摘要用于说明格式。D 提供实测证据，T、V 从实际入口独立复验。

## 遗留风险

现有内容诊断要读取源 DOCX，历史文件移动可能造成配额已满但生成被阻断。需验证能核对原因及换组。旧卷可能有空 snapshot_json，须实际构造验证。并发提交必须跨连接测试；最终首屏体积受导航依赖与路由懒加载影响，以正式构建为准。

## G1 修订 1 · 显式采用题库新版本

2026-12-09。此项细化 P05「刷新则恢复一致」中的用户动作。旧接口见 `webui/routers/papers.py:135`、`tests/test_webui_api.py:497`，领域行为见 `bank/paper.py:1104`。保留按卷刷新、默认快照锁定及 write 权限。新增如下可选查询参数。

| HTTP 操作 | 生效行为 |
|---|---|
| POST /api/papers/{paper_id}/refresh-snapshots，无参数或 ?force=false | 沿用原行为，补刷版本仍相同的条目，跳过版本已变化的题。其旧快照、锁定版本和 stale 保持原值。 |
| POST /api/papers/{paper_id}/refresh-snapshots?force=true | 教师明确选择按当前题库版本重建该卷可匹配题目的快照；同步更新条目 question_version 和完整内容快照。返回原响应字段 paper_id、all_papers、total、refreshed、skipped_version_changed。卷外条目、条目分值、题序和分组保持原值。 |

两种调用均无请求体。成功沿用 HTTP 200/code 0，缺卷 404/40402，viewer 403/40301。无参数刷新仍由既有回归测试锁定。此处更新写入只影响给定卷；沿用原诊断、预览与导出门禁，教师采用新版本后重新预览。

D3 独占修改 `webui/routers/papers.py` 的 refresh-snapshots 函数、`webui/services/papers.py` 对应函数及 `tests/test_workflow_kernel*.py`：可选 bool 查询 force 默认 False，按给定 paper_id 转发给既有领域实现；不修改冻结的 bank/paper.py。D1 仍通过 routers/__init__.py 接入蓝图。

D2 修改 `frontend/src/api/papers.ts`、`frontend/src/hooks/usePaperMutations.ts`、`frontend/src/components/PaperPanel.tsx` 及必要的编辑器、术语与测试。为有落后条目的卷提供「采用题库新版本」入口。操作前弹出具名确认，显示卷名、落后条数，说明旧内容和答案将被题库当前版本替换，给出取消和采用两个动作。取消/关闭不发 POST；仅确认后发送 force=true，viewer 权限下不可执行。成功刷新详情、列表陈旧计数和相关预览查询，并重新锁定原导出门禁。API 客户端原有无参调用仍保持缺省语义。

架构探针使用独立临时库创建两个引用同题的卷，将答案从空编辑为 B，断言题库实际升至 v2。对卷一默认刷新得到 refreshed=0、skipped_version_changed=1；显式 force=True 得到 1、0，SQL 读取的 (question_version, snapshot.version, snapshot.answer, seq, score) 为 (2,2,B,1,2.0)，另一卷为 (1,1,null,1,2.0)。D3/T 通过 HTTP 重现这两次刷新及权限检查；D2/T 用真实界面验证取消、确认、详情与列表陈旧计数归零、重新预览。只有显式采用新题版的验收才要求版本变化后归零。

## G1 修订 2 · 候选摘要的行内公式

2026-12-09。T 发现蓝图候选 #2601 的两处数量仅显示内部标记。A 用只读连接核对：第 1 版，F1 为 3.34 × 10²²，F2 为 1.507 × 10²²，两个状态均为 OK。

**响应增量** 仅扩展 POST /api/blueprints/preview 的 sections[].items[]（包括 40907/40908 内的当前预览）。保留 excerpt 字符串和原有字段；增加可缺省的 `excerpt_formulas` 数组，元素仅 `{"fid":"F1","latex":"3.34\\times 10 ^ { 22 }"}`。latex 为 string 或 null。无任何对应项时可省略整个键。依据这次预览已加载的同一快照，按最终可见 excerpt 中的完整 ⟦F数字⟧ 精确匹配 fid、去重，仅返回被引用的映射，不含题干以外的答案、解析公式或媒体。160 字边界遇到占位符时在该标记前截断，不显示残缺标记。不改请求、权限、错误码、排序、digest 算法与成卷快照；旧客户端忽略附加字段，新客户端须兼容旧响应/暂存预览缺字段。

**界面** 普通摘要沿用文本轻量展示；含公式的摘要使用既有 FormulaText/KaTeX 及 formulaDisplay 规则，按 fid 就地呈现。仅在需要时加载公式组件，普通题不增加源码包、字体或单题详情请求。公式题也应一次预览返回所需数据；主动点击原题链接才请求详情。已知 EF01 按既有规则作为空白处理；未知私有字形保留具体码位并提示核对原题；映射缺失、LaTeX 为空或无法解析时给教师可读的核对提示，保留现有 #/question/{id} 链接。禁止将显示清洗、提示或回退文本写回原题。可在摘要局部适配现有组件，尽量保持其他页面行为。

**分工和验收** 同一 D 接 `bank/blueprints.py`、`frontend/src/api/blueprints.ts`、`frontend/src/components/BlueprintPreviewPanel.tsx` 及必要的组件与回归测试，更新资产记录并给 T 实际构建标识。用私有夹具覆盖 F2 在 F1 之前、重复引用、仅答案区的 F3、160 字切到标记、无公式、空/缺映射、EF01 和 EF0A。分别核对响应映射、浏览器 DOM、缺失时的说明和原题链接。用 #2601 的真实副本从正常蓝图入口拍摄可辨识的数量和指数，对照 SQL 确认 3.34、1.507 和两个 22 的上标，记录预览加载阶段原题详情请求为 0；用普通题验证无公式专属资源请求，旧形状响应可展示，原有成卷与响应丢失重试仍通过。T 独立核验实际构建及截图。
