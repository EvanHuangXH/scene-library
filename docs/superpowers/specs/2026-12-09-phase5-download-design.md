# Phase 5 下载功能 — 设计文档

> 项目：scene-library · 2026-12-09
> 状态：待用户批准（HARD-GATE：批准前不动代码）
> 关联计划：.planning/2026-12-09-phase5-download/task_plan.md

## 1. Intent 与 Why

站点定位"上传、检索、**下载**场景套图"，下载至今是占位 toast。Phase 5 落地四种下载：单张、已选、全部（zip）、PSD。用户已确认两个关键决策：**zip 客户端打包（JSZip）**；**PSD 单独下载，不进 zip**。

## 2. Goals / Non-goals / Anti-goals

**Goals**
1. 单张方图下载（画廊 tile + 灯箱）→ 强制下载为 `SC-{code}-{NN}.jpg`。
2. 已选 → zip `{code}_scenes.zip`，内含 `SC-{code}-{NN}.jpg`。
3. 全部 → 同 zip，含全部方图。
4. PSD → 强制下载为 `{code}.psd`（签名 URL 直连 R2，流式落盘不占浏览器内存）。
5. 无 PSD 时按钮禁用（现状保留）；种子套图（无真实文件）下载给出明确提示。

**Non-goals（本期不做）**
- 9:16 竖图下载（竖图尚未上线）。
- 服务端异步打包 / `bundle_status` 流转（留未来升级，字段已备好）。
- 断点续传、批量下载队列。

**Anti-goals（做成什么样算失败）**
- 文件经 Vercel 函数体中转（违背项目原则，PSD 数百 MB 会超时/超内存）。
- zip 内文件名与场景号脱节（设计师拿到无法对应）。
- 链接过期静默失败（必须 toast 提示刷新，而不是下载个 403 的假文件）。

## 3. 核心设计

### 3.1 强制下载：签名 URL 附带 Content-Disposition

R2 是跨域资源，浏览器 `<a download>` 属性对跨域无效（会直接打开图片）。标准解法：服务端预签名时把 `ResponseContentDisposition: attachment; filename="…"` 放进 `GetObjectCommand` 入参（AWS SDK 会将其纳入签名）。

- `src/lib/r2.ts` 新增 `presignDownload(key, filename, expiresIn=3600)`：内部 `presignGet` 的包装，带 disposition。
- 详情页服务端为**每张 sq 签两个 URL**：
  - `square`：inline 展示（现有，画廊/灯箱用）
  - `squareDownload`：attachment 版（下载用）——`Scene` 类型增可选字段 `squareDownload?: string | null`（占位场景为 null）。

### 3.2 PSD 下载

详情页服务端查 `scene_files(type='psd')` 的 `storage_path` → `presignDownload(key, '{code}.psd')` → 以 `psdUrl` prop 传给详情组件。按钮变为真实下载（`<a href={psdUrl}>` 或触发点击）。无 PSD 行时按钮禁用（与现状一致）。

### 3.3 zip：客户端 JSZip

- 依赖新增 `jszip`（纯前端库，无服务端面）。
- 交互：点「下载全部/已选」→ 逐张拉取（**XHR**，`responseType=arraybuffer`，有进度事件）→ `zip.addFile('SC-{code}-{NN}.jpg', blob)` → `generateAsync({type:'blob'})` → `<a download>` 触发 → revoke objectURL。
- 进度：按钮态 `打包中 (i/N)`；失败（403 过期）toast「链接已过期，请刷新页面后重试」。
- 内存：最坏 N×20MB（方图上限），桌面浏览器可承受；弱机+超大套图为已知代价（见 §5）。
- 文件名规范：zip 名 `{code}_scenes.zip`；条目 `SC-{code}-{NN}.jpg`（与画廊编号一致，不含中文）。

### 3.4 种子套图（无真实文件）

种子数据只有 picsum 占位，无源文件可下。凡 `squareDownload === null` 的套图：单张/全部/已选按钮点击 → toast「示例套图无源文件」。PSD 按钮已按 `psd_present` 禁用。

### 3.5 权限

下载完全继承页面可见性（全站登录制 + 详情页已按 published/owner 过滤渲染），**不新增 API、不扩大权限面**。

## 4. 文件改动清单

新增：无新 API 路由。
修改：
- `package.json`：+`jszip`（锁定版本）
- `src/lib/r2.ts`：+`presignDownload()`
- `src/lib/placeholders.ts`：`Scene` 增 `squareDownload?: string | null`
- `src/app/(app)/sets/[id]/page.tsx`：查 psd 行 + 双签名（inline/attachment）
- `src/components/scene-set-detail.tsx`：替换全部下载 stub → 真实下载（单张/已选/全部 zip/PSD + 打包进度态 + 无源文件提示）；编辑 stub 保留
- `src/app/components.css`：下载中按钮态微调

不动：schema/migrations、RLS、现有 API 路由、上传链路。

## 5. 风险与对策

| 风险 | 对策 |
|---|---|
| 签名 URL 1h 过期（用户久留页面后点下载） | zip 失败 toast 提示刷新；单张失败浏览器呈现 403，刷新即可 |
| 大 zip 吃浏览器内存 | PSD 已排除；方图单张 ≤21MB、套图 20 张内可控；弱机为已知代价 |
| 老品 legacy 套图 | 同样只有方图，逻辑一致 |
| zip 打包中断 | 无副作用（纯客户端），重试即可 |

## 6. 验证方式

- 脚本：`presignDownload` 的 URL 带 `response-content-disposition=attachment`，GET 返回 `Content-Disposition: attachment`（在 verify 脚本增加断言）。
- 手动（loveart.top，lisa-seed）：CAJJ-001/002/003 上实测四种下载：单张、已选 2 张、全部 zip（解压核对 6-7 张文件名）、PSD（先在详情页补传一个测试 PSD → 下载 → 验证后按测试数据政策删除）。
- 种子套图：下载提示「示例套图无源文件」。
- lint / tsc / tests / build 全绿。
