// scripts/apply-categories.mjs — 批量导入第 4 步：按半成品重命名 + 归类（改库，不需重传）
// 品类 = 中文半成品名（同义合并）；商品/套图名称 = 主题+半成品；种子数据品类迁移为中文。
import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { readFileSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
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

// 已知品类键 → 中文半成品名（品类字段直接存中文）
const ZH_CAT = {
  "mug": "马克杯", "blanket": "毛毯", "canvas": "无框画", "water-bottle": "水杯",
  "beach-towel": "沙滩巾", "pillow": "抱枕", "tote-bag": "帆布袋", "poster": "海报",
  "acrylic": "亚克力摆件", "ornament": "挂饰", "unknown": "待定",
};
// 同义半成品合并
const SYNONYM = { "砧板": "菜板", "复活节提篮": "复活节篮子", "布餐巾": "餐巾", "藏书印章": "印章", "高尔夫球印章": "印章", "醒酒器": "酒具套装", "威士忌酒樽": "酒具套装", "海报": "无框画", "小夜灯": "夜灯", "相框灯": "夜灯", "纪念灯罐": "夜灯", "午餐袋": "午餐包", "厨师套装": "围裙", "玻璃马克杯": "马克杯", "行李牌": "行李牌和护照夹", "护照夹": "行李牌和护照夹", "行李箱套": "行李箱保护套" };

function canonicalize(cat) {
  if (!cat) return "待定";
  if (cat.startsWith("other:")) {
    const parts = cat.split(":");
    const zh = parts[2] || parts[1] || "待定";
    return SYNONYM[zh] ?? zh;
  }
  return ZH_CAT[cat] ?? "待定";
}

function setIdOf(sku) {
  const h = createHash("md5").update(`scene-library:${sku}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// ---------- 种子/既有品类迁移为中文 ----------
const SEED_MIGRATE = {
  "Blanket": "毛毯", "Pajama Pants": "睡裤", "Acrylic Plaque": "亚克力摆件", "Ornament": "挂饰",
  "Gift Sack": "礼品袋", "Stocking": "圣诞袜", "Canvas Art": "无框画", "CAT": "待定",
};
for (const [from, to] of Object.entries(SEED_MIGRATE)) {
  const { error } = await service.from("products").update({ category: to }).eq("category", from);
  if (error) console.error(`品类迁移 ${from} 失败:`, error.message);
  else console.log(`品类迁移: ${from} → ${to}`);
}

// ---------- 合并判断结果（PATTERN 环境变量区分批次文件，默认 cat-*.json） ----------
const catPattern = new RegExp(process.env.PATTERN ?? "^cat-\\d+\\.json$");
const judged = {};
for (const f of readdirSync(join(ROOT, ".planning")).filter((f) => catPattern.test(f))) {
  Object.assign(judged, JSON.parse(readFileSync(join(ROOT, ".planning", f), "utf8")));
}
console.log(`合并判断结果：${Object.keys(judged).length} SKU`);

const dist = {};
let updated = 0;
for (const [sku, j] of Object.entries(judged)) {
  const category = canonicalize(j.category);
  const name = (j.name || `Canvas Art ${sku}`).slice(0, 60);
  const name_zh = (j.name_zh || `${category} ${sku}`).slice(0, 30);
  const keywords = [...new Set([...(j.keywords ?? []), "cat", sku.toLowerCase()])].slice(0, 10);
  const zh = [...new Set([...(j.zh ?? []), category, sku])].slice(0, 10);
  dist[category] = (dist[category] ?? 0) + 1;

  const { error: pe } = await service.from("products")
    .upsert({ sku, code: sku, name, name_zh, category, default_format: "current", keywords, zh, historical_skus: [], historical_names: [] }, { onConflict: "sku" });
  if (pe) { console.error(`${sku} 商品更新失败: ${pe.message}`); continue; }

  const { error: se } = await service.from("scene_sets")
    .update({ name, name_zh }).eq("id", setIdOf(sku));
  if (se) console.error(`${sku} 套图更新失败: ${se.message}`);
  updated++;
}
console.log(`已更新 ${updated} 个商品（及对应套图名称）`);
console.log("--- 品类分布 ---");
const sorted = Object.entries(dist).sort((a, b) => b[1] - a[1]);
for (const [k, n] of sorted) console.log(`${k}: ${n}`);
writeFileSync(join(ROOT, ".planning", "category-dist.json"), JSON.stringify(sorted, null, 2));
console.log("分布已存 .planning/category-dist.json");
