// src/app/api/sets/cards/route.ts — 轻量卡片接口（设计 §5 拍板项 4 / §5.3 修订版）
// 供"最近浏览"等按 id 取新鲜卡片 + 签名封面。RLS select 自动做可见性过滤（published 或本人），他人 draft 不返回。
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";
import { presignGet } from "@/lib/r2";
import { cardSelect, mapCardRow } from "@/lib/cards";
import { firstThumbKeys } from "@/lib/covers";
import { isUuid } from "@/lib/upload-logic";

const MAX_IDS = 20;
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });

export async function GET(req: NextRequest) {
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;

  const ids = (req.nextUrl.searchParams.get("ids") ?? "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  if (ids.length < 1 || ids.length > MAX_IDS) return bad(`ids 必须是 1–${MAX_IDS} 个 UUID`);
  if (!ids.every(isUuid)) return bad("ids 包含非 UUID");

  const sb = await createClient();
  const { data: rows, error } = await sb.from("scene_sets").select(cardSelect).in("id", ids);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const cards = (rows ?? []).map(mapCardRow);

  // 每 set 首张 sq 缩略图（PostgREST 无法"每 set 取首张"，取全部按 scene_number 排序后在 JS 取第一）
  const firstThumb = await firstThumbKeys(cards.map((c) => c.id));

  const out = [];
  for (const c of cards) {
    const thumb = firstThumb.get(c.id);
    out.push({ ...c, cover_url: thumb ? await presignGet(thumb) : null });
  }
  return NextResponse.json({ cards: out });
}
