# Phase 6 套图元信息编辑 — 设计文档

> 项目：scene-library · 2026-12-09
> 状态：待用户批准（HARD-GATE：批准前不动代码）

## 1. Intent 与 Why

设计师上传时写错套图名/中文名只能找开发者改库（今天已发生两次）。把名称/中文名/版式的自助编辑做出来，站点自治。

## 2. Goals / Non-goals

**Goals**
1. 作者可编辑自己套图的：**名称（name，必填）**、**中文名（name_zh，可选）**、**版式（format：现行/旧版）**。
2. 草稿和已发布都可编辑（发布后改错字是常态需求）。
3. 编辑入口：详情页作者视角的「编辑」按钮 → 页头切换为编辑表单（保存/取消）；「我的套图」卡片上的「编辑」按钮改为跳转详情页（编辑只住在详情页，不复制 UI）。

**Non-goals**
- 改 code（自动编号，不可动）、换商品、换场景图、删场景 —— 均不在本期。
- 独立编辑页面/弹窗组件库 —— 内联编辑态最省。

## 3. 核心设计

### 3.1 API：`POST /api/sets/[id]/edit`

- body：`{ name, name_zh, format }`；requireApiUser → isUuid → 查 set（可见性=RLS）→ `designer_id === user.id` 否则 403 → 校验：name 非空 ≤200 字符、name_zh ≤200、format ∈ {current, legacy} → `update scene_sets`（RLS update 兜底）→ 200 `{ok: true}`。
- 不校验重复、不动 code/product/status。

### 3.2 前端（scene-set-detail.tsx）

- `isMine` 时「编辑」按钮 → `editing` 状态：页头标题区变为两个输入框（名称/中文名）+ 版式 radio + **保存 / 取消**。
- 保存：POST edit → 成功 toast「已保存」+ `router.refresh()`；失败 toast 服务端 error。
- 取消：还原。保存中按钮禁用。
- 编辑态下「补传 PSD/发布/下载」按钮保留可用（只锁编辑相关操作）。

### 3.3 my-sets-grid

- 「编辑」按钮：`router.push(/sets/{id})`（去详情页编辑），不再 toast。

## 4. 文件改动清单

新增：`src/app/api/sets/[id]/edit/route.ts`。
修改：`src/components/scene-set-detail.tsx`（编辑态表单）；`src/components/my-sets-grid.tsx`（编辑按钮跳转）；`scripts/verify-upload.mjs`（增 edit 断言：未登录 401 / 他人 403 / name 空 400 / 本人改成功 200 且库中生效）。
不动：schema、RLS、其余 API。

## 5. 风险与对策

| 风险 | 对策 |
|---|---|
| 并发编辑互相覆盖 | 后写覆盖先写，单用户套图可接受 |
| format 改错影响展示（current 显示 9:16 提示） | 编辑表单就带说明文字；改回即可 |
| name 清空 | 服务端 400，前端也必填 |

## 6. 验证方式

- verify-upload.mjs 增 4 条断言（本地+线上）。
- 手动：lisa-seed 改 CAJJ-003 中文名「春季宠物」→「春季宠物·测试」→ 保存 → 刷新确认 → 改回。
- lint / tsc / tests / build 全绿。
