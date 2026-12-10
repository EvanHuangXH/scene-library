// scripts/reorder-covers.mjs — 把产品图（白底/首图/封面类）排到套图第 1 位，使卡片封面/画廊首图 = 产品图
// 纯改库（scene_number 重排），不动 R2；幂等可重跑。只处理批量导入的套图（code 以 CAJJ26 开头）。
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const _envFile = resolve(ROOT, ".env.local");
if (existsSync(_envFile)) {
  for (const _line of readFileSync(_envFile, "utf8").split(/\r?\n/)) {
    const _m = _line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (_m && process.env[_m[1]] === undefined) process.env[_m[1]] = _m[2].trim();
  }
}
const service = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

const PRODUCT_RE = /白底|首图|封面|主图/;
const { data: sets } = await service.from("scene_sets").select("id, code").like("code", "CAJJ26%").order("code");
console.log(`待检查套图: ${sets?.length ?? 0}`);

let reordered = 0, noChange = 0;
for (const set of sets ?? []) {
  const { data: files } = await service.from("scene_files")
    .select("id, scene_number, filename").eq("scene_set_id", set.id).eq("type", "sq").order("scene_number");
  if (!files || files.length === 0) continue;
  const product = files.filter((f) => PRODUCT_RE.test(f.filename));
  const scenes = files.filter((f) => !PRODUCT_RE.test(f.filename));
  if (product.length === 0 || files[0].id === product[0].id) { noChange++; continue; }
  const order = [...product, ...scenes];
  // 两阶段：先整体 +10000 腾出编号空间（避免唯一索引瞬态冲突），再按最终顺序落位
  let ok = true;
  for (const f of files) {
    const { error } = await service.from("scene_files").update({ scene_number: f.scene_number + 10000 }).eq("id", f.id);
    if (error) { console.error(`${set.code} 腾位失败: ${error.message}`); ok = false; break; }
  }
  if (!ok) continue;
  for (let i = 0; i < order.length; i++) {
    const { error } = await service.from("scene_files").update({ scene_number: i + 1 }).eq("id", order[i].id);
    if (error) { console.error(`${set.code} 落位失败: ${error.message}`); break; }
  }
  reordered++;
}
console.log(`重排完成：${reordered} 套已把产品图提到第 1 位 / ${noChange} 套无需调整`);
