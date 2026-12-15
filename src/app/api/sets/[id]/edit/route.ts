// src/app/api/sets/[id]/edit/route.ts — 套图元信息编辑（Phase 6 设计 §3.1）
// 范围仅 name/name_zh/format；code 自动编号不可动，商品/场景图/状态不在本期。
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";
import { isUuid } from "@/lib/upload-logic";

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

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const nameZh = typeof body.name_zh === "string" ? body.name_zh.trim() : "";
  const format = body.format;
  if (!name || name.length > 200) return bad("name 必填且不超过 200 字符");
  if (nameZh.length > 200) return bad("name_zh 不超过 200 字符");
  if (format !== "current" && format !== "legacy") return bad("format 必须是 current/legacy");

  const sb = await createClient();
  const { data: set } = await sb.from("scene_sets").select("id, designer_id").eq("id", id).maybeSingle();
  if (!set) return NextResponse.json({ error: "套图不存在或无权访问" }, { status: 404 });
  // 协作 0005：管理员审核时可编辑任意套图名称
  const { data: profile } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (set.designer_id !== user.id && profile?.role !== "admin") {
    return NextResponse.json({ error: "只能编辑自己的套图" }, { status: 403 });
  }

  const { error } = await sb.from("scene_sets")
    .update({ name, name_zh: nameZh || null, format }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
