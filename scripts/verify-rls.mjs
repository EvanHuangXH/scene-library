// scripts/verify-rls.mjs
import { createClient } from "@supabase/supabase-js";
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

const designerA = await mkUser("a@test.local", { name: "A" });
const designerB = await mkUser("b@test.local", { name: "B" });
const admin = await mkUser("admin@test.local", { name: "Admin" });
await service.from("profiles").update({ role: "admin" }).eq("id", admin);

const ca = await login("a@test.local");
const cb = await login("b@test.local");

// designer 创建自己的 draft 套图
const { data: set, error: e1 } = await ca.from("scene_sets").insert({ code: "BL-T", name: "Test", product_id: "00000000-0000-0000-0000-000000000000", designer_id: designerA, format: "current" }).select().single();
// （若 products 空，先由 service 插入一个产品并替换上面的 product_id）
assert(!e1, "designer 可创建自己的套图");

// B 看不到 A 的 draft，也改不了
const { data: rowsB } = await cb.from("scene_sets").select("*").eq("id", set.id);
assert(rowsB.length === 0, "designer 看不到他人 draft");
const { error: e2 } = await cb.from("scene_sets").update({ name: "hacked" }).eq("id", set.id);
assert(e2, "designer 不能改他人套图");

// B 不能硬删 A 的套图
const { error: e3 } = await cb.from("scene_sets").delete().eq("id", set.id);
assert(e3, "designer 不能硬删");

// A 不能把自己的 role 改成 admin
const { error: e4 } = await ca.from("profiles").update({ role: "admin" }).eq("id", designerA);
assert(e4, "designer 不能自改 role");

// admin 能硬删
const { error: e5 } = await (await login("admin@test.local")).from("scene_sets").delete().eq("id", set.id);
assert(!e5, "admin 可硬删");

console.log(process.exitCode ? "RLS 验证存在失败项" : "RLS 验证全部通过");
