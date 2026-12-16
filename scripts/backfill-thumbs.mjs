// scripts/backfill-thumbs.mjs — 给缺失缩略图的已发布套图补 th-1.webp + 更新 thumbnail_path
// 幂等：已有缩略图行的套图跳过；th 对象已存在则只补行。
import { createClient } from "@supabase/supabase-js";
import { S3Client, GetObjectCommand, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(resolve(ROOT, ".env.local"))) {
  for (const line of readFileSync(resolve(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim();
  }
}
const service = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const s3 = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
});
const BUCKET = process.env.R2_BUCKET_NAME;
const log = join(ROOT, ".planning", "backfill-thumbs.log");
const say = (s) => { console.log(s); appendFileSync(log, s + "\n"); };
const streamToBuffer = async (stream) => {
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
};

// 1. 找缺缩略图的 published 套图
const pub = [];
for (let off = 0; ; off += 1000) {
  const { data } = await service.from("scene_sets").select("id, code").eq("status", "published").range(off, off + 999);
  if (!data || data.length === 0) break;
  pub.push(...data);
  if (data.length < 1000) break;
}
const withTh = new Set();
for (let i = 0; i < pub.length; i += 100) {
  const { data } = await service.from("scene_files").select("scene_set_id")
    .in("scene_set_id", pub.slice(i, i + 100).map((x) => x.id)).eq("type", "sq").not("thumbnail_path", "is", null);
  for (const f of data ?? []) withTh.add(f.scene_set_id);
}
const todo = pub.filter((p) => !withTh.has(p.id));
say(`待补缩略图套图: ${todo.length}`);

let done = 0, failed = 0, skipped = 0;
for (const set of todo) {
  try {
    // 幂等：重跑时已补过则跳过
    const { data: hasTh } = await service.from("scene_files").select("id")
      .eq("scene_set_id", set.id).eq("type", "sq").not("thumbnail_path", "is", null).limit(1);
    if (hasTh && hasTh.length) { skipped++; continue; }

    const { data: first } = await service.from("scene_files").select("id, storage_path, thumbnail_path")
      .eq("scene_set_id", set.id).eq("type", "sq").order("scene_number", { ascending: true }).limit(1);
    if (!first || first.length === 0) { say(`${set.code} 无 sq 行，跳过`); skipped++; continue; }
    const row = first[0];
    const segs = row.storage_path.split("/"); // uploads/{uid}/{sid}/sq-{seq}.{ext}
    const seq = segs[3].replace(/^sq-/, "").split(".")[0];
    const thKey = `uploads/${segs[1]}/${segs[2]}/th-${seq}.webp`;

    // th 对象已存在 → 只补行
    let thBuf = null;
    try { await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: thKey })); }
    catch {
      const obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: row.storage_path }));
      const sqBuf = await streamToBuffer(obj.Body);
      thBuf = await sharp(sqBuf).resize(512, 512).webp({ quality: 80 }).toBuffer();
      await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: thKey, Body: thBuf, ContentType: "image/webp" }));
    }
    const { error } = await service.from("scene_files").update({ thumbnail_path: thKey }).eq("id", row.id);
    if (error) throw new Error(error.message);
    done++;
    if (done % 20 === 0) say(`进度 ${done}/${todo.length}`);
  } catch (e) {
    failed++;
    say(`✗ ${set.code}: ${e.message}`);
  }
}
say(`完成：${done} 补齐 / ${skipped} 跳过 / ${failed} 失败`);
