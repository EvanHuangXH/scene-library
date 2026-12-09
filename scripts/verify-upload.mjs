// scripts/verify-upload.mjs — Phase 3 上传链路 API 断言（T6）
// 用法：npm run dev 后执行 node scripts/verify-upload.mjs（BASE 默认 http://localhost:3000，可用 BASE 环境变量覆盖）
// 需要 .env.local 的 Supabase 变量；R2 相关断言在 R2 env 缺失时自动跳过。
// 依赖种子账号 lisa-seed / sophia-seed（seed-sample-data.mjs 所建，密码 SeedPass!2345）。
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

const BASE = process.env.BASE ?? "http://localhost:3000";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;
const ref = new URL(url).hostname.split(".")[0];
const SEED_PW = "SeedPass!2345";

let failures = 0;
const assert = (c, m) => { if (!c) { console.error("FAIL:", m); failures++; } else console.log("ok:", m); };
const r2Ready = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME"].every((k) => process.env[k]);

const login = async (email) => {
  const c = createClient(url, anon, { auth: { autoRefreshToken: false, persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: SEED_PW });
  if (error) throw new Error(`login ${email}: ${error.message}`);
  return c;
};

/** 构造 @supabase/ssr 的会话 Cookie：`base64-` 前缀 + base64url(JSON)（cookies.js:216）；>3180 按 {key}.0/.1 分块（chunker.js） */
function authCookie(session) {
  const key = `sb-${ref}-auth-token`;
  const val = "base64-" + Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  if (val.length <= 3180) return `${key}=${val}`;
  const parts = [];
  for (let i = 0, off = 0; off < val.length; i++, off += 3180) parts.push(`${key}.${i}=${val.slice(off, off + 3180)}`);
  return parts.join("; ");
}

async function api(client, path, init = {}) {
  const { data: { session } } = await client.auth.getSession();
  if (!session) throw new Error("无会话");
  const headers = { cookie: authCookie(session), ...(init.headers ?? {}) };
  return fetch(`${BASE}${path}`, { ...init, headers });
}
const status = (r) => r.status;

// ---------- 登录 ----------
const lisa = await login("lisa-seed@example.local");
const sophia = await login("sophia-seed@example.local");
const { data: { user: lisaUser } } = await lisa.auth.getUser();
const { data: { user: sophiaUser } } = await sophia.auth.getUser();
const lisaUid = lisaUser.id, sophiaUid = sophiaUser.id;

// ---------- 测试商品（service 建；products 无 DELETE 策略，TEST-UPLOAD 留库复用） ----------
let prodId = null;
if (service) {
  const { data: prod } = await service.from("products")
    .upsert({ sku: "TEST-UPLOAD", code: "TU-001", name: "Test Upload Product", name_zh: "测试上传商品", category: "Test", default_format: "current", keywords: [], zh: [], historical_skus: [], historical_names: [] }, { onConflict: "sku" })
    .select("id").single();
  prodId = prod.id;
} else {
  console.log("skip: 需要 .env.local 的 SUPABASE_SERVICE_ROLE_KEY 来建测试商品");
}

const presignPath = (p) => `/api/upload/presign?${new URLSearchParams(p)}`;

// ---------- 401：未登录 ----------
assert(status(await fetch(`${BASE}${presignPath({ setId: "x", seq: "1", kind: "sq", filename: "a.jpg", contentType: "image/jpeg" })}`)) === 401, "presign 未登录 → 401");
assert(status(await fetch(`${BASE}/api/sets/cards?ids=${lisaUid}`)) === 401, "cards 未登录 → 401");
assert(status(await fetch(`${BASE}/api/upload/finalize`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })) === 401, "finalize 未登录 → 401");

// ---------- 400：入参卫生 ----------
assert(status(await api(lisa, presignPath({ setId: "abc", seq: "1", kind: "sq", filename: "a.jpg", contentType: "image/jpeg" }))) === 400, "presign setId 非 UUID → 400");
assert(status(await api(lisa, presignPath({ setId: lisaUid, seq: "x", kind: "sq", filename: "a.jpg", contentType: "image/jpeg" }))) === 400, "presign seq 非正整数 → 400");
assert(status(await api(lisa, presignPath({ setId: lisaUid, seq: "1", kind: "sq", filename: "a.gif", contentType: "image/gif" }))) === 400, "presign 扩展名/类型不在白名单 → 400");
assert(status(await api(lisa, presignPath({ setId: lisaUid, seq: "1", kind: "banana", filename: "a.jpg", contentType: "image/jpeg" }))) === 400, "presign kind 非法 → 400");

