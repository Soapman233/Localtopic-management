# 交接：内核与部署调查 / R

## 我做了什么

- 核实实际运行入口。阶段一从 `pipeline/stage1.py:84` 进入，阶段二 CLI 在 `bank/cli.py:78` 调用单文件事务导入。检索 Web 入口 `webui/routers/search.py:24` 走服务和 FTS 查询。组卷详情经 `webui/services/papers.py:65` 组装。CLI 和 Web 导出共享 `bank/paper.py:975` 的锁定快照载荷，CLI 在 `bank/cli.py:595` 进入 DOCX 导出，Web 单独编排缓存、校验与后台作业。
- 核实部署拓扑。启动器在 `webui/__main__.py:38` 处理数据库迁移，在第 135 行启动 uvicorn。`webui/app.py:198` 注册 API，随后从同一应用托管生产构建。独立浏览器测试应显式指向副本，先读取 index.html 的入口 JS 文件名。
- 对 `webui/db.py:34` 做临时目录探针。打开不存在的 probe.db，调用 read_conn 执行 CREATE TABLE probe，随后查询 sqlite_master 并断言计数为 1。观察到 read_conn_on_absent_created_file=True。所有临时文件由 TemporaryDirectory 回收。该结果证实当前读接口和写连接共用可写 sqlite3.connect。
- 找到两处适合收敛的业务边界。`webui/services/papers.py:78` 在 Web 层查当前题目版本并与锁定版本比较。新工作台需要“过期卷”时，应让详情和列表共享 bank 的陈旧规则，包含已删除题、空版本、版本变化。另 `webui/services/export_svc.py:81` 与第 120 行重复获取试卷、选择模式/模板、验证模板、构建载荷与拦截诊断。预览和导出共用准备逻辑可避免两条入口分歧。

## 产出物

- `outputs/handoff/R-内核重构.md`

## 验收标准（给下一个角色）

1. 对文件型副本用 read_conn 执行 SELECT，再尝试普通表 CREATE/INSERT；前者返回数据，后者应收到 SQLite 只读错误。给不存在的路径后应失败且路径仍不存在。另经 write_txn 修改测试表并重开核实。保留外键、锁与超时契约。检查旧版本库从启动迁移入口仍可升级。只读入口发现尚未迁移的库时应给出可操作的错误。
2. 若采用快照查询重构，用同一副本通过 GET 详情与工作台观察同一条目的陈旧状态。显式增加题目版本并断言行数与版本均变化；通过现有刷新快照入口后重新观察两处状态归零。
3. 若采用导出请求重构，用不存在的试卷、错误模式/模板、阻断诊断、可导卷四类输入对照两入口的响应。保留缓存命中的免桥接路径与后台执行前摘要重验。执行 `python -m unittest discover -s tests -p test_export_content_p0.py` 和 `python -m unittest discover -s tests -p test_webui_api.py`。
4. Python 交付资产先在 `.workbuddy-ai/build_asset_manifest.py:55` 的 ASSETS 登记/同步描述。`.workbuddy-ai/embed_metadata.py:209` 遇到既有文件头会跳过，所以已登记资产须核对并按生成块同步头注释。由单一 worker 处理资产清单，在正式生产构建完成后运行 `python .workbuddy-ai/build_asset_manifest.py`，核对 JSON 和 Markdown、新文件存在、路径唯一及当前入口 chunk。嵌入工具会遍历所有登记过的资产，对本轮变更应限于目标项处理，避免附带改动。

## 我没做/做不到的

- 本阶段只做代码追踪和只读边界探针，没有执行生产导出、改动产品代码、重跑阶段一或变更交付库。

## 遗留风险

- `bank/paper.py:173` 的 schema 预备函数只有当前结构满足条件时才保证零写入。将 Web 读连接设为物理只读后，要检查到处在读取时调用 ensure 的历史兼容逻辑。启动器之外直接运行应用工厂的部署也需覆盖。
- `webui/services/preview.py:68` 在后台重新读取并核对 digest；即使同步入口合并，仍须保留执行时重验。
