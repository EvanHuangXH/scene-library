# Phase 3 实施计划（上传向导 + 展示层）

> 项目：scene-library · 2026-12-09
> 上游：设计文档 docs/superpowers/specs/2026-12-08-phase3-upload-design.md（用户 2026-12-09 批准，含 §9 评审修订）
> 状态：待用户批准

## 0. 总览

按依赖序 8 个任务组（T0–T7）。T0 由用户完成（密钥不进对话）；T1–T5 开发；T6–T7 验证部署。

原则：
- **TDD**：纯逻辑（T2）用 Node 内置 `node:test`（Node 26 原生跑 TS，零新依赖；如 type-stripping 遇阻，退化为 scripts/ 自检脚本风格）。路由层无测试框架，红绿 = 先写"未登录 401 / 参数非法 400"的 curl 断言脚本（沿用 `scripts/verify-rls.mjs` 风格），再实现；UI 层用手动清单（§T6）。
- **YAGNI**：不新增依赖；不实现断线续传/孤儿清理/批量 zip（backlog/Phase 5）；拖拽用 HTML5 DnD + ↑/↓ 按钮，不引库；sharp 本期无新用途（浏览器 canvas 出缩略图）。
- **DRY**：鉴权抽 `requireApiUser()`（auth.ts）；R2 工厂 + presignPost/presignGet 收在 `src/lib/r2.ts`；签名封面注入走同一 helper。

## 1. 任务清单

| # | 任务 | 产出 | 验收标准 |
|---|------|------|----------|
| T0 | 前置（用户操作） | R2 bucket `scene-library` + CORS；Vercel env ×4；本地 `.env.local` | bucket 可访问；本地 `npm run dev` 能跑 |
| T1 | `src/lib/r2.ts` | S3 客户端工厂 + `presignPost()` + `presignGet()` | 服务端可签发；本地 env 缺失时给出明确报错 |
| T2 | 纯逻辑 `src/lib/upload-logic.ts` | code 生成、key 前缀校验、contentType 允许集、入参卫生（UUID/seq/扩展名）、1:1 比例软校验 | `node --test` 红绿全绿 |
| T3 | API 路由 ×5 | presign / finalize / psd / publish / cards + `requireApiUser()` | 未登录 401、非法参数 400、成功路径脚本断言通过 |
| T4 | 上传向导前端 | `upload-wizard.tsx` + `upload/page.tsx` 重写 + 上传台 CSS | 手动清单：拖图→直传→排序→草稿/发布全通 |
| T5 | 展示层 | detail 页签发注入、卡片封面真实图、recent-viewed 改 cards 接口 | 种子套图仍 picsum；新套图显真实图；他人 draft 不可见 |
| T6 | 验证 | `scripts/verify-upload.mjs`（E2E 断言脚本）+ 手动端到端 | 场景1-1 全流程 + RLS 回归通过 |
| T7 | 部署 | Vercel 上线 | 线上验收通过；占位 toast 全消失 |

## 2. 各任务细节

### T0 前置（用户操作）
1. R2：建 bucket `scene-library`；CORS 规则 origins = `https://www.loveart.top`、`http://localhost:3000`；methods GET/POST/PUT/HEAD；ExposeHeaders ETag。
2. Vercel env：`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET_NAME=scene-library`。
3. 本地 `.env.local`：Supabase 公开变量（`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`）+ 上述 R2 四个变量（密钥用户自填，不发给 Claude）。
4. 依赖已 `npm ci`（Next 16.3.6）。

### T1 `src/lib/r2.ts`
- `getR2Client()`：从 env 读 4 个变量构造 S3Client（缺任一则 throw 带变量名提示）；`endpoint: https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com`；region `auto`。
- `presignPost({ userId, setId, key, contentType, maxBytes, expiresIn=600 })`：`createPresignedPost`，单一 `["eq","$Content-Type",contentType]` 条件 + `content-length-range`。
- `presignGet(key, expiresIn=3600)`：`getSignedUrl`，供画廊/封面统一 1h。
- 纯服务端使用（仅 route/server 组件 import）。

### T2 `src/lib/upload-logic.ts`（TDD 红绿，`node --test tests/upload-logic.test.ts`）
纯函数清单（从设计 §5 修订版抽取，先写测试再实现）：
- `generateSetCode(productCode, count)`：`BL-001`+4 → `BL-005`（去尾部 -NNN 得前缀，3 位零填充 count+1）。
- `isOwnKey(key, userId)`：startsWith `uploads/{userId}/`（**含尾斜杠**，防 `{uidA}2` 混淆）；同时校验 key 不允许 `..`、以 `uploads/` 开头。
- `checkContentType(kind, contentType)`：sq 允许 image/jpeg、image/png、image/webp；psd 允许 application/octet-stream、image/vnd.adobe.photoshop。
- `isUuid(id)`、`isPosInt(seq)`、`checkExtension(kind, filename)`：sq/th/psd 扩展名白名单。
- `checkAspectRatio(width, height)`：偏差 >2% 拒绝（finalize 软校验复用）。

### T3 API 路由（每个先写失败断言再实现）
前置：先读 `node_modules/next/dist/docs/` 中 route handler / params / cookies 指南（AGENTS.md 警示；现有 `admin/invite/route.ts` 是基线，`sets/[id]/page.tsx:6` 示范 Promise params）。

