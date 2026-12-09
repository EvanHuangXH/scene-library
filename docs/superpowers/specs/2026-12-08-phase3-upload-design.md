# Phase 3 上传向导 — 设计文档

> 项目：scene-library（场景图模板库）· 2026-12-08
> 状态：待用户批准（HARD-GATE：批准前不动任何代码）
> 关联计划：.planning/2026-12-08-phase3-upload-wizard/task_plan.md

## 1. Intent 与 Why

站点定位是"设计师**上传**、检索、下载场景套图"，目前检索链路已上线，上传是空白页。Phase 3 让设计师把真实素材（如桌面"场景1-1"：7 张 2000×2000 方图）传进库、发布，替换全站 picsum 占位图。用户已确认：**Phase 3 只做方图**（9:16 竖图后续迭代）；**PSD 有就随向导一起传，没有则发布后在编辑页补传**。

## 2. Goals / Non-goals / Anti-goals

**Goals**
1. `/upload` 一步式上传台：选商品 → 拖入方图 → 排序配对 → 可选 PSD → 存草稿/发布。
2. 方图顺序 = 场景编号（可拖拽排序、删除、预览）。
3. 文件经预签名直传 R2，不经过 Vercel 函数体。
4. 存草稿 → `status=draft`（仅本人可见）；发布 → `status=published`（首页/搜索可见）。
5. 有真实文件的套图在详情页/卡片显示真实图片（无文件的种子数据保留 picsum 回退）。
6. 作者可编辑：补传 PSD、草稿发布。

**Non-goals（本期不做）**
- 9:16 竖图上传与配对。
- zip 打包下载/批量下载（Phase 5）。
- 上传断线恢复、上传队列持久化（backlog；R2 孤儿对象清理同 backlog）。
- 套图名称等元信息修改（backlog）。
- legacy 素材迁移、多设备协同。

**Anti-goals（做成什么样算失败）**
- Vercel 函数中转大文件（PSD 数百 MB 会超时/超内存）。
- "已发布但图片缺失"（落库前必须校验对象存在）。
- 预签名 URL 可被用于覆盖他人文件（key 必须绑定用户身份）。

## 3. Constraints

- Vercel serverless：请求体 ≤4.5MB、执行时限 —— 服务端只做签发与登记。
- R2 = S3 兼容 API；`@aws-sdk/client-s3`、`@aws-sdk/s3-request-presigner` 已在依赖。
- R2 密钥只能放服务端 env（不可 `NEXT_PUBLIC_`）。
- 现有 schema 已就绪：`scene_files` 唯一索引 (set, number, type)、每 set 唯一 PSD、触发器自动维护 `scene_count`/`psd_present`（写 `scene_files` 行即可，无需手动更新统计）。
- RLS：设计师只能建/改自己的套图（服务端用 user 客户端即可满足）。
- 代码约定：`src/lib/supabase/server.ts` 的 `createClient()`；RSC 页面 + 客户端组件；`components.css` 样式体系。
- 种子数据（10 套图）没有真实文件，必须保持可浏览（占位图回退）。
- Next.js 16 有破坏性变更（见 AGENTS.md）：实施前必须读 `node_modules/next/dist/docs/` 相关指南。

## 4. Approaches（已选 A）

- **A 一步式上传台（已选）**：单页完成全部操作，收尾时一次性写库。开发量最小、与产品空态文案（"上传后点「存草稿」"）和文件夹式素材工作流一致。代价：中途关页丢上传状态（记 backlog）。
- **B 分步向导**：先建 draft 行、逐张落库、可断线续传。开发量约 1.5 倍，且产生半成品草稿。未选。

## 5. 核心设计

> 以下 4 项为 builder 评审后由设计者拍板的决定（用户无需回答）：
> 1. **`scene_sets.code` 自动生成**：finalize 时取 `product.code` 去掉尾部 `-NNN` 得前缀，再拼 3 位零填充流水号 `{前缀}-{count+1}`（如 BL-005，与库内 BL-001..BL-004 编码体系一致），表单不提供 code 输入；schema 无唯一约束，并发冲突概率极低，接受。场景标签沿用 `SC-{code}-{NN}`。
> 2. **方图比例强制**：向导端在拖入时用 createImageBitmap 读取尺寸，非 1:1（偏差 >2%）直接拒绝并 toast；finalize 对上报宽高做同规则软校验，不通过则拒绝（比例校验是 UX 规则，非安全边界，服务端不为校验下载像素）。
> 3. **草稿也必须 ≥1 张方图**：finalize 对 draft/published 统一要求 items ≥1，避免产生无法补图、只能丢回收站的死记录。
> 4. **"最近浏览"改走轻量刷新接口**：新增 `GET /api/sets/cards?ids=`，按 id 返回卡片 + 新鲜签名封面，并做可见性过滤（published 或本人，他人 draft 不返回）；localStorage 只存 `{id, name, code, updated_at}` 轻量元信息，渲染时向接口取真。既解决签名 URL 过期，也堵住"他人 draft 泄漏给同浏览器下一个账号"的隐私漏洞。

