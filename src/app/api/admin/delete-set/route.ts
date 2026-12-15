// src/app/api/admin/delete-set/route.ts — 管理员批准删除（协作 0005）
// 硬删 scene_sets（cascade 掉 scene_files 行）+ 清理 R2 对象（方图/缩略图/PSD）
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";
import { isUuid } from "@/lib/upload-logic";
import { getR2 } from "@/lib/r2";
import { DeleteObjectsCommand } from "@aws-sdk/client-s3";

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;
  const { user } = auth;

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 }); }

  const id = typeof body.id === "string" ? body.id : "";
  if (!isUuid(id)) return NextResponse.json({ error: "id 必须是 UUID" }, { status: 400 });

  const sb = await createClient();
  const { data: profile } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return NextResponse.json({ error: "仅管理员可执行" }, { status: 403 });

  // 先取全部文件 key（删除 DB 行前）
  const { data: files } = await sb.from("scene_files")
    .select("storage_path, thumbnail_path").eq("scene_set_id", id);
  const { data: set } = await sb.from("scene_sets").select("id, status").eq("id", id).maybeSingle();
  if (!set) return NextResponse.json({ error: "套图不存在" }, { status: 404 });

  // 硬删 DB 行（RLS 仅 admin 有 delete 策略；scene_files 级联）
  const { data: deleted, error: delErr } = await sb.from("scene_sets").delete().eq("id", id).select("id");
  if (delErr || !deleted || deleted.length === 0) {
    return NextResponse.json({ error: delErr?.message ?? "删除失败（无权限或不存在）" }, { status: 500 });
  }

  // 清理 R2 对象（失败不阻断——孤儿对象清理在 backlog）
  const keys = (files ?? []).flatMap((f) => [f.storage_path, f.thumbnail_path]).filter((k): k is string => !!k);
  if (keys.length) {
    try {
      const { client, bucket } = getR2();
      // DeleteObjects 单次上限 1000；这里分块稳妥
      for (let i = 0; i < keys.length; i += 1000) {
        const chunk = keys.slice(i, i + 1000).map((Key) => ({ Key }));
        await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: chunk } }));
      }
    } catch (e) {
      console.error("R2 清理失败（将留待孤儿清理）:", e);
    }
  }

  return NextResponse.json({ ok: true, removedFiles: keys.length });
}
