// src/app/api/admin/categories/products/route.ts — 品类管理：某品类下的商品列表
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";

export async function GET(req: Request) {
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;
  const { user } = auth;

  const category = new URL(req.url).searchParams.get("category")?.trim() ?? "";
  if (!category) return NextResponse.json({ error: "category 必填" }, { status: 400 });

  const sb = await createClient();
  const { data: profile } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return NextResponse.json({ error: "仅管理员可执行" }, { status: 403 });

  const { data, error } = await sb.from("products")
    .select("id, sku, code, name, name_zh, category, active")
    .eq("category", category)
    .order("code")
    .range(0, 199);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ products: data ?? [] });
}