### 5.1 对象存储布局（R2，bucket 私有，读走预签名 GET）

```
uploads/{userId}/{setId}/sq-{seq}.jpg     # 方图，seq=上传流水号（非场景号）
uploads/{userId}/{setId}/th-{seq}.webp    # 浏览器生成的 512px 缩略图
uploads/{userId}/{setId}/psd.psd          # PSD（可选）
```

- `setId`：进入向导时浏览器生成 UUIDv4，同时用作 `scene_sets.id`（收尾时直接 INSERT，主键确定，天然幂等）。
- key 绑定 `userId`：finalize/补传接口只接受本用户前缀的 key，杜绝跨用户覆盖。
- **场景编号在收尾时按最终排序映射**：`scene_number = 位置 i + 1`。key 含 seq 而非编号，因此拖拽重排无需重新签名。
- 重新上传同一张图覆盖同 key（seq 复用），天然重试友好。
- Bucket 保持私有；所有读取（画廊/卡片）由服务端签发短期 GET URL。

### 5.2 上传机制：预签名直传（实施修订 v2：POST → PUT，见 §9）

- `@aws-sdk/s3-request-presigner` 的 `createPresignedPost`，字段+条件（注意：POST policy 各条件之间是 AND，无法表达 OR 白名单）：
  - `key` 锁定；`Content-Type` 用**单个 eq 条件**锁定——presign 请求带 `contentType` 参数（浏览器 `File.type`），服务端对照允许集（image/jpeg、image/png、image/webp；PSD 为 application/octet-stream 或 image/vnd.adobe.photoshop）校验后签发单一 `["eq","$Content-Type",...]` 条件，不在允许集返回 400（安全边界仍由 key 前缀 + 长度范围承担，此项只是卫生）；
  - `content-length-range`：方图/缩略图 1B–21MB（multipart 表单字段有开销，留余量防贴边文件被误拒）；PSD 1B–1GB。
- TTL 10 分钟。浏览器用 **XHR** 执行 POST（fetch 拿不到进度事件），带进度条。
- CORS：bucket 允许 `https://www.loveart.top` 与 `http://localhost:3000`。

### 5.3 API 设计（全部 requireUser；owner 校验）

| 接口 | 说明 |
|---|---|
| `GET /api/upload/presign?setId&seq&kind=sq\|psd\|th&filename&contentType` | 返回 `{key, url}`（预签名 PUT，修订 v2）。校验登录；入参卫生：setId 强制 UUID、seq 强制数字、扩展名白名单、contentType 对照允许集（§5.2）；key 强制带 `uploads/{user.id}/` 前缀 |
| `POST /api/upload/finalize` | body: `{setId, name, name_zh, product_id, format, status: draft\|published, items:[{key, filename, width, height}...], psd?:{key, filename, size}}`。服务端：①校验登录 ②校验 product 存在且 active ③校验所有 key 以 `uploads/{user.id}/` 开头（**含尾斜杠**，防 `{uidA}2` 前缀混淆）④**HEAD 每个方图与缩略图对象确认存在**（防"发布后图缺失"）⑤事务内 upsert `scene_sets(id=setId, designer_id=user.id)`（重试时 `ON CONFLICT(id) DO UPDATE`，仅 status=draft 且本人，RLS 兜底），并先 DELETE 该 set 旧 `scene_files` 行再插入新行（type=sq，scene_number=数组位置，含 thumbnail_path；PSD 行 type=psd, scene_number=null；触发器随之重算统计）⑥返回 `{id}`，前端跳 `/sets/{id}` |
| `POST /api/sets/[id]/psd` | body: `{key, filename, size}`。owner 校验 → HEAD 确认存在 → upsert `scene_files`：`ON CONFLICT (scene_set_id) WHERE type='psd' DO UPDATE` 覆盖 storage_path（重复提交不再报错；旧对象留孤儿，backlog 清理）→ 触发器自动置 `psd_present` |
| `POST /api/sets/[id]/publish` | owner 校验 → 校验 scene_count≥1 → `update status=published` |
| `GET /api/sets/cards?ids=` | 拍板项 4 的轻量卡片接口：按 id 返回卡片 + 新鲜签名封面；ids ≤20；可见性过滤（published 或本人，他人 draft 不返回） |

