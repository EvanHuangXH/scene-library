// scripts/e2e-upload.mjs — 真实素材端到端验证（T6）：模拟上传向导全流程
// presign → R2 PUT（原图 + sharp 512px webp 缩略图，等价浏览器 canvas）→ finalize 草稿 → publish → DB 断言 → cards 封面断言
// 用法：node scripts/e2e-upload.mjs "<素材文件夹>"
// 依赖 .env.local（Supabase + R2 + SUPABASE_SERVICE_ROLE_KEY）；以 lisa-seed 身份上传。
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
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
const DIR = process.argv[2];
if (!DIR) { console.error("用法：node scripts/e2e-upload.mjs \"<素材文件夹>\""); process.exit(1); }

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ref = new URL(url).hostname.split(".")[0];
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

let failures = 0;
const assert = (c, m) => { if (!c) { console.error("FAIL:", m); failures++; } else console.log("ok:", m); };

const login = async (email) => {
  const c = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: "SeedPass!2345" });
  if (error) throw new Error(`login ${email}: ${error.message}`);
  return c;
};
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
  const headers = { cookie: authCookie(session), ...(init.headers ?? {}) };
  return fetch(`${BASE}${path}`, { ...init, headers });
}

// ---------- 商品（service 建；元信息可按需在导入后由 admin 修改） ----------
const PRODUCT = {
  sku: "CAJJ264898", code: "CAJJ-001",
  name: "CAJJ264898", name_zh: "CAJJ264898（CAT系列）",
  category: "CAT", default_format: "current",
  keywords: ["cat"], zh: ["猫"],
  historical_skus: [], historical_names: [],
};
const { data: prod } = await service.from("products").upsert(PRODUCT, { onConflict: "sku" }).select("id").single();

// ---------- 登录 lisa ----------
const lisa = await login("lisa-seed@example.local");
const { data: { user: lisaUser } } = await lisa.auth.getUser();

// ---------- 素材清单 ----------
const files = readdirSync(DIR).filter((f) => /\.jpe?g$/i.test(f)).sort();
assert(files.length >= 1, `素材文件夹有 ${files.length} 张 jpg`);
console.log(`素材：${files.length} 张（${files.join(", ")}）`);

const setId = crypto.randomUUID();
const items = [];

// ---------- 逐张：presign → PUT 原图 → sharp 缩略图 → presign → PUT ----------
for (let i = 0; i < files.length; i++) {
  const filename = files[i];
  const seq = i + 1;
  const buf = readFileSync(join(DIR, filename));
  const meta = await sharp(buf).metadata();
  const ratioOk = Math.abs(meta.width / meta.height - 1) <= 0.02;
  console.log(`${filename}: ${meta.width}x${meta.height}${ratioOk ? "" : "（非 1:1，会被 finalize 拒绝）"}`);

  const pr = await api(lisa, `/api/upload/presign?${new URLSearchParams({ setId, seq: String(seq), kind: "sq", filename, contentType: "image/jpeg" })}`);
  assert(pr.status === 200, `[${filename}] presign sq → 200`);
  const { key, url: putUrl } = await pr.json();
  const put = await fetch(putUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: buf });
  assert(put.status >= 200 && put.status < 300, `[${filename}] R2 直传 PUT → ${put.status}`);

  const thumb = await sharp(buf).resize(512, 512).webp({ quality: 80 }).toBuffer();
  const tr = await api(lisa, `/api/upload/presign?${new URLSearchParams({ setId, seq: String(seq), kind: "th", filename: "thumb.webp", contentType: "image/webp" })}`);
  const { url: thUrl } = await tr.json();
  const thPut = await fetch(thUrl, { method: "PUT", headers: { "Content-Type": "image/webp" }, body: thumb });
  assert(thPut.status >= 200 && thPut.status < 300, `[${filename}] 缩略图 PUT → ${thPut.status}`);

  items.push({ seq, key, filename, width: meta.width, height: meta.height, size: buf.length });
}

// ---------- finalize 草稿 → publish ----------
const fin = await api(lisa, "/api/upload/finalize", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    setId, name: "Scene 1-1", name_zh: "场景1-1",
    product_id: prod.id, format: "current", status: "draft", items, psd: null,
  }),
});
assert(fin.status === 200, `finalize 草稿 → 200（实际 ${fin.status} ${await fin.text()}`.replace(/\)$/, ")"));
const finBody = await fin.json().catch(() => ({}));

const pub = await api(lisa, `/api/sets/${setId}/publish`, { method: "POST" });
const pubBody = await pub.json().catch(() => ({}));
assert(pub.status === 200, `publish → 200（实际 ${pub.status} ${JSON.stringify(pubBody)}）`);
console.log(`发布 code：${pubBody.code}`);

// ---------- DB 断言（service 直读，验证触发器与统计） ----------
const { data: setRow } = await service.from("scene_sets").select("*").eq("id", setId).single();
assert(setRow && setRow.status === "published", "scene_sets.status = published");
assert(setRow && setRow.scene_count === files.length, `触发器 scene_count = ${files.length}（实际 ${setRow?.scene_count}）`);
assert(setRow && setRow.psd_present === false, "psd_present = false（无 PSD）");
assert(setRow && setRow.code === pubBody.code, "code 与 publish 返回一致");

const { data: fileRows } = await service.from("scene_files").select("*").eq("scene_set_id", setId).eq("type", "sq").order("scene_number");
assert(fileRows && fileRows.length === files.length, `scene_files ${files.length} 行（实际 ${fileRows?.length}）`);
assert(fileRows && fileRows.every((f, i) => f.scene_number === i + 1), "scene_number = 1..N 按序");
assert(fileRows && fileRows.every((f) => f.thumbnail_path && f.thumbnail_path.endsWith(".webp")), "每行有 webp 缩略图");
assert(fileRows && fileRows.every((f) => f.storage_path.startsWith(`uploads/${lisaUser.id}/`)), "storage_path 绑定 lisa 前缀");

// ---------- 卡片封面（cards 接口 + R2 签名 URL） ----------
const cr = await api(lisa, `/api/sets/cards?ids=${setId}`);
const crBody = await cr.json();
const card = (crBody.cards ?? []).find((c) => c.id === setId);
assert(cr.status === 200 && !!card, "cards 接口返回该套图");
assert(card && typeof card.cover_url === "string" && card.cover_url.length > 0, "cards 返回签名封面 URL");

// 封面签名 URL 可访问（200）
if (card?.cover_url) {
  const imgRes = await fetch(card.cover_url);
  assert(imgRes.status === 200, `封面签名 URL 可访问 → ${imgRes.status}`);
}

console.log("");
console.log(failures ? `E2E 存在 ${failures} 个失败项` : "E2E 全部通过 ✔");
console.log(`详情页：${BASE}/sets/${setId}`);
console.log(`套图 code：${pubBody.code}（商品 ${PRODUCT.sku}）`);
process.exitCode = failures ? 1 : 0;
