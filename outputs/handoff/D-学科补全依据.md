# 交接：学科补全依据 / 开发 D3

## 我做了什么

- 按 G1 修订 1 给物理章号表和物理知识点词典使用同一学科判定。旧库默认的「物理」需要原卷名称或原始路径支持。人工选择的学科和人工清空优先；各科文件名或原始路径中直接写明的年级仍可补录。见 `bank/enrich.py:281`、`:290`、`:697`、`:772`。
- 在现有幂等迁移中增加可空的 `source_files.subject_source`。教师明确提交学科时，学科值和 `manual` 在同一条 UPDATE 中写入。只预检、取消、只改年级或教材，均不新增人工学科证明。旧库预演无须新增列。见 `bank/edit.py:473`、`bank/enrich.py:403`、`:688`。
- 新上传的原卷和保留在 SHA 目录的文件只使用其原名作为路径线索。普通 CLI 原始目录仍可提供证据，真实卷首标题沿用现有解析。见 `bank/metadata.py:64`。与 D4 核对其暂存目录为 `TemporaryDirectory(prefix="qb-upload-")`。
- 补全曾将年级标为待补充时，后续人工确认物理可再次尝试章号映射。已有有效年级和标签关联予以保留。补上按文件检查的测试和旧备份差异试验的实物理前提。见 `tests/test_source_subject.py:77`、`:99` 和 `tests/test_enrich.py:277`。

## 产出物

`bank/enrich.py`、`bank/edit.py`、`bank/metadata.py`、`tests/test_source_subject.py`、`tests/test_enrich.py`、本交接。

## 验收标准（给下一个角色）

1. 修改前，用临时原卷夹具导入「数学人教版 第9章」，已存学科为数学，原年级 NULL。运行 enrich 后年级成了「八年级下册 / chapter_map」，并新增 1 条 dictionary 关联。同轮把无学科名的「周测」分别置于带「物理」的上传祖先和留存祖先，二者均误判成物理。
2. 修改后用临时库分别建立八份原卷，章号均第 9 章，文件名含「浮力」，题干含「压强」。实际执行 `bank.cli enrich --db <副本> --dry-run` 及写入，联查 `source_files` 和 `question_labels JOIN labels`。独立文件名证据物理、教师明确确认物理两组各补「八年级下册 / chapter_map」，并各补两个词。数学、旧默认物理、未知、物理化学联合卷、人工改编程、人工清空六组均为「待补充 / unresolved」，新增物理关联 0。三项人工决定的 subject_source 均为 manual，清空后对应 subject 为 NULL。此次预演的 4 条新增关联与落库一致，旧库初次 CLI 预演前后整个数据库 SHA 一致。
3. `python -m unittest tests.test_source_subject tests.test_source_ingest tests.test_enrich tests.test_edit` 实跑 **58/58**。其中额外检查上传/留存父级不能带入机器目录中的学科、教材和年级，保留原始 CLI 路径线索，已有知识点和年级在改学科后保留，没有来源证据时仍可留下章节结构。反证用的备份测试现显式确认「物理」来源确实新增关联，再检验备份与原库行数不同。
4. 本次补充开始前，全量后端实际为 475 项、474 通过、1 skip。上述 58 项是补充开发的定向验证。新增用例参加最终全量测试，由主控统一运行。结束时交付库 SHA 前 24 位仍为 `9cc5e0aede402fc6e31ffad3`。

## 我没做/做不到的

本修改覆盖补全、来源识别与人工学科留痕。Web 上传、独立 QA、Python 文件头与共享清单最后一次统一重建由对应角色负责。

## 遗留风险

历史来源只有默认学科，若其可读原名、路径都缺学科线索，批量补全会保留待补充。缺失的证据需要教师按原卷确认。

## G1 修订 2 · 教师确认历史学科

- V 在历史来源中复现「物理」原值不能在界面留下人工证明。详情新增「确认当前学科」单字段动作，行内显示将确认的原值，经来源级影响预检和二次确认才提交。草稿学科有变化时沿用改值保存。重开详情显示「教师已确认」，已人工清空的来源显示「学科待补充」。见 `frontend/src/pages/SourcesPage.tsx:195`、`:260`、`:344` 和 `frontend/src/api/types/governance.ts:170`。来源服务原本已返回人工证明，无后端改动。
- 开始时全量后端为 478 项、477 通过、1 skip。最终 `npx tsc --noEmit` 通过；`npx vitest run tests/unit/pages/SourcesPage.test.tsx tests/unit/B4Redesign.test.tsx` 共 20/20 通过，包括旧库缺字段时的显式确认、其余草稿留存、只读账号无确认入口。
- 用两份新建中性原卷、每份两道题构造隔离库，模拟历史存量「物理 / NULL」。实际浏览器所取和私有构建磁盘入口均为 `index-BZEWAF45.js`。390×844 窄屏只改年级，SQL 仍为「物理 / NULL」。在来源预检返回错误、预检在途关闭并换到乙卷、确认页取消三种情况下，均无新写入。重新打开甲卷，输入未保存的教材草稿后确认当前学科，网络 body 为 `{"subject":"物理","confirm":true}`。数据库同步为「物理 / manual」，教材仍为人教版，编辑器内仍可见草稿。重开后已确认且只展示已保存教材，随后改数学和清空分别得到「数学 / manual」「NULL / manual」。浏览器 pageerror 为 0。
- 在乙卷先运行补全，SQL 为「物理 / NULL / 待补充 / unresolved」，新建物理词关联 0。通过真实界面确认原学科后再次补全，同一行成为「物理 / manual / 八年级下册 / chapter_map」，新增关联 2 条。交付库 SHA 前 24 位仍为 `9cc5e0aede402fc6e31ffad3`。
- 本机可检查 `.qa_d3_subject/revision2-evidence.json`（实际写入请求与逐步 SQL）、`revision2-enrich.json`（同份原卷的反证）、`revision2-confirm.png`（有来源、学科及影响 2 题的确认界面）。隔离开发验证及角色权限组件回归由 D 提供，独立 G3 和正式构建验收由 T/V 负责。
