// src/app/api/products/[id]/edit/route.ts — 商品信息编辑（仅 admin；用户自助纠正命名/品类）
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

  const sb = await createClient();
  const { data: profile } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return NextResponse.json({ error: "仅管理员可编辑商品" }, { status: 403 });

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return bad("请求体不是合法 JSON"); }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const nameZh = typeof body.name_zh === "string" ? body.name_zh.trim() : "";
  const category = typeof body.category === "string" ? body.category.trim() : "";
  const keywords = Array.isArray(body.keywords) ? body.keywords.filter((x): x is string => typeof x === "string").slice(0, 10) : undefined;
  const zh = Array.isArray(body.zh) ? body.zh.filter((x): x is string => typeof x === "string").slice(0, 10) : undefined;
  if (!name || name.length > 200) return bad("name 必填且不超过 200 字符");
  if (nameZh.length > 30) return bad("name_zh 不超过 30 字符");
  if (!category || category.length > 50) return bad("category 必填且不超过 50 字符");

  const { data: product, error: ge } = await sb.from("products").select("id").eq("id", id).maybeSingle();
  if (ge || !product) return NextResponse.json({ error: "商品不存在" }, { status: 404 });

  const patch: Record<string, unknown> = { name, name_zh: nameZh || null, category };
  if (keywords !== undefined) patch.keywords = keywords;
  if (zh !== undefined) patch.zh = zh;

  const { error } = await sb.from("products").update(patch).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
