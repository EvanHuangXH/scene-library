// scripts/asset-stats.mjs
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

async function walk(dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, out);
    else out.push(p);
  }
  return out;
}
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };

const root = process.argv[2];
if (!root) { console.error("用法: node scripts/asset-stats.mjs <目录>"); process.exit(1); }

const files = await walk(root);
const psd = files.filter((f) => f.toLowerCase().endsWith(".psd"));
const imgs = files.filter((f) => /\.(jpe?g|png|webp|tiff?)$/i.test(f));
let originalTotalBytes = 0, sq = 0, vertical = 0, unknown = 0;
for (const f of imgs) {
  const s = await stat(f); originalTotalBytes += s.size;
  try {
    const m = await sharp(f).metadata();
    const r = m.width / m.height;
    if (Math.abs(r - 1) <= 0.1) sq++;
    else if (Math.abs(r - 9 / 16) <= 0.1) vertical++;
    else unknown++;
  } catch { unknown++; }
}
const psdSizes = [];
for (const f of psd) { const s = await stat(f); psdSizes.push(s.size); }
const total = psdSizes.reduce((a, b) => a + b, 0);

const report = {
  sceneSetCount: null, sceneCount: Math.max(sq, vertical) || sq,
  originalTotalBytes, originalImages: imgs.length, sq, vertical, unknownRatio: unknown,
  psdCount: psd.length, psdTotalBytes: total,
  maxPsdBytes: psdSizes.length ? Math.max(...psdSizes) : null,
  psdP50: median(psdSizes), psdP95: pct(psdSizes, 0.95),
  currentCount: null, legacyCount: null, missingPairCount: null, missingPsdCount: null,
};
console.log(JSON.stringify(report, null, 2));
