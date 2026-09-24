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
  const { data } = await service.auth.admin.createUser({ email, password: pw, email_confirm: true, user_metadata: meta });
  return data.user.id;
};
const login = async (email) => {
  const c = createClient(url, anon);
  const { error } = await c.auth.signInWithPassword({ email, password: pw });
  if (error) throw error;
  return c;
};

// 清理上次运行遗留的测试用户（使脚本可重跑）
const { data: existingUsers } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 });
for (const u of existingUsers.users) {
  if (["a@test.local", "b@test.local", "admin@test.local"].includes(u.email)) {
    await service.auth.admin.deleteUser(u.id);
  }
}

const designerA = await mkUser("a@test.local", { name: "A" });
const designerB = await mkUser("b@test.local", { name: "B" });
const admin = await mkUser("admin@test.local", { name: "Admin" });
await service.from("profiles").update({ role: "admin" }).eq("id", admin);

const ca = await login("a@test.local");
const cb = await login("b@test.local");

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
const { error: e5 } = await (await login("admin@test.local")).from("scene_sets").delete().eq("id", set.id);
assert(!e5, "admin 可硬删");

// 清理测试产品（best-effort，失败不影响结论）
try { await service.from("products").delete().eq("sku", "TEST-RLS"); } catch {}

console.log(process.exitCode ? "RLS 验证存在失败项" : "RLS 验证全部通过");
