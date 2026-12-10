# 交接：教师命题工作流 / D3 内核

## 我做了什么

1. `webui/db.py:34` 用转义后的 SQLite 文件 URI 区分只读与写连接，第 86 行给一次读取固定事务视图并检查必需结构。`webui/services/questions.py:52` 检查版本历史专用列。历史库从正常读入口获得带启动命令的 50303，显式启动器负责迁移。
2. `bank/snapshot_status.py:21` 以同一条 SQL 判定缺题、缺版本或版本不同。`webui/services/papers.py:44` 对列表批量统计，第 70 行为详情条目标记。`webui/routers/papers.py:136` 转发单卷可选的 force；无参数时继续锁定已变版本，显式采用时仅刷新指定卷。
3. `webui/services/export_svc.py:80` 为预览和导出统一选择设置、校验快照并计算缓存键。`webui/services/preview.py:67` 在后台读视图重验内容，仍在复制成品前检查摘要。仅请求 PDF 且 Office 不可用时，响应明确列出降级格式 docx。
4. `bank/export_content.py:212` 为缺锁定快照的历史条目生成可定位的阻断诊断，第 236 行保留 NULL 与空字符串在证据指纹中的区别。详情仍可打开，导出数据返回诊断，预览和导出在内容恢复前返回 40904。
5. `tests/test_workflow_kernel.py:24` 新增临时库和 HTTP 回归，覆盖 DDL、DML、缺文件、特殊路径、迁移、权限、两个试卷的版本锁定、空快照三种模式及预览导出的一致性。`.workbuddy-ai/build_asset_manifest.py` 登记蓝图、内核、前端新模块和回归测试。

## 产出物

- `bank/snapshot_status.py`、`bank/export_content.py`
- `webui/db.py`、`webui/errors.py`、`webui/routers/papers.py`
- `webui/services/papers.py`、`webui/services/questions.py`、`webui/services/export_svc.py`、`webui/services/preview.py`
- `tests/test_workflow_kernel.py`、`.workbuddy-ai/build_asset_manifest.py`、`outputs/metadata/asset_manifest.json`、`outputs/metadata/asset_manifest.md`

## 验收标准（给下一个角色）

项目解释器为 `C:/Users/SOAP/.workbuddy-ai/binaries/python/envs/kb/Scripts/python.exe`。默认系统 Python 缺少 FastAPI 与 olefile。本阶段在项目环境运行全量 450 项，449 通过、1 项默认跳过，耗时 87.695 秒。新增的 6 项在最终读取检查调整后独立重跑，6/6 通过。

| 检查 | 命令或实测结果 |
|---|---|
| 内核回归 | `python -m unittest -v tests.test_workflow_kernel`。临时库「物理 # 50%.db」成功读取 3 道题，普通 CREATE/INSERT 均收到 readonly，读缺失路径未建文件；写事务重开后读到 42。 |
| 历史兼容 | 在副本分别移除版本列及答案列，HTTP 返回 50303、内容指纹不变；调用 `webui.__main__.migrate_database` 后读取恢复为 200，第二次迁移返回空列表。单卷条目的 snapshot_json 改为 NULL 后三种模式均返回该条目诊断，HTTP 预览、导出均为 40904。 |
| 采用新版本 | 两张卷各含同两题，修改共享原题答案产生 v2。两列表均陈旧 1。无参数刷新报告跳过 1，显式 force=true 对目标卷刷新 2、跳过 0；目标卷答案更新，另一卷仍是 v1 的 B。列表陈旧数分别为 0、1。viewer 强制采用被 40301 拦截。 |
| 共用出卷准备 | 两入口对缺卷、非法模板/答案模式、空快照分别得到 40402、40003、40904。同参数合法请求得到相同摘要和键。引擎隔离探针验证仅请求 PDF 时的无 Office 降级。 |
| 真实生成与复制 | 另用临时库经 HTTP 建卷、加入有公式的题并执行预览，等待后台完成，再预览命中并导出两种格式。三个请求使用同一 key（e35c78a4…），1 页，DOCX 6207 字节、PDF 102786 字节。DOCX 解包发现 1 个 OMML；本探针只验证生成、缓存和输出复制。 |
| 交付库 | SHA256 `9cc5e0aede402fc6e31ffad3ed53accd2f5416114a8bc8b741c9eac6823af598`，本阶段前后相同。所有写入验证都在临时目录。 |
| 正式构建身份与清单 | index.html 的入口为 `/assets/index-CRJM4uOD.js`，21916 字节。重新运行 `python .workbuddy-ai/build_asset_manifest.py` 并解析 JSON 和 Markdown；188 条路径唯一、0 缺失，7 个入口直接引用的静态文件均已登记且字节数一致。 |

## 我没做/做不到的

本阶段未对新导出件做 Word 与 WPS 双端的改字、保存、重开，未测量多人压力。DOCX/PDF 验证产物随临时库清理。G3 的独立验收及真实浏览器操作由 T 另做。

## 遗留风险

陈旧计数描述题目版本关系：旧条目即便版本相等，也可能缺少内容快照，需通过逐卷内容诊断判断能否出卷。没有匹配题目的孤儿条目不能通过采用当前版本恢复。
