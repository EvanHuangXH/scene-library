// scripts/import-build-manifest.mjs — 批量导入第 1 步：生成 225 SKU 的图片清单
// 规则（2026-12-09 与用户对齐）：
//   - 严格通道：场景类目录（场景|2000|2000x2000|法|mockup）中的 1:1 大图（≥1000px），排除广告/卖点/授权/说明/尺寸/订单/模板/首图/封面/细节/展示 命名
//   - 兜底通道：无场景类目录时，接受该 SKU 全部 1:1 大图（白底/首图等）
//   - 排除目录：9:16|psd|图标|字体|设计图|尺寸|订单模板|图案
//   - 同场景号去重：优先不带"加标"，其次分辨率更高
//   - 排序：按场景号自然序，无编号按文件名
import sharp from "sharp";
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.argv[2];
const OUT = process.argv[3] ?? resolve(dirname(fileURLToPath(import.meta.url)), "..", ".planning", "import-manifest.json");
if (!BASE) { console.error("用法: node scripts/import-build-manifest.mjs <SKU文件夹> [输出json]"); process.exit(1); }
const ONLY = new Set((process.env.SKUS ?? "").split(",").map((s) => s.trim()).filter(Boolean)); // SKUS 过滤（修复清单用）

const IMG = /\.(jpe?g|png)$/i;
const EXCLUDE_DIR = /9[：:]16|psd|图标|字体|设计图|尺寸|订单模板|图案|元素/i;
// 场景目录规则（2026-12-12 基于三范围实证分析修订）：
// 2000 系（2000/2000A/2000-new/2000x2000/2000_2000x2000/4.2000…）、1000 系、1：1 系、上架图系、
// 场景系（场景/场景图/1-场景图/场景1-1…）、方版、橱窗图、所见所得、白底图、拍摄原图、法/西（外语版）、mockup
const SCENE_DIR = /场景|^2000|^1000(?!psd)|^200(?!\d)|^4\.2000|^1[：:\-－]\s*1|上架|方版|橱窗|所见所得|白底|拍摄原图|^[法西德意]$|mockup/i;
const EXCLUDE_FILE = /广告|卖点|授权|说明|尺寸|颜色|订单|模板|首图|封面|细节|展示|指示|款式/i;

function walk(dir, out, relDir, depth) {
  if (depth > 5) return;
  let es = [];
  try { es = readdirSync(dir); } catch { return; }
  for (const e of es) {
    const p = join(dir, e);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) {
      if (EXCLUDE_DIR.test(e)) continue;
      walk(p, out, relDir + "/" + e, depth + 1);
    } else if (IMG.test(e) && !/^\./.test(e)) out.push({ path: p, rel: relDir + "/" + e });
  }
}
function sceneNo(name) {
  const m = name.match(/场景\D*(\d+)/);
  if (m) return Number(m[1]);
  const plain = name.match(/^(\d+)[._-]/);
  if (plain) return Number(plain[1]);
  return null;
}
function naturalSort(a, b) {
  const na = sceneNo(a.name), nb = sceneNo(b.name);
  if (na !== null && nb !== null && na !== nb) return na - nb;
  return a.name.localeCompare(b.name, "zh-CN", { numeric: true });
}

const folders = readdirSync(BASE).filter((f) => { try { return statSync(join(BASE, f)).isDirectory(); } catch { return false; } }).sort();
const skus = [];
let skipped = 0;
for (const f of folders) {
  const sku = (f.match(/^(CAJJ\d+|CAPS\d+|CAFS\d+)/) ?? [])[1];
  if (!sku) { console.log(`跳过（无法解析 SKU）: ${f}`); skipped++; continue; }
  if (ONLY.size && !ONLY.has(sku)) continue;
  if (sku === "CAJJ260235") { console.log(`跳过 ${sku}（仅 PSD/字体，无 1:1 图）`); skipped++; continue; }
  const files = [];
  walk(join(BASE, f), files, "", 0);

  const strict = [], loose = [];
  for (const it of files) {
    let m = null;
    try { m = await sharp(it.path).metadata(); } catch { continue; }
    if (!m.width || !m.height || Math.abs(m.width / m.height - 1) > 0.02) continue;
    if (m.width < 1000) continue;
    // 只判目录段（不含文件名）——文件名里的"场景/法"等字样不算场景目录（如"沙滩巾多场景图.jpg"）
    const dirSegs = it.rel.split("/").slice(0, -1);
    const inSceneDir = dirSegs.some((d) => SCENE_DIR.test(d));
    const badFile = EXCLUDE_FILE.test(it.rel); // 相对路径整体（含目录名，如"广告图/"）命中排除词
    const entry = { path: it.path, name: it.rel.split("/").pop(), w: m.width };
    if (inSceneDir && !badFile) strict.push(entry);
    else if (!badFile && !EXCLUDE_FILE.test(entry.name)) loose.push(entry);
  }
  let cands = strict.length ? strict : loose;
  if (!cands.length) { console.log(`跳过 ${sku}（无 1:1 大图）`); skipped++; continue; }

  // 同场景号去重：优先无"加标"，其次分辨率高；无编号文件全部保留
  const byNo = new Map();
  const unnumbered = [];
  for (const c of cands) {
    const no = sceneNo(c.name);
    if (no === null) { unnumbered.push(c); continue; }
    const prev = byNo.get(no);
    if (!prev) byNo.set(no, c);
    else {
      const prevMarked = prev.name.includes("加标"), curMarked = c.name.includes("加标");
      const better = curMarked !== prevMarked ? (curMarked ? prev : c) : (c.w > prev.w ? c : prev);
      byNo.set(no, better);
    }
  }
  const chosen = [...byNo.values()].sort(naturalSort).concat(unnumbered.sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true })));
  if (chosen.length > 100) { console.log(`跳过 ${sku}（${chosen.length} 张超上限 100，需人工拆分）`); skipped++; continue; }

  const naming = cands.find((c) => c.name.includes("白底")) ?? chosen[0];
  skus.push({
    sku, folder: f, source: strict.length ? "场景" : "兜底",
    scenes: chosen.map((c) => c.path),
    namingImage: naming.path,
  });
  console.log(`${sku} [${skus[skus.length - 1].source}] ${chosen.length} 张（${chosen.map((c) => c.name).slice(0, 4).join(", ")}…）`);
}
// 同 SKU 多文件夹（如 "CAFS240087" 与 "CAFS240087徐亮"）→ 保留场景图更多的一份
const bySku = new Map();
for (const e of skus) {
  const prev = bySku.get(e.sku);
  if (!prev || e.scenes.length > prev.scenes.length) bySku.set(e.sku, e);
  else if (prev && e.scenes.length === prev.scenes.length) {
    console.log(`重复 SKU ${e.sku}：保留 ${prev.folder}（${prev.scenes.length} 张），跳过 ${e.folder}`);
  }
}
const deduped = [...bySku.values()];
const dupCount = skus.length - deduped.length;
if (dupCount) console.log(`去重：${skus.length} 条 → ${deduped.length} 条（同 SKU 多文件夹）`);
writeFileSync(OUT, JSON.stringify({ base: BASE, skus: deduped }, null, 2));
console.log("");
console.log(`清单完成：${deduped.length} 个 SKU / ${deduped.reduce((s, x) => s + x.scenes.length, 0)} 张图 / 跳过 ${skipped} 个 → ${OUT}`);
