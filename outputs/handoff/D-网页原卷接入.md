# 交接：网页原卷接入 / 开发

## 我做了什么

- 在来源页提供本机选卷、显示原名与当前库、取消和确认上传。成功后展示新增数与来源总题数，可直接打开来源及真实题目。上传作业按会话及题库标识恢复，目标改变后重新确认。线上页面提供联系管理员的说明。见 `frontend/src/components/SourceIngestGuide.tsx:16`、`frontend/src/components/SourceUpload.tsx:20`。
- `POST /api/sources/import` 接收一份 DOCX、确认标记和当前库标识。服务在读表单前核验运行版本、连接对端、Host 和 Origin；校验文件实际大小、文件名、ZIP 包展开总量和正文后暂存，在作业线程内复核库标识并获取单写锁。见 `webui/routers/sources.py:30`、`webui/services/source_import.py:57`、`webui/services/source_import.py:156`。
- 提取程序化单份接入入口，与 CLI 共用交付库备份与核验、SHA 留存、重复检测、教师改动保留和入库事务。网页原卷随库保存于同目录的 `<库文件名>.sources`。见 `bank/ingest.py:112`。另行区分原卷解析错误和目录 IO 错误。现有五个冻结的 bank 文件均不在本开发包内。
- `frontend/tests/unit/pages/SourcesPage.test.tsx:78` 移除无效角色查询选项。`frontend/vite.config.ts` 的本机开发代理保留请求 Host。`webui/requirements.txt`、根目录及 Linux 依赖清单对齐已实测的 multipart 与 Starlette 版本。

## 产出物

- 后端 `bank/ingest.py`、`pipeline/stage1.py`、`webui/app.py`、`webui/routers/sources.py`、`webui/services/source_import.py`、`tests/test_web_source_import.py`。
- 前端 `frontend/src/components/SourceUpload.tsx`、`frontend/src/components/SourceIngestGuide.tsx`、`frontend/src/pages/SourcesPage.tsx`、`frontend/src/api/sources.ts`、`frontend/src/api/client.ts`、`frontend/src/api/types/core.ts`，及上述类型检查修正。
- 开发实测记录 `.qa_source_upload_1209/run-krxaszoz/result.json`、`01-confirm.png`、`02-result.png`；本机探针 `.qa_source_upload_1209/probe.py`、`.qa_source_upload_1209/limits.py`。隔离测试文件不入版本库。

## 验收标准（给下一个角色）

1. 项目 Python 运行 `-m unittest discover -s tests -p test_web_source_import.py` 得 4 项通过，含重复提交、格式错误、缺少确认、过期库、非法文件名、超限、同源/版本检查和 worker 换库清理。旧 CLI 的 `test_source_ingest.py` 共 14 项通过。前端 `npx tsc --noEmit` 通过；`npx vitest run tests/unit/pages/SourcesPage.test.tsx` 5 项通过。
2. 在新建、已迁移的零题库用浏览器从首页进入选卷。本次服务与磁盘入口均为 `index-gfOu4pZY.js`。选择和取消没有发 POST，首次确认新增 1 题，刷新后恢复本次结果。移走原文件后，点击来源、再点击题号可看到正文；留存 SHA-256 为 `90d54ef32d29d692a9f5c478bae7a2c2910e7a5e7f0b62889d407e5370b6fe0b`，与所选原卷一致。库内学科为 NULL。
3. 用领域编辑接口在副本修订题干。上传损坏文件得到可重试反馈，再次上传原卷字节，页面显示新增 0 题、来源 1 题。SQL 最终为 1 来源、1 题、题干「1．教师介入修订后的题干」、v2。对照健康端点的当前库切换到第二份副本时，点击旧结果显示换库提示，没有打开同号来源。会话中的过期作业查询得到 40405 后提示查看列表或重选。浏览器 pageerror 为 0。
4. 另起空库用真实的 33,554,432 字节合法 DOCX、无 Content-Length 分块请求上传，HTTP 200，作业完成，返回来源零题；33,554,433 与 33,619,968 字节均为 HTTP 413/code 40011。测试后交付库 SHA-256 为 `9cc5e0aede402fc6e31ffad3ed53accd2f5416114a8bc8b741c9eac6823af598`。
5. T 另用自己的原卷和临时库重做主线、线上普通教师权限、零题分支、故障恢复、运行中切换目标。主控统筹最终源码构建、全套独立门禁、Python 头与资产清单。

## 我没做/做不到的

开发浏览器样本用程序生成的 WordprocessingML，有 1 道编号填空题。该记录未测教师实际所需时间、其他学科所有原卷的切题质量。原卷留存和重复接入均使用私有库，正式交付库只读核对指纹。

## 遗留风险

格式正确也可能识别 0 题，教师须据实际题号与正文检查。作业索引保存在服务进程内；重启后可从持久来源列表查找，或重新上传同一份原卷。保留试题依赖的本地原卷时须连同题库旁的来源目录一起迁移或备份。
