// src/app/api/admin/restore-set/route.ts — 管理员拒绝删除申请：回收站恢复为已发布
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

  const id = typeof body.id === "string" ? body.id : "";
  if (!isUuid(id)) return NextResponse.json({ error: "id 必须是 UUID" }, { status: 400 });

  const sb = await createClient();
  const { data: profile } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return NextResponse.json({ error: "仅管理员可执行" }, { status: 403 });

  const { data: set } = await sb.from("scene_sets").select("id, status").eq("id", id).maybeSingle();
  if (!set) return NextResponse.json({ error: "套图不存在" }, { status: 404 });
  if (set.status !== "trash") return NextResponse.json({ error: "仅回收站套图可恢复" }, { status: 409 });

  const { error } = await sb.from("scene_sets").update({ status: "published" }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
