# 交接：本地 DOCX 来源接入 / A · G1

2026-12-09，依据 R-来源接入重构.md 的三个复现和 P-来源接入重构.md 的 S01–S05 冻结。命令以项目根目录为工作目录。现有 HTTP、试卷快照及鉴权契约沿用 A-产品重构.md。

## 我做了什么

- 对照 `pipeline/stage1.py:38`、`:84` 的命令、同名输出与逐文件记录，确定参数兼容、成功清单及输出隔离。
- 核对 `pipeline/segment.py:163`、`:188` 和 `tests/test_segment_fix.py:137` 的模块开关，冻结调用级选项和必要的测试迁移。
- 核对 `bank/importer.py:94`、`:121`、`:245` 与 `:392`。现有导入按 JSON 的 path 打开 DOCX 取指纹、读媒体，用同目录同 stem 配对；其单文件内部提交或回滚，错误编码在返回记录里。确定保留源字节、逐成功件调用及逐件核对的工作流。
- 核对 `bank/db.py:60` 的来源 SHA 唯一约束与 `bank/importer.py:239` 的 FTS 写入；接入结果直接服务于原有关键词检索与蓝图，沿用原题、来源与版本 ID。

## 产出物

本文件。初版沿用既有 import_file；修订 1 已获得本次来源凭据核验的 bank/importer.py 限定授权，bank/cli.py 继续调用共享入口。

### 命令、输入和凭据

**一步命令** `python -m bank.ingest <DOCX或目录> [<DOCX或目录> ...] --db <SQLite路径> --work-dir <持久工作目录> [--filter-table-numeric] [--timeout 秒] [--limit 数量] [--quiet]`。--db 和 --work-dir 必填；支持全新私有库与已有正常库。示例 `python -m bank.ingest ".\原卷" --db ".\我的题库\bank.db" --work-dir ".\我的题库\来源"`。说明如何从原有设置或环境选择同一个库再进入找题。保持既有离线依赖。命令处理正式交付库时适用项目已有的备份及 verify_backup(original, backup) 约定；开发/测试只用私有库。

**原命令** `python -m pipeline.stage1 <输入...> [--out 目录] [--limit 数量] [--timeout 秒] [--filter-table-numeric] [--quiet]` 保持参数、默认 out=outputs/preprocess、timeout=10、limit=0 和切分结果。原 `python -m bank.cli import <目录或配对的questions.json> --db <数据库>` 继续支持历史文件；旧格式没有可信指纹时仍只能使用既有规则。新正式入口不读取历史 JSON 批次。单个文件、递归目录、同名不同子目录均支持；跳过 Office 锁文件，对输入中的工作目录/受管原卷缓存停止递归，防止第二次运行把缓存当输入。显式缺失/损坏文件应记录失败；完全没有可消费输入退出码 2。原选项 limit 按输入目录生效，目录排序稳定。

**退出码** 有有效处理对象且全部成功为 0；任一文件失败为 1，继续其他独立文件（部分成功仍返回 1）；参数错误或无输入为 2。两条解析命令均需该行为。--quiet 只收起进度，保留失败原因、最终结果与报告位置。

### 批次、结果与读写边界

