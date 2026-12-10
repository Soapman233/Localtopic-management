# 交接：全学科交付 / 开发集成

## 我做了什么

1. 在 `README.md:21` 写明蓝图成卷、首页命名手选新卷、侧栏向当前卷追加题的入口。在“把自己的 DOCX 加入题库”和“学科通用性”写明本机选卷、上限 32 MiB、持久来源目录、结果核对、线上管理员 CLI 和旧来源学科确认。
2. 移除 `frontend/src/components/FilterSidebar.tsx:222` 的历史固定均值，把复核计数标为全库知识点关联条数。沿 `bank/query.py:430` 核实查询调用 `bank/labels.py:140`，按知识点命名空间与复核状态统计题目和标签的关联。交付库只读查询结果为 21,522 条待复核关联，筛选栏组件测试 5/5。
3. 以 T 的实景替换 README 截图，标出交付库副本和混合样例库的区别。桌面首页及手机首页来自交付库副本。新卷命名与原学科确认来自修订 2 的独立复验。截图源目录为 `outputs/acceptance-faculty-20261209/`。
4. 更新 `AGENTS.md:123` 和唯一设计规范 §3、§4.4、§5。核实 OpenAPI 实际为 53 个路径、60 个操作。正式入口为 `index-BZEWAF45.js`，文件 23,862 B。独立冷载的 14 个静态响应体共 823,598 B，其中 JS 727,807 B、WebP 60,486 B。上一版命题首页为 9 请求、751,501 B；本版增加 5 请求、72,097 B。
5. 在 `.workbuddy-ai/build_asset_manifest.py` 登记本次交付资产，包括网页导入服务及测试、手动新卷弹窗、插画、文档、截图与交接。对 16 个 Python 交付文件更新说明或使用 `embed_metadata._process` 插入文件头，逐文件验证 AST 相同、只有一个元数据头且可以编译。项目现有脚本生成的清单共 242 项，缺失 0 项。

## 产出物

- `README.md`、`AGENTS.md`、`deliverables/设计语言与人机交互规范-2026-10-13.md`。
- `docs/screenshots/` 下共 10 张使用说明实景，原始截图与验收结论可查 [T 的报告](T-全学科界面.md)。
- `outputs/metadata/asset_manifest.json`、`outputs/metadata/asset_manifest.md`，以及本交接。

## 验收标准（给下一个角色）

- 在项目根运行 `python .workbuddy-ai/build_asset_manifest.py`。检查 JSON 的 `missing` 为空，所有 `path` 唯一，`size_bytes` 等于实际文件尺寸，`webui/static/index.html` 引用的当前脚本已登记。Markdown 须与相同 JSON 经 `render_markdown` 渲染的内容一致。
- 读取 `.qa_faculty_independent_1209/rev2_cold.log` 第一行的 `static`，分别累加总响应体和 JS 字节，与上文比对。对应生产构建内各资源的字节数应与请求明细相符。全量后端 478 项（477 通过、1 skip），前端测试 426 项（26 node:test、400 Vitest），92 组静态对比度配对通过。正式五项前端门禁均已通过。
- 用只读连接按来源 `stage,subject` 聚合来源与题目数，交付库唯一组合是初中物理 209 份、5,492 题。核对交付库 SHA-256 为 `9cc5e0aede402fc6e31ffad3ed53accd2f5416114a8bc8b741c9eac6823af598`。
- 打开 README 中的截图链接，使用交付库副本还原首页，混合库还原语文检索与数学组卷。按独立 T 的修订 2 路径复跑取消、命名建卷和原值确认，检查学科与目标卷的写入结果。

## 我没做/做不到的

冷载和整套真实交互引用 T 的独立服务实测。本交付集成复核文件身份、日志数值及文档。样例学科使用 T 制作的 DOCX，本轮没有真人教师使用时长数据。

## 遗留风险

真实新学科试卷的题型和版式可能超出现有样例。导入后应按界面显示的实际题数打开原题，核对切分、学科和公式。截图中也可能出现教师需补录的答案及元数据。