- 写入统一走 `src/lib/supabase/server.ts` 的 user 客户端（RLS 生效）；不引入 service role 到上传链路。
- **API 鉴权**：`src/lib/auth.ts` 的 `requireUser()` 是页面 redirect 版（`auth.ts:13`），API 路由需 JSON 401 变体（新 helper）；`(app)/layout.tsx:7` 守卫不覆盖 `/api`，cards 接口必须自带鉴权。
- 宽高：前端在配对确认时用 `createImageBitmap` 读取并随 finalize 上报（服务端不为读元数据下载大图）。
- 幂等：finalize 重试经 ON CONFLICT(id) DO UPDATE + 先删后插 scene_files 全量重建（同事务），同 setId 重复提交结果一致。

### 5.4 前端（`/upload` 重写 + 新组件 `src/components/upload-wizard.tsx`）

- 服务端页面：取 products 列表传客户端组件。
- 向导状态：`setId`、`items[{seq,filename,key,status,previewUrl,width,height,thumbKey}]`、`psd`、表单 `{product_id,name,name_zh,format}`、`saving`。
- 交互：
  1. 拖放方图（多选）→ 逐个 presign → XHR 直传（进度条）→ 缩略图列表。
  2. 列表按上传顺序排列，HTML5 拖拽排序（另提供 ↑/↓ 按钮兜底），可删除；序号 badge 实时重算（1,2,3…）。
  3. 浏览器用 canvas 生成 512px webp 缩略图（quality≈0.8）随方图一并直传。
  4. 独立 PSD 拖放区（单文件，大文件提示）。
  5. 表单：商品下拉（必选）、名称/中文名、格式 radio（current 默认 / legacy）。
  6. 底部两按钮：**存草稿** / **发布** → finalize → `router.push(/sets/{id})`；上传中/失败用现有 `toast`。
  - 卸载时 revoke 全部 objectURL。

### 5.5 展示层改造（真实图替换占位图）

- `scene-set-detail.tsx`：画廊 tile/灯箱改为真实 `storage_path` 的签名 GET URL（由服务端页面 `sets/[id]/page.tsx` 查询 scene_files + 签发后以 props 注入）；无文件的种子套图继续 `scenesFor()` 占位。作者视角新增：**补传 PSD**、**发布**（草稿时）按钮 —— 原"编辑/下载"占位 toast 保留下载（Phase 5）。
- 卡片封面（`scene-set-card` / `my-sets-grid` / 首页/搜索/商品页共用）：每 set 首张 sq 缩略图**单独查询**（scene_files 按 scene_number 升序取第一张；PostgREST 嵌入无法表达"每 set 取首张"），有则用签名 URL，无则 picsum 回退。
- 签名 URL TTL：画廊/封面统一 1h（防用户久留页面后灯箱 403）；卡片 `<img onError>` 回退 picsum，兜底缩略图对象缺失。
- `scene_sets.psd_storage_path` 列（`0001:39`）触发器不维护、全站无消费，实现一律以 scene_files(type=psd) 为准，勿误用该列。
- `src/lib/r2.ts` 新增：S3Client 工厂 + `presignPost()` + `presignGet()`（服务端使用）。

### 5.6 文件改动清单

新增：`src/lib/r2.ts`；`src/app/api/upload/presign/route.ts`、`finalize/route.ts`、`src/app/api/sets/[id]/psd/route.ts`、`publish/route.ts`、`src/app/api/sets/cards/route.ts`；`src/components/upload-wizard.tsx`；API 用 JSON 401 鉴权 helper。
修改：`src/app/(app)/upload/page.tsx`（products 过滤 active=true）；`src/app/(app)/sets/[id]/page.tsx`（查询 scene_files + 签发注入）；`src/components/scene-set-detail.tsx`；`src/components/scene-set-card.tsx`；`src/components/my-sets-grid.tsx`；`src/components/recent-viewed.tsx`（改走 cards 接口）；`src/lib/cards.ts`；`src/lib/placeholders.ts`（回退逻辑）；`src/app/components.css`（上传台样式）；首页/搜索/商品页（封面签名 URL 注入入口）。
不动：schema/migrations（零改动）、种子数据、RLS。