- `src/lib/auth.ts` 增 `requireApiUser()`：`getUser()` → 无 user 返回 `NextResponse.json({error:"未登录"},{status:401})`（区别于现有 redirect 版 `requireUser`）。
- `GET /api/upload/presign`：requireApiUser → 卫生校验（setId UUID、seq 正整数、kind ∈ {sq,psd}、filename 扩展名白名单、contentType 对照允许集）→ key = `uploads/{uid}/{setId}/sq-{seq}.jpg` 或 `psd.psd`（扩展名取自 filename 白名单映射，th 由向导端自拼 sq 对应 `.webp`？——**否**：th 也走 presign，kind 增 `th`，key = `th-{seq}.webp`）→ 返回 `{key,url,fields}`。
- `POST /api/upload/finalize`：requireApiUser → product 存在且 active → 全部 key `isOwnKey` → HEAD 每个 sq+th 对象存在 → 事务：`scene_sets` upsert（ON CONFLICT(id) DO UPDATE，仅 status=draft 且 designer_id=user.id，RLS 兜底）+ DELETE 该 set 旧 scene_files + INSERT 新行（sq 按数组序 scene_number=i+1、含 thumbnail_path；psd 行 scene_number=null）→ code = `generateSetCode(product.code, count)`（count 查该 product 现有套图数）→ 返回 `{id}`。
- `POST /api/sets/[id]/psd`：owner 校验 → HEAD 存在 → upsert `ON CONFLICT (scene_set_id) WHERE type='psd' DO UPDATE SET storage_path=..., filename=..., size=...`。
- `POST /api/sets/[id]/publish`：owner 校验 → scene_count≥1 → `update status='published'`。
- `GET /api/sets/cards?ids=`：requireApiUser（layout 守卫不覆盖 /api）→ ids ≤20 且为 UUID 列表 → 查可见套图（published 或 designer_id=user.id）→ 附每 set 首张 sq 缩略图的 1h 签名封面 → 返回卡片数组。

### T4 前端上传向导
- `upload/page.tsx`（RSC）：查 products（active=true，传 id/code/name/name_zh）→ 渲染 `<UploadWizard products={...}/>`。
- `upload-wizard.tsx`（"use client"）：按设计 §5.4 交互实现。要点：
  - 进入即生成 setId（crypto.randomUUID）。
  - 拖入方图 → createImageBitmap 校验 1:1（>2% 偏差拒绝+toast）→ presign(sq) → XHR 直传（进度条）→ canvas 生成 512px webp（quality≈0.8）→ presign(th) 直传。
  - 列表 HTML5 DnD 排序 + ↑/↓ 按钮；序号 badge 实时重算；可删除。
  - PSD 独立拖放区（单文件）。
  - 表单：商品下拉（必选）、名称/中文名、format radio。
  - **存草稿 / 发布** → finalize → `router.push(/sets/{id})`；失败 toast；卸载 revoke 全部 objectURL。
  - 上传中关页：仅 R2 孤儿（backlog 清理），无脏数据。

### T5 展示层（真实图替换占位图）
- `sets/[id]/page.tsx`：查询 scene_files（含 storage_path/thumbnail_path）→ 逐对象 `presignGet` 注入 props。
- `scene-set-detail.tsx`：画廊 tile/灯箱用真实签名 URL；无文件种子套图继续 `scenesFor()`；作者视角加 **补传 PSD**、**发布**（草稿）按钮；`<img onError>` 回退 picsum；下载/编辑 toast 保留（Phase 5）。
- 封面：新增 helper（如 `src/lib/covers.ts`）——批量按 set id 查首张 sq（scene_number 升序第一条）+ 签名；`scene-set-card.tsx`、`my-sets-grid.tsx`、首页/搜索/商品页共用；`cardSelect` 扩展同查询；`placeholders.ts` 回退逻辑保留。
- `recent-viewed.tsx`：localStorage 只存轻量元信息 → 渲染时调 `GET /api/sets/cards`（带签名封面 + 可见性过滤，堵他人 draft 泄漏）。
- 全程勿用 `scene_sets.psd_storage_path` 列。

### T6 验证
- `scripts/verify-upload.mjs`（沿用 verify-rls.mjs 风格，.env.local 读参）：断言矩阵——未登录 presign 401；非法 setId/seq/contentType 400；lisa-seed 登录 presign 成功且 key 含 `uploads/{lisa.id}/`；finalize 他人 key 被拒；sophia 无法 publish lisa 的 draft；cards 不含他人 draft。
- 手动端到端（lisa-seed）：场景1-1 七张方图 → 排序 → 发布 → 首页/搜索/详情显真实图 → 再传一套存草稿 → my-sets 草稿 tab 可见、sophia 不可见 → 补传 PSD → psd_present 翻转 → 验证后按测试数据政策硬删草稿/回收站测试套。
- `npm run lint` 全绿；`npm run build` 通过。

### T7 部署
- 同步 GitHub（本机无 git：改动文件打包/由用户推送）→ Vercel 自动部署 → 线上重复 T6 手动清单 → 占位 toast（上传页文案、下载/编辑按钮）全部消失。

## 3. 顺序与依赖

```
T0（用户） ──┬─→ T1 → T2（可并行，T2 不需 env）
             └─→ T3（依赖 T1）→ T4（依赖 T3 presign/finalize）→ T5（依赖 T3 cards/finalize 数据）→ T6 → T7
```

T2（纯函数）无外部依赖，T0/T1 未就绪时可先行。

## 4. 风险回退

| 风险 | 回退 |
|---|---|
| Node 26 原生 TS + node:test 异常 | 退化为 scripts/ 自检脚本（mjs 重写断言） |
| R2 env 未就绪阻塞 T3 联调 | T2/T4 UI 先行；T3 用 mock env 走 400 分支 |
| Next 16 route handler 指南与认知不符 | 以 `node_modules/next/dist/docs/` 为准，必要时调整实现并回写本计划 |
| 本地无 git 同步丢改动 | 每个任务完成即整理改动清单（.planning 记录），T7 打包同步 |
