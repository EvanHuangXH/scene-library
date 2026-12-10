// src/lib/covers.ts — 卡片封面：每 set 首张 sq 缩略图（scene_number 升序第一条）+ 1h 签名 URL（设计 §5.5；仅服务端使用）
import { createClient } from "@/lib/supabase/server";
import { presignGet } from "@/lib/r2";

/** 每 set 首张 sq 的缩略图 key（仅返回有 thumbnail_path 的）。
 * 性能：id 按 100 个分块查询（超长 .in() 会撞 PostgREST URI 上限导致空结果），并分页规避 max-rows=1000。 */
export async function firstThumbKeys(setIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!setIds.length) return out;
  const sb = await createClient();
  const CHUNK = 100;
  for (let i = 0; i < setIds.length; i += CHUNK) {
    const batch = setIds.slice(i, i + CHUNK);
    for (let off = 0; ; off += 1000) {
      const { data } = await sb.from("scene_files")
        .select("scene_set_id, thumbnail_path")
        .in("scene_set_id", batch)
        .eq("type", "sq")
        .order("scene_number", { ascending: true })
        .range(off, off + 999);
      if (!data || data.length === 0) break;
      for (const f of data as { scene_set_id: string; thumbnail_path: string | null }[]) {
        if (!out.has(f.scene_set_id) && f.thumbnail_path) out.set(f.scene_set_id, f.thumbnail_path);
      }
      if (data.length < 1000) break;
    }
  }
  return out;
}

/** 给卡片数组附加签名封面 URL（无缩略图则 null，前端回退 picsum）。 */
export async function withCovers<T extends { id: string }>(cards: T[]): Promise<(T & { cover_url: string | null })[]> {
  if (!cards.length) return cards as (T & { cover_url: string | null })[];
  const first = await firstThumbKeys(cards.map((c) => c.id));
  const out = new Map<string, string>();
  for (const [sid, key] of first) out.set(sid, await presignGet(key));
  return cards.map((c) => ({ ...c, cover_url: out.get(c.id) ?? null }));
}
