// src/app/api/admin/categories/merge/route.ts — 品类管理：合并（把 from 品类全部并入 to）
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;
  const { user } = auth;

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 }); }

  const from = typeof body.from === "string" ? body.from.trim() : "";
  const to = typeof body.to === "string" ? body.to.trim() : "";
  if (!from || !to || from === to) return NextResponse.json({ error: "from/to 必填且不能相同" }, { status: 400 });

  const sb = await createClient();
  const { data: profile } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return NextResponse.json({ error: "仅管理员可执行" }, { status: 403 });

  const { data: moved, error } = await sb.from("products")
    .update({ category: to }).eq("category", from).select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, moved: moved?.length ?? 0 });
}