1. 每次运行分配唯一 batch_id，处理清单载明选项、原输入绝对路径、批次及每份文件结果。为不同来源分配互不相交的产物目录，目录内使用同 stem 的 scan/questions JSON。仅在**两份完整产物**均写入后将记录标为 OK。中断后的临时文件与历史批次不能进入新批的消费列表。保留原 stage1 汇总 `<out>/_summary.json` 的既有计数和 records/output 字段（准确键名为每条 records[].outputs），经临时文件替换发布；给出本批可单独传给旧 bank.cli import 的实际目录或具体 JSON 路径。若保留多个批次，使用清晰的本批目录做兼容入口，不把含全部历史的父目录写成导入命令；已有任意目录中的用户文件不能被整目录删除。旧库兼容只依赖普通配对 JSON。
2. 新入库命令为原卷保留持久副本，按实际被复制的内容计算完整 SHA-256；处理路径保留原文件 basename，便于既有元数据提取与检索。存储工作目录属于题库资产，命令与 README 要说明保留。清单分别记录 original_path 与 retained_path，源位置由二者映射。扫描、切分、导入 SHA 及 media 哈希都使用同一份留存原卷；写入 JSON 的 path 为留存绝对路径。单独运行 stage1 也须保证本批配对产物与来源可对应；可共用同一份快照逻辑。不能对尚未锁定的原路径只做导入前后两次校验而仍让导入器在中间重开不稳定文件。罗列输入前后、并发同名、同一文件来自多个输入均不能造成覆盖；保持已发布的有效来源字节。
3. 原 segment(doc)、process_file(path, out_dir, timeout, verbose) 默认调用兼容，各追加关键字选项 filter_table_numeric=False。stage1 CLI 和新命令按调用传递。移除 FILTER_TABLE_NUMERIC 可变全局状态与生产代码对它的读取；原测试中通过修改全局制造开关的断言改用显式参数，保留原反例。
4. 新命令只消费本次成功记录，逐件检查路径、留存 DOCX 完整 SHA、配对 JSON 均存在且属于该件，再调用 import_file。发生单文件错误时不计成功，其余文件继续。按完整 SHA 和真实库记录识别已入库，重复操作保留老师已编辑的题号、内容和版本；原样重跑及修复坏件后的重试都不能重导已成功的来源。同字节副本作为一个来源。若成功解析而过滤后为 0 题，显示 0 题并区分初次成功和已存在。解析的条数、首次新增数和库内实际题数分别取值，不用一个计数冒充三者。库内来源与保留文件 SHA 一致时才能宣称可追溯；已有来源如指向失效原卷，应提供可操作的来源错误或用同 SHA 留存原件修复其关联。无需引入命题、题型或答案推测。
5. 新命令在 `<work-dir>/batches/<batch_id>/result.json` 写 UTF-8 最终报告，标准输出给出路径；支持中断后重跑原命令，用数据库中已成功来源恢复。顶层固定字段 `batch_id, db_path, records`，records 的固定字段为 `original_path, retained_path, sha256, status, parsed_count, new_count, stored_count, source_id, error`。status 取 `imported`、`existing`、`failed`。未知的路径、摘要、source_id、计数用 null，new_count 在无写入时为 0；成功 error 为 null，失败 error 为可理解的原因。已存在且跳过解析时 parsed_count 可 null。SHA 字段为完整 64 位小写十六进制。终端逐份显示原路径、状态、实际题数，失败含原因及重试方式。其他传回导入器的信息可追加，无须新增 HTTP 或修改 SQLite 表。

示例单件成功结果：

```json
{"batch_id":"demo","db_path":"D:/题库/bank.db","records":[{"original_path":"D:/来源/A/物理.docx","retained_path":"D:/题库/来源/store/demo/物理.docx","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","status":"imported","parsed_count":3,"new_count":2,"stored_count":2,"source_id":1,"error":null}]}
```

### 工作分配

| 角色 | 独占交付 |
|---|---|
| D 来源 | pipeline/stage1.py、pipeline/segment.py、必要的 pipeline 批次模块、新 bank/ingest.py、README.md 的来源初始化段、pipeline/README.md，tests/test_segment_fix.py 与新 tests/test_source_ingest*.py，写 D-来源接入重构.md。若另有 Python 资产，交给资产负责人登记准确路径/描述，并保持文件头。README 仅改来源段，保留其他在途改动。 |
| D 资产集成 | 单人负责 .workbuddy-ai/build_asset_manifest.py、嵌入和 outputs/metadata/asset_manifest.json/md；新建、修改 Python 资产合并登记，与正式构建入口同批核对。 |
| T / V | 单独构造材料、复现前后行为；取独立库真实浏览器入口、SQL、源文件字节与可检索的 FTS 结果比对，区分外部渲染证据。仅写各自交接与私有 QA 产物，不改生产实现或交付数据。 |

## 验收标准（给下一个角色）

