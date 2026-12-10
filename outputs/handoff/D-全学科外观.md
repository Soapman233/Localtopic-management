# 交接：全学科外观 / 开发 D1

## 我做了什么

- 在 `frontend/src/App.tsx:95` 重排导航、维护子项和试卷入口，用同一书标连接登录与日常界面。已有卷按自身学科进入编辑，直接点当前组卷导航可保留主动清空后的范围。`frontend/src/app/routeMetadata.ts`、`frontend/index.html` 的品牌统一为「校本题库」。
- 在 `frontend/src/pages/WorkbenchPage.tsx:46` 使用全库真实学科分面与覆盖数，在新卷、手选题、无卷和空库四种任务间提供直接入口。已有卷在文件名上点击即可继续编辑，右侧按钮可预览。图为原创的 840×560 本地 WebP，共 60,486 B。
- 在 `frontend/src/pages/LoginPage.tsx:35` 完成桌面双栏和手机单栏，错误可重试，保留 Enter 提交和带查询串回跳。`frontend/src/main.tsx:33` 现在等会话可用后再取受保护设置，未登录时采用设备浅深偏好。
- 在 `frontend/src/theme.ts:84` 与唯一设计规范更新暖白画布、蓝灰夜间画布、文字、分隔线、标题和导航的取值。展开导航有方向反馈，减少动画时随系统关闭。预览测量层与公式未添加外壳动画。
- 新增 `frontend/tests/unit/pages/WorkbenchPage.test.tsx` 三个真实 React 路由交互测试，覆盖学科传递、卷自身范围、空库和未知学科。导航与品牌断言对准按钮语义和真实文案。

## 产出物

- `frontend/src/App.tsx`、`app/routeMetadata.ts`、`main.tsx`、`theme.ts`、`index.css`，共享 `components/BankBrand.tsx`、`components/PaperSwitcher.tsx`、`components/SessionControls.tsx`。
- `frontend/src/pages/WorkbenchPage.tsx`、`pages/workbench.css`、`pages/LoginPage.tsx`、`frontend/src/assets/teaching-desk.webp`、`frontend/index.html`。
- `deliverables/设计语言与人机交互规范-2026-10-13.md`、`frontend/tests/visual/contrast-pairs.json`、导航/色盘相关测试与测试基准。
- 已渲染的首页图位于 `.qa_d1_evidence/{wide,dark,tablet,mobile}.png`。真实登录表单位于 `.qa_d1_evidence/login-1366-{false,true}.png` 和 `login-390-false.png`；原始请求与交互记录见同目录 `home-check.json`、`login-check.json`。目录仅供本机核验。

## 验收标准（给下一个角色）

1. 本机私有生产构建使用 `npx vite build --outDir ../.qa_d1_flat`；先逐字核对服务 HTML 和磁盘入口。实测 `index-BAx6d-4p.js` 23,862 B；首页 14 个静态请求、822,775 B，其中 JS 726,984 B。与旧基线比，入口增加 1,914 B，增加 5 个请求和 71,274 B。含 HTML、CSS、WebP，未计 API 与 favicon，未预载 auto-animate。在最终集成构建用新入口再次测量。
2. 浏览器 1366×768 浅/深、1024×768、390×844 四个取样，正确加载 5,492 题与 209 份来源。「物理」选项向两个主要入口传递同一 URL 查询，已有八年级物理卷从「历史」范围恢复后仍转到物理组卷。四个取样均无页面横向滚动、pageerror 或可见文字对比度失败；逐次采样文字数 35/35/26/22。两个窄屏菜单可 Escape 退出并回焦点。测试只读交付库副本。
3. 线上私有构建 `index-BCQpPehv.js` 在独立空业务库、真实鉴权库打开目标 `/workbench?subject=数学`。错误口令显示「用户名或密码错误」，同一表单以 Enter 正确登录只读账号并回到原地址。「查看接入步骤」指向 `/manage/sources?guide=1`，只读提示可见。本地版直接访问 `/login` 跳回工作区。登录前按设备配色实测 body 为 rgb(248,248,245) 或 rgb(21,26,35)，手机无横向溢出。
4. 私有数据依赖项目 venv。系统 Python 缺 fastapi，本轮起始用专用 venv 的全量 Python 测试为 465 项、464 通过、1 skip。开发期间全量前端运行 26 项 node:test + 394 项 vitest 全过。单独运行新首页、A11y 和 CodeSplitting 三份文件共 23 项全过。静态 `npm run contrast` 92/92，`gate-runtime` 与 `gate-colors` 的 failures 均为空。最新编译时并行 D3 测试文件一处 getByRole 类型错误已交给 D3 修正，由集成阶段复跑。
5. 交付库复算 sha256 为 `9cc5e0aede402fc6e31ffad3ed53accd2f5416114a8bc8b741c9eac6823af598`。集成请按同口径验当前最终源码及构建，替换 README 的旧入口说明与首页截图。

## 我没做/做不到的

D1 检查首页、外壳、空库和登录，并记录本轮开发时的构建；最终完整路由及多科端到端由 T 独立验证。未进行真实教师访谈或计时。

## 遗留风险

新图使首屏静态字节增多。移动端保留图的一段横向裁切作为插图，下方概览需滚动。已有库的无学科线索数据需要教师经来源页核对，首页不会替教师选择或推断学科。
