// src/app/api/products/search/route.ts — 上传页 SKU/商品远程搜索（性能优化 0007）
// GET /api/products/search?q=xxx → 最多 10 条（ilike + trigram 索引）
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";

export async function GET(req: Request) {
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;

  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (!q || q.length > 60) return NextResponse.json({ results: [] });

  const sb = await createClient();
  const pattern = `%${q}%`;
  const { data } = await sb.from("products")
    .select("id, code, name, name_zh, default_format")
    .eq("active", true)
    .or(`code.ilike.${pattern},sku.ilike.${pattern},name.ilike.${pattern},name_zh.ilike.${pattern}`)
    .order("code")
    .limit(10);
  return NextResponse.json({ results: data ?? [] });
}
