// src/app/api/sets/[id]/psd/route.ts — 补传/覆盖 PSD（设计 §5.3 修订版）
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";
import { headObject } from "@/lib/r2";
import { psdKey, isUuid, isOwnKey, checkExtension } from "@/lib/upload-logic";

const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;
  const { user } = auth;

  if (!isUuid(id)) return bad("id 必须是 UUID");

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return bad("请求体不是合法 JSON"); }

  const key = typeof body.key === "string" ? body.key : "";
  const filename = typeof body.filename === "string" ? body.filename : "";
  if (!isOwnKey(key, user.id) || key !== psdKey(user.id, id)) return bad("psd.key 与本人/套图不匹配");
  if (!checkExtension("psd", filename)) return bad("psd 扩展名必须是 .psd");

  const sb = await createClient();
  const { data: set } = await sb.from("scene_sets").select("id, designer_id").eq("id", id).maybeSingle();
  if (!set) return NextResponse.json({ error: "套图不存在或无权访问" }, { status: 404 });
  if (set.designer_id !== user.id) return NextResponse.json({ error: "只能给自己的套图补传 PSD" }, { status: 403 });

  const obj = await headObject(key);
  if (!obj) return NextResponse.json({ error: `对象不存在：${key}` }, { status: 409 });
  if (obj.contentLength > 1024 * 1024 * 1024) return bad("PSD 超出 1GB 上限");

  // upsert：部分唯一索引 (scene_set_id) where type='psd'，supabase-js 无法表达冲突谓词 → update-then-insert
  const row = {
    scene_set_id: id, scene_number: null, type: "psd",
    storage_path: key, thumbnail_path: null, filename,
    width: null, height: null,
    size: typeof body.size === "number" && body.size > 0 ? body.size : null,
  };
  const { data: updated } = await sb.from("scene_files").update(row)
    .eq("scene_set_id", id).eq("type", "psd").select("id");
  if (!updated || updated.length === 0) {
    const { error: insErr } = await sb.from("scene_files").insert(row);
    if (insErr && insErr.code !== "23505") return NextResponse.json({ error: insErr.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