// ---------- presign 成功：key 绑定本人前缀 ----------
const setId = crypto.randomUUID();
const pr = await api(lisa, presignPath({ setId, seq: "1", kind: "sq", filename: "a.jpg", contentType: "image/jpeg" }));
assert(pr.status === 200, "presign lisa 合法请求 → 200");
const prBody = await pr.json();
assert(prBody.key === `uploads/${lisaUid}/${setId}/sq-1.jpg`, "presign key 布局 + 本人前缀");
assert(/^https:\/\//.test(prBody.url ?? "") && /X-Amz-Signature/.test(prBody.url ?? ""), "presign url 为带签名的 https PUT 地址");

const psr = await api(sophia, presignPath({ setId, seq: "1", kind: "sq", filename: "a.jpg", contentType: "image/jpeg" }));
const psrBody = await psr.json();
assert(psr.status === 200 && psrBody.key.startsWith(`uploads/${sophiaUid}/`), "presign sophia key 绑定 sophia 前缀");

// ---------- finalize 校验 ----------
if (prodId) {  const fin = (body) => api(lisa, "/api/upload/finalize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  const baseItems = [{ seq: 1, key: psrBody.key, filename: "a.jpg", width: 2000, height: 2000, size: 100 }];
  const r1 = await fin({ setId, name: "T", product_id: prodId, format: "current", status: "draft", items: baseItems });
  assert(r1.status === 400, "finalize 用他人（sophia）key → 400");

  const r2 = await fin({ setId, name: "T", product_id: prodId, format: "current", status: "draft", items: [{ seq: 1, key: prBody.key, filename: "a.jpg", width: 1000, height: 900, size: 100 }] });
  assert(r2.status === 400, "finalize 非 1:1 宽高 → 400");

  const r3 = await fin({ setId, name: "T", product_id: crypto.randomUUID(), format: "current", status: "draft", items: [{ seq: 1, key: prBody.key, filename: "a.jpg", width: 2000, height: 2000, size: 100 }] });
  assert(r3.status === 400, "finalize 商品不存在 → 400");

  const r4 = await fin({ setId, name: "T", product_id: prodId, format: "current", status: "draft", items: [{ seq: 1, key: prBody.key, filename: "a.jpg", width: 2000, height: 2000, size: 100 }] });
  if (r2Ready) assert(r4.status === 409, "finalize 对象不存在（R2 HEAD）→ 409");
  else console.log("skip: finalize 对象不存在 → 409（R2 env 未配置，本地实测）");

  // ---------- 草稿可见性与 cards ----------
  const { data: lisaDraft } = await lisa.from("scene_sets").insert({ code: "TU-901", name: "Lisa Draft", product_id: prodId, designer_id: lisaUid, format: "current" }).select("id").single();
  const { data: sophiaDraft } = await sophia.from("scene_sets").insert({ code: "TU-902", name: "Sophia Draft", product_id: prodId, designer_id: sophiaUid, format: "current" }).select("id").single();

  const c1 = await api(lisa, `/api/sets/cards?ids=abc`);
  assert(c1.status === 400, "cards ids 非 UUID 列表 → 400");
  const c2 = await api(lisa, `/api/sets/cards?ids=${Array.from({ length: 21 }, () => lisaUid).join(",")}`);
  assert(c2.status === 400, "cards ids 超 20 个 → 400");

  const c3 = await api(lisa, `/api/sets/cards?ids=${lisaDraft.id},${sophiaDraft.id}`);
  const c3Body = await c3.json();
  const c3Ids = (c3Body.cards ?? []).map((x) => x.id);
  assert(c3Ids.includes(lisaDraft.id), "cards：本人 draft 可见");
  assert(!c3Ids.includes(sophiaDraft.id), "cards：他人 draft 不可见（隐私过滤）");

  // ---------- psd / publish 权限 ----------
  const seedSet = "11111111-0000-4000-8000-000000000001"; // seed：lisa 已发布
  const p1 = await api(sophia, `/api/sets/${seedSet}/psd`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: `uploads/${sophiaUid}/${seedSet}/psd.psd`, filename: "a.psd", size: 1 }) });
  assert(p1.status === 403, "psd 补传他人套图 → 403");

  const p2 = await api(sophia, `/api/sets/${seedSet}/publish`, { method: "POST" });
  assert(p2.status === 403, "publish 他人套图 → 403");
  const p3 = await api(lisa, `/api/sets/${seedSet}/publish`, { method: "POST" });
  assert(p3.status === 409, "publish 已发布套图 → 409");
  const p4 = await api(lisa, `/api/sets/${lisaDraft.id}/publish`, { method: "POST" });
  assert(p4.status === 409, "publish 无场景草稿 → 409");

  // ---------- edit 权限与校验（Phase 6） ----------
  const ed401 = await fetch(`${BASE}/api/sets/${seedSet}/edit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert(ed401.status === 401, "edit 未登录 → 401");
  const ed403 = await api(sophia, `/api/sets/${seedSet}/edit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "hack", name_zh: "", format: "current" }) });
  assert(ed403.status === 403, "edit 他人套图 → 403");
  const ed400 = await api(lisa, `/api/sets/${seedSet}/edit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: " ", name_zh: "", format: "current" }) });
  assert(ed400.status === 400, "edit 空 name → 400");
  const ed200 = await api(lisa, `/api/sets/${lisaDraft.id}/edit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Renamed Draft", name_zh: "改名草稿", format: "legacy" }) });
  assert(ed200.status === 200, "edit 本人草稿 → 200");
  if (service) {
    const { data: renamed } = await service.from("scene_sets").select("name, name_zh, format").eq("id", lisaDraft.id).single();
    assert(renamed && renamed.name === "Renamed Draft" && renamed.name_zh === "改名草稿" && renamed.format === "legacy", "edit 落库生效（name/name_zh/format 已改）");
  }

  // ---------- 清理（service 可硬删套图） ----------
  if (service) {
    await service.from("scene_sets").delete().in("id", [lisaDraft.id, sophiaDraft.id]);
    console.log("ok: 测试草稿已清理");
  } else {
    console.log("skip: 清理测试草稿（无 SUPABASE_SERVICE_ROLE_KEY，手动删 " + lisaDraft.id + " / " + sophiaDraft.id + "）");
  }
} else {
  console.log("skip: finalize/cards/psd/publish 断言（无 SUPABASE_SERVICE_ROLE_KEY）");
}

console.log(failures ? `上传链路验证存在 ${failures} 个失败项` : "上传链路验证全部通过");
process.exitCode = failures ? 1 : 0;
