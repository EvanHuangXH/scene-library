// src/app/api/category-covers/route.ts — 品类封面按需签名（首页渐进加载，性能优化 0007）
// POST { categories: string[] } → { covers: { [category]: signedUrl } }
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";
import { firstThumbKeys, presignCover } from "@/lib/covers";

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 }); }

  const cats = Array.isArray(body.categories)
    ? body.categories.filter((x): x is string => typeof x === "string").slice(0, 100)
    : [];
  if (!cats.length) return NextResponse.json({ covers: {} });

  const sb = await createClient();
  const { data: coverRows } = await sb.rpc("get_category_covers");
  const rows = (coverRows ?? []) as { category: string; set_id: string }[];
  const wanted = new Set(cats);
  const picked = rows.filter((r) => wanted.has(r.category));

  const thumbs = await firstThumbKeys(picked.map((r) => r.set_id));
  const covers: Record<string, string> = {};
  await Promise.all(picked.map(async (r) => {
    const thumb = thumbs.get(r.set_id);
    if (thumb) covers[r.category] = await presignCover(thumb);
  }));
  return NextResponse.json({ covers });
}