## 6. 前置条件（实施前需用户/运维确认）

1. 创建 R2 bucket（建议名 `scene-library`）并配置 CORS（origins：loveart.top + localhost:3000；methods GET/POST/PUT/HEAD；ExposeHeaders ETag）—— Cloudflare 账号已建（2026-12-09），bucket 待建。
2. Vercel env：`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET_NAME`。
3. 本地开发环境：Node v26.14.0 + npm 11.21.3 已装、依赖已 `npm ci`（Next 16.3.6）；git 仍缺失，本地为无 .git 源码副本，改动后需手动同步 GitHub。
4. 实施写 route 前先读 `node_modules/next/dist/docs/` 相关指南（AGENTS.md 的 Next 16 破坏性变更警示）；现有页面已示范 Promise params 模式（`sets/[id]/page.tsx:6`），route handler 沿用。

## 7. 风险与对策

| 风险 | 对策 |
|---|---|
| R2 凭据/桶未就绪 | 列为前置条件，实施第一步先打通 |
| 大 PSD 上传中断 | 单 PUT 覆盖重传即可（backlog：分片续传） |
| 拖拽排序在移动端体验差 | ↑/↓ 按钮兜底 |
| 预签名 URL 泄露被滥用 | TTL 10 分钟 + key 绑定 userId + content-length-range 条件 |
| 收尾事务与触发器竞态 | 单次 INSERT + upsert 语义；触发器幂等 |
| 缩略图生成失败（个别浏览器无 canvas 能力） | thumb 失败仅告警，原图仍可用 |

## 8. 验证方式（写进实施计划）

- 端到端：lisa-seed 登录，用桌面"场景1-1"上传 7 张方图 → 排序 → 发布 → 首页/搜索可见真实图；再传一套存草稿 → my-sets 草稿 tab 可见、他人不可见。
- PSD 补传：无 PSD 的套图详情页补传 → `psd_present` 翻转为 true（触发器）。
- RLS 回归：B 设计师无法改 A 的套图（复用 `scripts/verify-rls.mjs` 思路）。
- 上传中刷新/关页：最终只产生 R2 孤儿对象（清理记 backlog），不产生脏数据。

## 9. 评审与修订记录

- 2026-12-09 builder 独立评审（对照代码核验 + 设计质量）：结论**有条件批准，无阻断、无待澄清问题**。4 项重要发现已修订：①预签名 Content-Type 改单一 eq 条件（policy 条件为 AND，无法 OR）；②finalize 幂等补全（ON CONFLICT DO UPDATE + 先删后插 scene_files）；③code 生成公式改为前缀 + 3 位零填充流水；④cards API 补入 §5.3/§5.6。另采纳建议：presign 入参卫生校验、前缀校验含尾斜杠、HEAD 校验缩略图、PSD upsert 覆盖、cards 接口自带鉴权 + ids≤20、封面缩略图单独查询、签名 TTL 1h + img onError 回退、products 过滤 active、禁用 psd_storage_path 列、CORS ExposeHeaders、content-length-range 留余量、§6 与最新环境同步、写 route 前先读 Next 16 指南。

- 2026-12-09 实施期修订 v2（实现中发现，已落入代码，原评审修订①/②相应更新）：
  1. **预签名机制 POST → PUT**：本版本 @aws-sdk/s3-request-presigner 已移除 createPresignedPost（仅剩 getSignedUrl/S3RequestPresigner），改 presignPut（PutObjectCommand 预签名，XHR 直传仍有进度事件）。Content-Type 经签名锁定；content-length-range 不复存在 → **尺寸上限改为 finalize/psd 接口用 HEAD 的 ContentLength 强制**（方图/缩略图 ≤21MB、PSD ≤1GB），Content-Type 同样在 finalize 复核。
  2. **finalize 幂等：先删后插 → 逐行 update-then-insert**：`0002_rls.sql` 的 scene_files delete 策略仅 admin，设计师删不动旧行。逐行 upsert 不删行，同 setId 重试（items 相同）幂等成立，并消除"删空"窗口。
  3. **code 编号补 publish 兜底**：finalize 的 user 客户端 count 被 RLS 隐藏他人 draft，可能与未发布套图撞号 → publish 时对同商品 published 冲突顺延（bumpCode，最多 20 次），保证已发布 code 唯一。
