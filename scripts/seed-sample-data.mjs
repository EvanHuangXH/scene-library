// 样例数据 seed（Phase 2 演示用）。幂等：固定 uuid/sku/邮箱，重复运行不重复插入。
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const _root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const _envFile = resolve(_root, ".env.local");
if (existsSync(_envFile)) {
  for (const _line of readFileSync(_envFile, "utf8").split(/\r?\n/)) {
    const _m = _line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (_m && process.env[_m[1]] === undefined) process.env[_m[1]] = _m[2].trim();
  }
}

const service = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

async function ensureUser(email, name) {
  const { data: existing } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const found = (existing.users || []).find((u) => u.email === email);
  if (found) return found.id;
  const { data, error } = await service.auth.admin.createUser({ email, password: "SeedPass!2345", email_confirm: true, user_metadata: { name } });
  if (error) throw new Error(`createUser ${email}: ${error.message}`);
  return data.user.id;
}

const lisa = await ensureUser("lisa-seed@example.local", "李琳");
const sophia = await ensureUser("sophia-seed@example.local", "苏晴");

// 草稿/回收站所有者 = 现有 admin；没有则造一个
const { data: admins } = await service.from("profiles").select("id").eq("role", "admin").limit(1);
let admin = admins?.[0]?.id;
if (!admin) admin = await ensureUser("admin-seed@example.local", "管理员");
const { error: ae } = await service.from("profiles").update({ role: "admin" }).eq("id", admin);
if (ae) throw ae;

const products = [
  { sku: "BL001", code: "BL-001", name: "Personalized Sherpa Blanket", name_zh: "雪貂绒毯", category: "Blanket", default_format: "current", keywords: ["sherpa","blanket","personalized","cozy","fleece"], zh: ["雪貂绒毯","定制毯子","绒毯","毛毯","毯子"], historical_skus: ["BL-001","BL001A"], historical_names: [] },
  { sku: "PJ014", code: "PJ-014", name: "Flannel Pajama Pants", name_zh: "法兰绒睡裤", category: "Pajama Pants", default_format: "current", keywords: ["pajama","pants","flannel","sleepwear","lounge"], zh: ["法兰绒睡裤","睡裤","家居裤","睡衣裤"], historical_skus: ["PJ-014"], historical_names: [] },
  { sku: "AP032", code: "AP-032", name: "Acrylic Photo Plaque", name_zh: "亚克力摆件", category: "Acrylic Plaque", default_format: "current", keywords: ["acrylic","plaque","photo","portrait","frame"], zh: ["亚克力相框","亚克力摆件","相框","照片摆台"], historical_skus: ["AP-032"], historical_names: [] },
  { sku: "OR055", code: "OR-055", name: "Ceramic Christmas Ornament", name_zh: "陶瓷圣诞挂饰", category: "Ornament", default_format: "current", keywords: ["ornament","ceramic","christmas","tree","decor"], zh: ["陶瓷圣诞挂饰","圣诞挂饰","陶瓷装饰","圣诞树挂件"], historical_skus: ["OR-055"], historical_names: [] },
  { sku: "GS021", code: "GS-021", name: "Velvet Gift Sack", name_zh: "丝绒礼品袋", category: "Gift Sack", default_format: "current", keywords: ["gift","sack","velvet","holiday","wrap"], zh: ["丝绒礼品袋","礼品袋","圣诞袋","绒布袋"], historical_skus: ["GS-021"], historical_names: [] },
  { sku: "ST009", code: "ST-009", name: "Knit Stocking", name_zh: "针织圣诞袜", category: "Stocking", default_format: "current", keywords: ["stocking","knit","mantel","holiday","christmas"], zh: ["针织圣诞袜","圣诞袜","针织袜","长袜"], historical_skus: ["ST-009"], historical_names: [] },
];
const { error: pe } = await service.from("products").upsert(products, { onConflict: "sku", ignoreDuplicates: true });
if (pe) throw pe;

const { data: prodRows } = await service.from("products").select("id, sku");
const pid = Object.fromEntries(prodRows.map((p) => [p.sku, p.id]));

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();
const sets = [
  { id: "11111111-0000-4000-8000-000000000001", code: "BL-001", name: "Christmas Bedroom", name_zh: "圣诞卧室", product_id: pid["BL001"], designer_id: lisa, format: "current", scene_count: 24, psd_present: true, status: "published", updated_at: daysAgo(1) },
  { id: "11111111-0000-4000-8000-000000000002", code: "BL-002", name: "Cozy Family", name_zh: "温馨家庭", product_id: pid["BL001"], designer_id: sophia, format: "current", scene_count: 18, psd_present: true, status: "published", updated_at: daysAgo(3) },
  { id: "11111111-0000-4000-8000-000000000003", code: "PJ-001", name: "Holiday Morning", name_zh: "假日清晨", product_id: pid["PJ014"], designer_id: lisa, format: "current", scene_count: 16, psd_present: true, status: "published", updated_at: daysAgo(2) },
  { id: "11111111-0000-4000-8000-000000000004", code: "AP-001", name: "Winter Portrait", name_zh: "冬日人像", product_id: pid["AP032"], designer_id: sophia, format: "current", scene_count: 20, psd_present: true, status: "published", updated_at: daysAgo(4) },
  { id: "11111111-0000-4000-8000-000000000005", code: "OR-001", name: "Tree Trimming", name_zh: "圣诞树装饰", product_id: pid["OR055"], designer_id: lisa, format: "current", scene_count: 22, psd_present: true, status: "published", updated_at: daysAgo(5) },
  { id: "11111111-0000-4000-8000-000000000006", code: "GS-001", name: "Gift Wrapping", name_zh: "礼品包装", product_id: pid["GS021"], designer_id: sophia, format: "current", scene_count: 10, psd_present: true, status: "published", updated_at: daysAgo(6) },
  { id: "11111111-0000-4000-8000-000000000007", code: "ST-001", name: "Mantel Display", name_zh: "壁炉架展示", product_id: pid["ST009"], designer_id: lisa, format: "current", scene_count: 15, psd_present: true, status: "published", updated_at: daysAgo(7) },
  { id: "11111111-0000-4000-8000-000000000008", code: "BL-003", name: "Kids Bedroom", name_zh: "儿童房", product_id: pid["BL001"], designer_id: sophia, format: "legacy", scene_count: 30, psd_present: false, status: "published", updated_at: daysAgo(30) },
  { id: "11111111-0000-4000-8000-000000000009", code: "BL-004", name: "Winter Reading", name_zh: "冬日阅读", product_id: pid["BL001"], designer_id: admin, format: "current", scene_count: 18, psd_present: false, status: "draft", updated_at: daysAgo(1) },
  { id: "11111111-0000-4000-8000-000000000010", code: "ST-002", name: "Rustic Mantel", name_zh: "复古壁炉", product_id: pid["ST009"], designer_id: admin, format: "legacy", scene_count: 12, psd_present: true, status: "trash", updated_at: daysAgo(40) },
];
const { error: se } = await service.from("scene_sets").upsert(sets, { onConflict: "id", ignoreDuplicates: true });
if (se) throw se;

console.log(`已 seed：${products.length} 产品，${sets.length} 套图（8 已发布 / 1 草稿 / 1 回收站），设计师 李琳/苏晴 + admin`);
