// src/app/api/upload/finalize/route.ts — 收尾落库（设计 §5.3 修订版）
// RLS 要点：scene_files 的 delete 策略仅 admin（0002:53），故幂等采用"逐行 update 后 insert"，
// 不删旧行 —— 向导每次进入生成新 setId，同 setId 重试 items 相同，幂等成立。
// code 编号：finalize 时 user 客户端 count 只含 published + 本人（他人 draft 被 RLS 隐藏），
// 可能与他人 draft 撞号 → publish 接口做 published 冲突兜底顺延。
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";
import { headObject } from "@/lib/r2";
import { sqKey, thKey, psdKey, isUuid, isOwnKey, checkExtension, checkAspectRatio, checkContentType, generateSetCode, extOf } from "@/lib/upload-logic";

const MAX_ITEMS = 100;
const SQ_LIMIT = 21 * 1024 * 1024;   // 方图/缩略图 ≤21MB（预签名 PUT 无 content-length-range，尺寸上限在 finalize 强制）
const PSD_LIMIT = 1024 * 1024 * 1024; // PSD ≤1GB
const bad = (msg: string) => NextResponse.json({ error: msg }, { status: 400 });

type Item = { seq: number; filename: string; key: string; width: number; height: number; size: number | null; thumb: string | null };

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;
  const { user } = auth;

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return bad("请求体不是合法 JSON"); }

  const setId = typeof body.setId === "string" ? body.setId : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const nameZh = typeof body.name_zh === "string" ? body.name_zh.trim() : "";
  const format = body.format;
  const status = body.status;
  const productId = typeof body.product_id === "string" ? body.product_id : "";
  const items = Array.isArray(body.items) ? body.items : null;
  const psd = body.psd && typeof body.psd === "object" ? (body.psd as Record<string, unknown>) : null;

  if (!isUuid(setId)) return bad("setId 必须是 UUID");
  if (!name) return bad("name 必填");
  if (format !== "current" && format !== "legacy") return bad("format 必须是 current/legacy");
  if (status !== "draft" && status !== "published") return bad("status 必须是 draft/published");
  if (!items || items.length < 1 || items.length > MAX_ITEMS) return bad(`items 必须是 1–${MAX_ITEMS} 张`);
  if (!isUuid(productId)) return bad("product_id 必须是 UUID");

  const sb = await createClient();

  // ① product 存在且 active
  const { data: product } = await sb.from("products").select("id, code").eq("id", productId).eq("active", true).maybeSingle();
  if (!product) return bad("商品不存在或已下架");

  // ② 逐项校验：key 严格等于按参数重算的期望值（含本人前缀）；1:1 软校验
  const checked: Item[] = [];
  for (const raw of items) {
    const it = raw as Record<string, unknown>;
    const seq = it.seq;
    const filename = typeof it.filename === "string" ? it.filename : "";
    const key = typeof it.key === "string" ? it.key : "";
    if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 1) return bad("item.seq 必须是正整数");
    if (!checkExtension("sq", filename)) return bad(`扩展名不在白名单：${filename}`);
    const expect = sqKey(user.id, setId, seq, extOf(filename));
    if (!isOwnKey(key, user.id) || key !== expect) return bad(`key 与用户/套图不匹配：${key}`);
    if (!checkAspectRatio(Number(it.width), Number(it.height))) return bad(`第 ${seq} 张非 1:1（偏差 >2%）`);
    const size = typeof it.size === "number" && it.size > 0 ? it.size : null;
    checked.push({ seq, filename, key, width: Number(it.width), height: Number(it.height), size, thumb: null });
  }
  if (psd) {
    const pKey = typeof psd.key === "string" ? psd.key : "";
    const pName = typeof psd.filename === "string" ? psd.filename : "";
    if (!isOwnKey(pKey, user.id) || pKey !== psdKey(user.id, setId)) return bad("psd.key 不匹配");
    if (!checkExtension("psd", pName)) return bad("psd 扩展名必须是 .psd");
  }

  // ③ HEAD 确认方图+缩略图（+PSD）对象存在且合规，防"发布后图缺失"；尺寸/类型上限在此强制（修订 v2）
  for (const it of checked) {
    const sq = await headObject(it.key);
    if (!sq) return NextResponse.json({ error: `对象不存在：${it.key}` }, { status: 409 });
    if (sq.contentLength < 1 || sq.contentLength > SQ_LIMIT) return bad(`第 ${it.seq} 张超出大小上限（≤21MB）`);
    if (!sq.contentType || !checkContentType("sq", sq.contentType)) return bad(`第 ${it.seq} 张 Content-Type 不在允许集`);
    // 缩略图缺失仅置 thumbnail_path=null（设计 §7：缩略图失败原图仍可用，卡片回退 picsum），不拒绝收尾
    const thKeyStr = thKey(user.id, setId, it.seq);
    const th = await headObject(thKeyStr);
    if (th && th.contentLength > SQ_LIMIT) return bad(`第 ${it.seq} 张缩略图超出大小上限`);
    it.thumb = th ? thKeyStr : null;
  }
  if (psd) {
    const p = await headObject(String(psd.key));
    if (!p) return NextResponse.json({ error: `对象不存在：${psd.key}` }, { status: 409 });
    if (p.contentLength > PSD_LIMIT) return bad("PSD 超出 1GB 上限");
  }

  // ④ 幂等 upsert scene_sets（重试友好）；已发布套图不可通过上传台修改
  const { data: existing } = await sb.from("scene_sets").select("id, status").eq("id", setId).maybeSingle();
  if (existing && existing.status !== "draft") return NextResponse.json({ error: "已发布的套图不可通过上传台修改" }, { status: 409 });

  const { count } = await sb.from("scene_sets").select("id", { count: "exact", head: true }).eq("product_id", productId);
  const code = generateSetCode(product.code, count ?? 0);

  const setRow = { id: setId, code, name, name_zh: nameZh || null, product_id: productId, designer_id: user.id, format, status };
  if (existing) {
    const { error } = await sb.from("scene_sets").update(setRow).eq("id", setId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const { error } = await sb.from("scene_sets").insert(setRow);
    if (error) {
      if (error.code === "23505") return NextResponse.json({ error: "setId 冲突（他人套图或并发）" }, { status: 409 });
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  // ⑤ 逐行 upsert scene_files（update-then-insert；RLS 无设计师 delete 权限，故不删旧行）
  // scene_number = 数组位置 i+1（设计 §5.1：编号在收尾时按最终排序映射；key 含 seq 而非编号，重排无需重新签名）
  for (const [i, it] of checked.entries()) {
    const sceneNumber = i + 1;
    const row = {
      scene_set_id: setId, scene_number: sceneNumber, type: "sq",
      storage_path: it.key, thumbnail_path: it.thumb,
      filename: it.filename, width: it.width, height: it.height, size: it.size,
    };
    const { data: updated } = await sb.from("scene_files").update(row)
      .eq("scene_set_id", setId).eq("scene_number", sceneNumber).eq("type", "sq").select("id");
    if (!updated || updated.length === 0) {
      const { error: insErr } = await sb.from("scene_files").insert(row);
      if (insErr && insErr.code !== "23505") return NextResponse.json({ error: insErr.message }, { status: 500 });
    }
  }
  if (psd) {
    const row = {
      scene_set_id: setId, scene_number: null, type: "psd",
      storage_path: String(psd.key), thumbnail_path: null,
      filename: String(psd.filename), width: null, height: null,
      size: typeof psd.size === "number" && psd.size > 0 ? psd.size : null,
    };
    const { data: updated } = await sb.from("scene_files").update(row)
      .eq("scene_set_id", setId).eq("type", "psd").select("id");
    if (!updated || updated.length === 0) {
      const { error: insErr } = await sb.from("scene_files").insert(row);
      if (insErr && insErr.code !== "23505") return NextResponse.json({ error: insErr.message }, { status: 500 });
    }
  }

  return NextResponse.json({ id: setId });
}
