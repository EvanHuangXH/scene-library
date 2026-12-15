// scripts/slice-manifest.mjs — 把 import-manifest-<tag>.json 切成 6 份给命名代理
// 用法：node scripts/slice-manifest.mjs <tag> [切片数=6]
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tag = process.argv[2];
if (!tag) { console.error("用法: node scripts/slice-manifest.mjs <tag> [n=6]"); process.exit(1); }
const n = Number(process.argv[3] ?? 6);
const m = JSON.parse(readFileSync(join(ROOT, ".planning", `import-manifest-${tag}.json`), "utf8"));
const skus = m.skus;
const size = Math.ceil(skus.length / n);
const slices = [];
for (let i = 0; i < n; i++) slices.push(skus.slice(i * size, Math.min((i + 1) * size, skus.length)));
for (let i = 0; i < n; i++) {
  if (!slices[i].length) break;
  const obj = {};
  slices[i].forEach((e, j) => { obj[String(j)] = e; });
  writeFileSync(join(ROOT, ".planning", `manifest-${tag}-slice-${i}.json`), JSON.stringify(obj, null, 2));
  console.log(`manifest-${tag}-slice-${i}.json: ${slices[i].length} 条`);
}
console.log(`共 ${skus.length} 条 → ${Math.min(n, Math.ceil(skus.length / Math.max(1, size)))} 个切片`);
