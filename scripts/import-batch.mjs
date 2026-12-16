// scripts/import-batch.mjs — 批量导入第 3 步：224 SKU × 2016 图 → R2 直传 → finalize 草稿 → publish
// 幂等/断点续传：setId = md5(sku) 定值 UUID；已发布的跳过，draft 重跑被 finalize 幂等吸收。
// 用法：node scripts/import-batch.mjs（读 .planning/import-manifest.json + .planning/names-*.json）
// BASE 默认 http://localhost:3000（本地 dev server，直连生产 Supabase+R2）
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { readFileSync, existsSync, readdirSync, writeFileSync, appendFileSync } from "node:fs";
import { resolve, dirname, join, basename, extname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const _envFile = resolve(ROOT, ".env.local");
if (existsSync(_envFile)) {
  for (const _line of readFileSync(_envFile, "utf8").split(/\r?\n/)) {
    const _m = _line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (_m && process.env[_m[1]] === undefined) process.env[_m[1]] = _m[2].trim();
  }
}
const BASE = process.env.BASE ?? "http://localhost:3000";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ref = new URL(url).hostname.split(".")[0];
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const SQ_LIMIT = 21 * 1024 * 1024;

// ---------- 登录 + cookie（token 1h 过期 → api() 遇 401 自动重登重试一次） ----------
const lisa = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const { error: loginErr } = await lisa.auth.signInWithPassword({ email: "lisa-seed@example.local", password: "SeedPass!2345" });
if (loginErr) { console.error("登录失败:", loginErr.message); process.exit(1); }
const { data: { user } } = await lisa.auth.getUser();
let { data: { session } } = await lisa.auth.getSession();
async function reauth() {
  // 并发 SKU 同时 401 会撞 Supabase 登录限流 → 退避重试
  for (let attempt = 1; ; attempt++) {
    try {
      const { error } = await lisa.auth.signInWithPassword({ email: "lisa-seed@example.local", password: "SeedPass!2345" });
      if (!error) { session = (await lisa.auth.getSession()).data.session; return; }
      if (attempt >= 3) throw new Error(`重新登录失败: ${error.message}`);
    } catch (e) {
      if (attempt >= 3) throw new Error(`重新登录失败: ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, attempt * 3000));
  }
}
function authCookie() {
  const key = `sb-${ref}-auth-token`;
  const val = "base64-" + Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  if (val.length <= 3180) return `${key}=${val}`;
  const parts = [];
  for (let i = 0, off = 0; off < val.length; i++, off += 3180) parts.push(`${key}.${i}=${val.slice(off, off + 3180)}`);
  return parts.join("; ");
}
async function api(path, init = {}, retried = false) {
  const r = await fetch(`${BASE}${path}`, { ...init, headers: { cookie: authCookie(), ...(init.headers ?? {}) } });
  if (r.status === 401 && !retried) { await reauth(); return api(path, init, true); }
  return r;
}

// ---------- 合并命名/品类（NAMES_PATTERN 区分批次：范围①默认 names-*.json；范围②起用 cat2-*.json 等合一结果） ----------
const ZH_CAT = {
  "mug": "马克杯", "blanket": "毛毯", "canvas": "无框画", "water-bottle": "水杯",
  "beach-towel": "沙滩巾", "pillow": "抱枕", "tote-bag": "帆布袋", "poster": "海报",
  "acrylic": "亚克力摆件", "ornament": "挂饰", "unknown": "待定",
};
const SYNONYM = { "砧板": "菜板", "复活节提篮": "复活节篮子", "布餐巾": "餐巾", "藏书印章": "印章", "高尔夫球印章": "印章", "醒酒器": "酒具套装", "威士忌酒樽": "酒具套装", "小夜灯": "夜灯", "相框灯": "夜灯", "纪念灯罐": "夜灯", "午餐袋": "午餐包", "厨师套装": "围裙", "玻璃马克杯": "马克杯", "行李牌": "行李牌和护照夹", "护照夹": "行李牌和护照夹", "行李箱套": "行李箱保护套", "地垫": "地垫和门垫", "门垫": "地垫和门垫", "浴室地垫": "地垫和门垫", "圆领卫衣": "卫衣", "连帽卫衣": "卫衣", "半拉链卫衣": "卫衣", "拉链卫衣": "卫衣", "卫衣套装": "卫衣", "儿童卫衣": "卫衣", "狗狗卫衣": "宠物卫衣", "亲子T恤": "亲子装", "婴儿T恤": "婴儿连体衣", "短袖T恤": "T恤", "儿童T恤": "T恤", "插肩T恤": "T恤", "插肩袖T恤": "T恤", "短款T恤": "T恤", "长袖T恤": "T恤", "T恤连衣裙": "T恤", "T恤裙": "T恤", "无框画": "无框画和海报", "海报": "无框画和海报", "磁吸书签": "书签", "磁性书签": "书签", "磁力书签": "书签", "化妆镜": "化妆镜和折叠梳", "折叠梳": "化妆镜和折叠梳", "折叠梳镜": "化妆镜和折叠梳", "折叠发梳": "化妆镜和折叠梳", "气垫发梳": "发梳", "气垫梳": "发梳", "美发梳": "发梳", "木梳": "发梳", "梳子": "发梳", "高尔夫毛巾":"高尔夫球和高尔夫配件", "高尔夫球标记":"高尔夫球和高尔夫配件", "高尔夫球车座套":"高尔夫球和高尔夫配件", "高尔夫球袋":"高尔夫球和高尔夫配件", "高尔夫球标":"高尔夫球和高尔夫配件", "高尔夫球包":"高尔夫球和高尔夫配件", "高尔夫球杆套":"高尔夫球和高尔夫配件", "高尔夫球配件":"高尔夫球和高尔夫配件", "高尔夫球钉架":"高尔夫球和高尔夫配件", "高尔夫球包牌":"高尔夫球和高尔夫配件", "高尔夫球收纳袋":"高尔夫球和高尔夫配件", "高尔夫车座套":"高尔夫球和高尔夫配件", "高尔夫球帽":"高尔夫球和高尔夫配件", "高尔夫鞋袋":"高尔夫球和高尔夫配件", "高尔夫配件套装":"高尔夫球和高尔夫配件", "高尔夫配件包":"高尔夫球和高尔夫配件", "高尔夫球钉包":"高尔夫球和高尔夫配件", "高尔夫计分卡夹":"高尔夫球和高尔夫配件", "高尔夫杆套":"高尔夫球和高尔夫配件", "高尔夫球钉夹":"高尔夫球和高尔夫配件", "高尔夫球位标":"高尔夫球和高尔夫配件", "高尔夫球车坐垫":"高尔夫球和高尔夫配件", "高尔夫测坡器":"高尔夫球和高尔夫配件", "高尔夫球收纳包":"高尔夫球和高尔夫配件", "高尔夫球钉盒":"高尔夫球和高尔夫配件", "高尔夫球包挂牌":"高尔夫球和高尔夫配件", "高尔夫球清洁器":"高尔夫球和高尔夫配件", "高尔夫球抓取器":"高尔夫球和高尔夫配件", "高尔夫握把帽":"高尔夫球和高尔夫配件", "高尔夫球工具":"高尔夫球和高尔夫配件", "高尔夫球礼盒":"高尔夫球和高尔夫配件", "高尔夫球球标":"高尔夫球和高尔夫配件", "高尔夫配件收纳包":"高尔夫球和高尔夫配件", "高尔夫球叉":"高尔夫球和高尔夫配件", "高尔夫铅笔":"高尔夫球和高尔夫配件", "高尔夫球钉座":"高尔夫球和高尔夫配件", "高尔夫记分卡夹":"高尔夫球和高尔夫配件", "高尔夫球钉挂件":"高尔夫球和高尔夫配件", "高尔夫握把盖":"高尔夫球和高尔夫配件", "高尔夫收纳包":"高尔夫球和高尔夫配件", "高尔夫计分器":"高尔夫球和高尔夫配件", "高尔夫球":"高尔夫球和高尔夫配件", "随身镜":"化妆镜和折叠梳", "留言盒":"存钱罐", "木制名字拼图":"拼图", "名字拼图":"拼图", "婴儿连体衣套装":"婴儿连体衣", "婴儿长袖连体衣":"婴儿连体衣", "红酒保温杯":"红酒杯", "威士忌酒具套装":"酒具套装", "威士忌酒具":"酒具套装", "威士忌酒具礼盒":"酒具套装", "带帽浴巾":"沙滩巾", "连帽浴巾":"沙滩巾", "手拿包":"钱包", "手拿钱包":"钱包", "腕带钱包":"钱包", "金属钱包卡":"钱包", "睡衣套装":"睡衣", "亲子睡衣":"睡衣", "儿童睡衣":"睡衣", "宠物睡衣":"睡衣", "情侣睡衣":"睡衣", "睡衣上衣":"睡衣", "平角内裤":"内裤", "男士平角内裤":"内裤", "女士内裤":"内裤", "情侣内裤":"内裤", "零钱包":"钱包", "钥匙扣零钱包":"钱包", "姓名贴纸":"贴纸", "名字贴纸":"贴纸", "邮票贴纸":"贴纸", "礼品贴纸":"贴纸", "礼物贴纸":"贴纸", "宠物贴纸":"贴纸", "地址贴纸":"贴纸", "香水":"香水瓶", "亚克力书签":"书签", "亚克力小夜灯":"夜灯", "工牌卡":"证件卡套", "工牌卡套":"证件卡套", "证件卡":"证件卡套", "家庭亲子装":"亲子装", "亲子装套装":"亲子装", "威士忌杯套装":"威士忌杯", "威士忌酒杯":"威士忌杯", "工具围裙":"围裙", "儿童围裙":"围裙", "儿童围裙套装":"围裙", "儿童睡裤":"睡裤", "短睡裤":"睡裤", "手拿化妆包":"化妆包", "帆布袋化妆包套装":"化妆包", "胶卷相框":"相框", "票根相框":"相框", "旋转相框":"相框", "立体相框":"相框", "LED相框":"相框", "连帽毛毯":"毛毯", "红酒瓶手提袋":"红酒袋", "照片装饰盘":"装饰盘", "陶瓷装饰盘":"装饰盘", "陶瓷花盆":"花盆", "人形花盆":"花盆", "手工皂印章":"印章", "教师印章":"印章", "鸡蛋印章":"印章", "饼干印章":"印章", "纪念蜡烛":"蜡烛", "蜡烛罐":"蜡烛", "香薰蜡烛":"蜡烛", "高脚酒杯":"红酒杯", "无柄酒杯":"红酒杯", "无脚酒杯":"红酒杯", "不锈钢酒杯":"红酒杯", "烈酒杯":"红酒杯", "葡萄酒杯":"红酒杯", "棒球帽":"棒球", "棒球护臂":"棒球", "棒球棒":"棒球", "棒球手套":"棒球", "棒球卡":"棒球", "木质手机支架":"手机支架" };
function canonicalize(cat) {
  if (!cat) return "待定";
  if (cat.startsWith("other:")) {
    const parts = cat.split(":");
    const zh = parts[2] || parts[1] || "待定";
    return SYNONYM[zh] ?? zh;
  }
  return ZH_CAT[cat] ?? "待定";
}

const namesPattern = new RegExp(process.env.NAMES_PATTERN ?? "^names-\\d+\\.json$");
const names = {};
for (const f of readdirSync(join(ROOT, ".planning")).filter((f) => namesPattern.test(f))) {
  Object.assign(names, JSON.parse(readFileSync(join(ROOT, ".planning", f), "utf8")));
}
function metaOf(sku) {
  const n = names[sku] ?? {};
  const category = canonicalize(n.category);
  const fallback = { name: `Canvas Art ${sku}`, name_zh: `${category} ${sku}`, keywords: ["canvas", "wall art"], zh: [category] };
  return {
    name: (n.name || fallback.name).slice(0, 60),
    name_zh: (n.name_zh || fallback.name_zh).slice(0, 30),
    category,
    keywords: [...new Set([...(n.keywords ?? []), ...fallback.keywords, sku.toLowerCase()])].slice(0, 10),
    zh: [...new Set([...(n.zh ?? []), ...fallback.zh, sku])].slice(0, 10),
  };
}

// ---------- 幂等 setId ----------
function setIdOf(sku) {
  const h = createHash("md5").update(`scene-library:${sku}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// ---------- 上传工具 ----------
async function presign(kind, setId, seq, filename, contentType) {
  const params = new URLSearchParams({ setId, seq: String(seq), kind, filename, contentType });
  const r = await api(`/api/upload/presign?${params}`);
  if (!r.ok) throw new Error(`presign ${r.status}: ${await r.text()}`);
  return r.json();
}
async function putObject(presignedUrl, body, contentType) {
  // R2 瞬时 5xx 重试一次
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(presignedUrl, { method: "PUT", headers: { "Content-Type": contentType }, body });
    if (r.status >= 200 && r.status < 300) return;
    if (attempt >= 2) throw new Error(`PUT ${r.status}`);
    await new Promise((res) => setTimeout(res, 2000));
  }
}

const log = join(ROOT, ".planning", "import-batch.log");
const errLog = join(ROOT, ".planning", "import-batch-errors.log");
const stamp = () => new Date().toLocaleTimeString("zh-CN", { hour12: false });

// ---------- 主流程 ----------
const manifest = JSON.parse(readFileSync(process.env.MANIFEST ?? join(ROOT, ".planning", "import-manifest.json"), "utf8"));
let done = 0, skipped = 0, failed = 0;
const startAll = Date.now();

for (const [i, entry] of manifest.skus.entries()) {
  const sku = entry.sku;
  const setId = setIdOf(sku);
  try {
    // 断点续传：已发布跳过
    const { data: existing } = await service.from("scene_sets").select("id, status").eq("id", setId).maybeSingle();
    if (existing && existing.status === "published") { skipped++; continue; }

    const meta = metaOf(sku);
    const { data: prod, error: perr } = await service.from("products")
      .upsert({ sku, code: sku, name: meta.name, name_zh: meta.name_zh, category: meta.category, default_format: "current", keywords: meta.keywords, zh: meta.zh, historical_skus: [], historical_names: [] }, { onConflict: "sku" })
      .select("id").single();
    if (perr) throw new Error(`商品 upsert: ${perr.message}`);
    const productId = prod.id;

    const items = [];
    for (let si = 0; si < entry.scenes.length; si++) {
      const seq = si + 1;
      const srcPath = entry.scenes[si];
      let buf = readFileSync(srcPath);
      let ext = extname(srcPath).slice(1).toLowerCase();
      if (ext === "jpeg") ext = "jpg";
      let contentType = ext === "png" ? "image/png" : "image/jpeg";
      if (buf.length > SQ_LIMIT) {
        buf = await sharp(buf).resize({ width: 5000, height: 5000, fit: "inside" }).jpeg({ quality: 90 }).toBuffer();
        ext = "jpg"; contentType = "image/jpeg";
        if (buf.length > SQ_LIMIT) throw new Error(`压缩后仍超限: ${srcPath}`);
      }
      const filename = basename(srcPath).replace(/\.[^.]+$/, "") + "." + ext;
      const meta2 = await sharp(buf).metadata();
      const { key, url: putUrl } = await presign("sq", setId, seq, filename, contentType);
      await putObject(putUrl, buf, contentType);
      const thumb = await sharp(buf).resize(512, 512).webp({ quality: 80 }).toBuffer();
      const t = await presign("th", setId, seq, "thumb.webp", "image/webp");
      await putObject(t.url, thumb, "image/webp");
      items.push({ seq, key, filename, width: meta2.width, height: meta2.height, size: buf.length });
    }

    const fin = await api("/api/upload/finalize", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ setId, name: meta.name, name_zh: meta.name_zh, product_id: productId, format: "current", status: "draft", items, psd: null }),
    });
    if (!fin.ok) throw new Error(`finalize ${fin.status}: ${await fin.text()}`);
    const pub = await api(`/api/sets/${setId}/publish`, { method: "POST" });
    if (!pub.ok) throw new Error(`publish ${pub.status}: ${await pub.text()}`);

    done++;
    const line = `[${stamp()}] [${i + 1}/${manifest.skus.length}] ${sku} ✓ ${items.length} 张`;
    console.log(line);
    appendFileSync(log, line + "\n");
  } catch (e) {
    failed++;
    const line = `[${stamp()}] [${i + 1}/${manifest.skus.length}] ${sku} ✗ ${e.message}`;
    console.error(line);
    appendFileSync(errLog, line + "\n");
  }
}
const mins = ((Date.now() - startAll) / 60000).toFixed(1);
console.log(`完成：${done} 新增 / ${skipped} 跳过(已发布) / ${failed} 失败，耗时 ${mins} 分钟`);
process.exitCode = failed > 0 ? 1 : 0;
