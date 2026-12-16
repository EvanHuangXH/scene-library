// src/app/api/admin/products/[id]/category/route.ts — 品类管理：移动单个商品到指定品类
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";
import { isUuid } from "@/lib/upload-logic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;
  const { user } = auth;

  if (!isUuid(id)) return NextResponse.json({ error: "id 必须是 UUID" }, { status: 400 });

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 }); }

  const category = typeof body.category === "string" ? body.category.trim() : "";
  if (!category || category.length > 50) return NextResponse.json({ error: "category 必填且不超过 50 字符" }, { status: 400 });

  const sb = await createClient();
  const { data: profile } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return NextResponse.json({ error: "仅管理员可执行" }, { status: 403 });

  const { error } = await sb.from("products").update({ category }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