1. S01/S02 两份同名不同 SHA DOCX 经一步命令独立入库。比较逐题 source_id、SHA、实际标记、版本、FTS，确认重跑为 existing，并且经过老师改题后重跑仍保留新版本。按新工作目录报告选择目标库，用 UI 搜索、蓝图确认、重新打开卷核对题目。
2. S03 污染反证：向同一工作根放旧产物，把 B 改坏并断言字节已变；针对新的空库跑 A+B，退出 1，A 可查，损坏 SHA 下无来源/题目。修复 B 后再跑，A 不重复，B 入库。另在解析后改写或移走**原输入**，断言数据库 SHA、题文、媒体均与留存副本一致。按程序明确打印的本批路径，用旧导入器独立导入新库，结果与本批成功件对应。
3. S04 用含 0.30 表格的同一 DOCX，显式交错并直接调用 stage1/segment 验证旧默认、显式过滤和再次默认三者，解析数 3/2/3。加入重复输入以及输入目录覆盖工作目录反例。
4. S05 执行两条旧命令处理正常单文件，再对历史无指纹配对 JSON 验证仍可导入。取合法含图片或公式的真实来源，核对 source_files.path 存在且摘要匹配、images.sha256 对应 ZIP 内 word/media，或者真实 formulas.fid 对应扫描产物。题库/原预处理资产不得写入，交接报告附正式全套测试及保护资产校验结果。

## 我没做/做不到的

仅交付接口和数据边界设计。本次不要求改写历史 JSON 或推知其未记录的指纹。

## 遗留风险

按历史规则手工把跨代 JSON 文件夹递归交给旧 import 命令，旧格式无法证明每个文件与当时原卷一致。新命令使用明确成功件与持久留存的源字节；源文件缓存需随私有题库一并保存。批次级状态与每文件 SQLite 提交有时间差，进程中断后以数据库实际来源恢复。

## G1 修订 1 · 来源分类与已有来源接管

2026-12-09。V 在「高中/数学/周测.docx」重现了工作目录词汇串入学段、学科的回归；另以旧库来源复现了 ingest 成功返回 existing 后移走外部原卷，成卷仍因 source_unavailable 被阻断。两项均纳入交付，原有 CLI 参数、退出码、报告字段与数据库结构保持兼容。

1. **分类依据**。对于本轮新发布的留存件，`bank.ingest` 以及 `pipeline.stage1 → bank.cli import <本批目录或文件>` 应与旧版直接在原输入上提取的教学元数据相同。既有「文件名→文档标题→原输入路径」优先级及默认值继续沿用。仅用于推断的路径为本次提交的原卷绝对路径；来源表 path、JSON path、哈希与媒体核验继续使用留存原卷。原路径只作文本证据，解析和导入不需要重新打开它。新建库或未见过该 SHA 的来源才能进行首次分类；已存在来源保留教师维护的所有字段。
2. **跨两种入口的来源凭据**。用户已明确授权本轮修改 bank/importer.py 的来源校验。新发布的 .questions.json、.scan.json 两份文件顶层均含 `original_path`（本次原输入绝对路径）、`path`（实际扫描留存件绝对路径）、`source_sha256`（对应留存字节的完整 64 位小写十六进制 SHA-256）。process_file 保留旧调用方式，直接调用可将其输入路径作为 original_path，批处理显式传原输入。凭据属于每次生成的配对 JSON，同 SHA 同名不同原目录可共享留存字节，不能覆盖先前批次的来源分类。分别导入不同新库时各用本次原路径；导入同一库时保留首次分类及后续人工修订。

   所有入口经过 import_file 的同一套校验，包含遇到已有 SHA 时对送入该函数的包的校验。新格式任一件含 original_path 则要求两件均存在且含三个字段、字段格式正确、规范化后的两条路径逐一相同、两份 SHA 相同并与实际读取的 DOCX 字节一致。原路径用于 metadata.extract 推断，path 用于 source_files.path、指纹和媒体。原文件已移动时仍可用留存件导入。取 SHA、检查 DOCX、计算包内图像哈希须基于同一份打开的字节，避免按路径分三次重开产生错配。拒绝无法读取的声明源、坏 ZIP、缺或无法解析 word/document.xml 以及媒体读取错误；不得将损坏文件当作无图有效来源。无效包返回现有单文件 ERROR、整批退出 1、继续其他文件，失败项不得留下半文件或 FTS 记录。

   只有 source_sha256 而无 original_path 的过渡格式仍检查原件和所有已记录的 SHA，不回退 JSON 哈希以掩盖缺源或不一致；由本项目早期双方均有 SHA 的配对若丢失配对件，也应失败。全无来源 SHA 的历史 JSON 保留原有读取方式；若实际路径尚存须确认为可读 DOCX，已损坏时拒绝。历史无凭据且原卷缺失的既有 JSON 哈希兜底，只能证明 JSON 自身；即使当前路径有结构有效的 DOCX，也无法识别历史解析后被替换成另一份有效 DOCX 的情况。需明确该兼容边界，不把未记录历史信息冒充核验成果。原路径与来源摘要是处理时的关联证据，不是对任意手工重写 JSON 内容的签名。
