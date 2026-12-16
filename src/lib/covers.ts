// src/lib/covers.ts — 卡片封面：每 set 首张 sq 缩略图 + 1h 签名 URL（设计 §5.5；仅服务端使用）
import { createClient } from "@/lib/supabase/server";
import { presignGet } from "@/lib/r2";

/** 每 set 一张 sq 缩略图 key（任意一张即可当封面）。
 * 性能：id 按 100 个分块（超长 .in() 会撞 PostgREST URI 上限）；不排序不分页——
 * 100 set × ~8 行 ≈ 800 行，单次查询足够，排序是首页主要耗时来源之一。 */
export async function firstThumbKeys(setIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!setIds.length) return out;
  const sb = await createClient();
  const CHUNK = 100;
  for (let i = 0; i < setIds.length; i += CHUNK) {
    const batch = setIds.slice(i, i + CHUNK);
    const { data } = await sb.from("scene_files")
      .select("scene_set_id, thumbnail_path")
      .in("scene_set_id", batch)
      .eq("type", "sq");
    for (const f of (data ?? []) as { scene_set_id: string; thumbnail_path: string | null }[]) {
      if (!out.has(f.scene_set_id) && f.thumbnail_path) out.set(f.scene_set_id, f.thumbnail_path);
    }
  }
  return out;
}

/** 给卡片数组附加签名封面 URL（无缩略图则 null，前端回退 picsum）。
 * 签名 URL 用 Next 数据缓存复用（50 分钟），避免每页重复签名数百张封面。 */
import { unstable_cache } from "next/cache";
const cachedPresign = unstable_cache(async (key: string) => presignGet(key), ["cover-presign"], { revalidate: 3000 });

/** 带缓存的封面签名（首页品类封面等大列表也复用同一缓存） */
export async function presignCover(key: string): Promise<string> {
  return cachedPresign(key);
}

export async function withCovers<T extends { id: string }>(cards: T[]): Promise<(T & { cover_url: string | null })[]> {
  if (!cards.length) return cards as (T & { cover_url: string | null })[];
  const first = await firstThumbKeys(cards.map((c) => c.id));
  const out = new Map<string, string>();
  await Promise.all([...first.entries()].map(async ([sid, key]) => {
    out.set(sid, await cachedPresign(key));
  }));
  return cards.map((c) => ({ ...c, cover_url: out.get(c.id) ?? null }));
}
