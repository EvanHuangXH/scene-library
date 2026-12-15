// src/app/api/downloads/route.ts — 下载统计记录（协作 0005）
// POST { set_id, kind: 'sq'|'zip'|'psd', file_id? }；download_events 表未建时静默跳过（统计功能待 SQL 激活）
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";
import { isUuid } from "@/lib/upload-logic";

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;
  const { user } = auth;

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 }); }

  const setId = typeof body.set_id === "string" ? body.set_id : "";
  const kind = body.kind;
  const fileId = typeof body.file_id === "string" && isUuid(body.file_id) ? body.file_id : null;
  if (!isUuid(setId)) return NextResponse.json({ error: "set_id 必须是 UUID" }, { status: 400 });
  if (kind !== "sq" && kind !== "zip" && kind !== "psd") return NextResponse.json({ error: "kind 非法" }, { status: 400 });

  const sb = await createClient();
  try {
    const { error } = await sb.from("download_events").insert({
      scene_set_id: setId, scene_file_id: fileId, kind, downloader_id: user.id,
    });
    // 表未建（用户还没跑 0005_collab.sql）→ 静默跳过，不影响下载本身
    if (error && !/does not exist|relation/i.test(error.message)) {
      console.error("download_events insert:", error.message);
    }
  } catch (e) {
    console.error("download_events insert failed:", e);
  }
  return NextResponse.json({ ok: true });
}
