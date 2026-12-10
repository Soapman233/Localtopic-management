# 交接：命题蓝图领域与 HTTP 接口 / D1

## 我做了什么

1. 在 `bank/blueprints.py:53` 实现冻结的参数与分值校验，在第 86 行统计真实题型，在第 94 行按答案收录情况筛选、按 seed 和题号稳定选题。读试配以保存点固定 SQLite 视图；确认摘要包含规范化条件、逐行候选数、所选顺序和完整快照指纹。
2. 在 `bank/blueprints.py:141` 按现有编辑器格式生成快照，复用试卷内容审计；第 165、188 行处理跨连接确认、同请求重放、删卷后的请求冲突和异常回滚。成功由外层提交。历史版本行只在确认事务里补写。
3. 在 `webui/routers/blueprints.py:41` 按十进制精确读取原始分值，在第 59 行起实现 options、preview、create；在 `webui/routers/__init__.py:25` 挂载。新增只读 POST 权限精确匹配 `webui/auth.py:121` 的预览路径。
4. 在 `tests/test_blueprints.py:31` 构造临时库、真实源 DOCX、第二条写入的失败触发器、跨连接同时确认和旧编辑器回读；第 186 行通过真实线上模式登录 viewer 并试写。

## 产出物

- `bank/blueprints.py`
- `webui/routers/blueprints.py`
- `webui/routers/__init__.py`
- `webui/auth.py`
- `tests/test_blueprints.py`
- `outputs/handoff/D-蓝图领域.md`

## 验收标准（给下一个角色）

在项目 venv 实测 `python -m unittest tests.test_blueprints -v`，8 项通过。再运行 `python -m unittest tests.test_blueprints tests.test_webui_api tests.test_auth`，92 项、91 通过、1 个原有渲染 E2E 跳过，退出码 0。

| 入口或反证 | 实测结果 |
|---|---|
| 交付库的 SQLite mode=ro 连接，标题「现场核对」、seed 为 real-preview、选择题 2×2 需答案和填空题 1×3 不限答案 | 候选各为 881、1,311，选中 #45、#3964、#1033，共 7 分，该次试配 14.1 ms。预览前后文件 SHA256 均为 `9cc5e0aede402fc6e31ffad3ed53accd2f5416114a8bc8b741c9eac6823af598`。 |
| 复制交付库到 TemporaryDirectory，按上述条件确认并提交，SQL 读取 `seq,question_id,question_version,score` | 卷 3 的三行分别为 (1,45,1,2)、(2,3964,1,2)、(3,1033,1,3)，本次确认含内容审计和 SQL 回读耗时 691.1 ms。重放返回同一卷。 |
| 临时库通过 HTTP 请求，检查 Unicode 空白/空串/NULL 答案、归并题型、缺口及非法字段 | 未分类的三个候选均无已收录答案，实际选零道；不足返回 40907；类型错配、重复题型及原始 JSON 分值 2.0000000000000000000001 返回 40010。 |
| 修改所选题版本，另在版本号相同时修改解析并提交；移除实际夹具源文件并断言路径消失 | 前两种情况均返回 40908 和当前预览；来源丢失返回 40904 且 blocker_count 大于 0，卷、大题、条目及版本行数都保持原值。 |
| 临时库删除三条历史版本，设置第二次 INSERT 的 RAISE(ABORT) 触发器，记录 SQLite 回调参数 | 探针记录 [2]；新增的试卷、大题、条目、补写版本一并回滚；外层先前更新的 section 得以保留。移除触发器后原请求生成 1 卷、2 大题、3 条目、3 版本。 |
| 独立线程在相同临时 DB 上用独立 SQLite 连接经 barrier 同时确认 | 两个返回的卷 ID 相同，replayed 分别为 false、true。再改题重放仍成功；同 ID 不同请求及旧卷删除后的重放均返回 40909。删卷后卷、大题及条目均为零，幂等行 paper_id 为 NULL。 |
| 线上模式创建 viewer、登录取凭据，在真实 FastAPI 路由直接 POST | preview 返回 200 和空库缺口；直接 create 返回 HTTP 403 / 40301，卷数为零。 |

T 可在单独库改变一个已选公式、增删同类候选、并发重放或模拟响应丢失，从详情及数据库独立核查；可从其他 seed 取出不同真实题组。上述实测仅覆盖列出的库、选题与环境。

## 我没做/做不到的

界面、旧读连接治理、资产清单、全套整合回归、Office 双端渲染和独立 T/V 由各自角色交付。D1 没有修改冻结的 bank 文件、交付库、预处理产物或公共构建目录。

## 遗留风险

- 真实库实测覆盖一个三题组合，其他题组取决于其来源文件可用性、快照与现有内容审计。确认耗时随题量、来源文件大小及读取性能变化。
- 候选计数包含所有满足题型/答案要求的题目。配额满足后，确认仍可能收到内容门禁返回的逐题问题。既有导出还会检查当前来源。