3. **已有来源接管**。在 ingest 的逐来源写事务内，SHA 命中时核实当前持久工作目录中的留存字节（完整 SHA），将 source_files.path 指向该有效原件。即使库中外部旧路径此刻仍存在且字节正确，也要完成切换。若现有关联本身即为当前工作目录内核实可用的受管原件，可复用；成功记录 retained_path 应与最终关联一致。existing 的数据库变更只允许该来源的 path；其 ID、文件名、题文、题号、教师分类、版本、题目/公式/图像记录和试卷快照均保留。失败须回滚本次 path 变更。重试时仍按 SHA 幂等，无须改写其它来源或重新判定其分类。数据库和当前工作目录按原位置保存后，可移走外部原输入继续检索、核验和成卷。

**分工** D 来源负责 pipeline/stage1.py、必要的 pipeline/source_batch.py、bank/importer.py（本次来源校验）、bank/ingest.py、来源回归测试及使用说明与 D 交接。沿用 bank.metadata.extract 的原分类规则，不引入侧车/全局路径映射。资产由集成负责人串行更新。T/V 使用独立临时库及与开发不同的输入和干扰目录。

**验收 S06**。使用中性标题/题干的 `高中/数学/周测.docx`，分别以含「初中/物理」和「历史」的目录留存，两种命令向独立新库导入，SQL 核对均为高中/数学，path 指向留存件且 file SHA 正确。相同字节复制到「初中/历史/周测.docx」，共用同一 store，先后取得两套配对 JSON 后反序导入各自新库，两份分类应各自正确。变造凭据并确认落盘，再经旧 CLI 导入故意损坏的新格式配对项，应失败且目标库无其来源和题；普通历史 JSON 对照成功。重跑原输入应可恢复。

**验收 S07**。在副本用历史方式建库，确认源 path 正指向现存外部 DOCX，预先保存人工修订题与人工来源字段。经新命令导入，核对 result=existing、新增=0、原 source_id 保留且 DB path==retained_path、仅该 path 改变；确认留存 SHA。将外部原卷移到另一位置并断言旧路径确已消失，重开数据库再检索、按该题蓝图预览并确认成卷或用内容门禁核验来源，检查已无 source_unavailable；对适合成卷的夹具须实际成卷。重跑和不同工作根接管不得覆盖人工修订。

**验收 S08**。取两份结构有效且包含不同标记/媒体的 DOCX。对当前 JSON 配对逐一注入 scan 与 questions 来源字段分歧、删字段/删配对、相同声明 SHA 下替换 path 对应字节、两份 JSON path 改指另一件 DOCX 但保留首次 SHA、留存件消失。每次断言变造实际成功，原 CLI 的单文件/批次入口均拒绝错误项；一步入口经共享导入器也须对确实送到该层的错配做回滚。用没有原始 SHA 的普通历史包验证合法源可读、损坏或假 ZIP 失败、读取现存有效原卷时不承诺识别历史换卷；明确测试覆盖的来源证据层次。
