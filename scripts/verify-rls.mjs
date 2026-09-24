// scripts/verify-rls.mjs
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// 手动加载 .env.local（纯 node 脚本不会自动读取）
const _root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const _envFile = resolve(_root, ".env.local");
if (existsSync(_envFile)) {
  for (const _line of readFileSync(_envFile, "utf8").split(/\r?\n/)) {
    const _m = _line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (_m && process.env[_m[1]] === undefined) process.env[_m[1]] = _m[2].trim();
  }
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const pw = "TestPass!2345";
const assert = (c, m) => { if (!c) { console.error("FAIL:", m); process.exitCode = 1; } else console.log("ok:", m); };

const mkUser = async (email, meta) => {
  const { data, error } = await service.auth.admin.createUser({ email, password: pw, email_confirm: true, user_metadata: meta });
  if (error) throw new Error(`createUser ${email}: ${error.message}`);
  return data.user.id;
};
const login = async (email) => {
  const c = createClient(url, anon);
  const { error } = await c.auth.signInWithPassword({ email, password: pw });
  if (error) throw error;
  return c;
};

// 每次运行用带时间戳的邮箱，避免与上次遗留的用户冲突（遗留的 @test.local 用户可在 Dashboard 手动清理）
const run = Date.now();
const emailA = `a-${run}@test.local`;
const emailB = `b-${run}@test.local`;
const emailAdmin = `admin-${run}@test.local`;

const designerA = await mkUser(emailA, { name: "A" });
const designerB = await mkUser(emailB, { name: "B" });
const admin = await mkUser(emailAdmin, { name: "Admin" });
await service.from("profiles").update({ role: "admin" }).eq("id", admin);

const ca = await login(emailA);
const cb = await login(emailB);

// 先由 service 插入一个真实产品供 FK 引用（sku 已存在则复用）
const { data: prod, error: pe } = await service
  .from("products")
  .upsert({ sku: "TEST-RLS", code: "TEST-RLS", name: "Test Product", name_zh: "测试产品", category: "Test", default_format: "current", keywords: [], zh: [], historical_skus: [], historical_names: [] }, { onConflict: "sku" })
  .select("id").single();
if (pe) throw pe;
const productId = prod.id;

// designer 创建自己的 draft 套图
const { data: set, error: e1 } = await ca.from("scene_sets").insert({ code: "BL-T", name: "Test", product_id: productId, designer_id: designerA, format: "current" }).select().single();
assert(!e1, "designer 可创建自己的套图");

// B 看不到 A 的 draft，也改不了
const { data: rowsB } = await cb.from("scene_sets").select("*").eq("id", set.id);
assert(rowsB.length === 0, "designer 看不到他人 draft");
await cb.from("scene_sets").update({ name: "hacked" }).eq("id", set.id);
const { data: afterUpdate } = await service.from("scene_sets").select("name").eq("id", set.id).single();
assert(afterUpdate && afterUpdate.name === "Test", "designer 不能改他人套图");

// B 不能硬删 A 的套图
await cb.from("scene_sets").delete().eq("id", set.id);
const { data: afterDelete } = await service.from("scene_sets").select("id").eq("id", set.id).single();
assert(afterDelete !== null, "designer 不能硬删");

// A 不能把自己的 role 改成 admin
const { error: e4 } = await ca.from("profiles").update({ role: "admin" }).eq("id", designerA);
assert(e4, "designer 不能自改 role");

// admin 能硬删
const { error: e5 } = await (await login(emailAdmin)).from("scene_sets").delete().eq("id", set.id);
assert(!e5, "admin 可硬删");

// 清理测试产品（best-effort，失败不影响结论）
try { await service.from("products").delete().eq("sku", "TEST-RLS"); } catch {}

console.log(process.exitCode ? "RLS 验证存在失败项" : "RLS 验证全部通过");
