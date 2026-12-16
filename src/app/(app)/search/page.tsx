import { createClient } from "@/lib/supabase/server";
import { SceneSetCard } from "@/components/scene-set-card";
import { RevealScope } from "@/components/reveal";
import { IconSearch } from "@/components/icons";
import type { SceneSetCardData } from "@/lib/cards";
import { cardSelect, mapCardRow } from "@/lib/cards";
import { withCovers } from "@/lib/covers";

/** 品类精确浏览：取该品类全部商品 id → 分块取已发布套图（不受关键词干扰） */
async function setsByCategory(supabase: Awaited<ReturnType<typeof createClient>>, category: string) {
  const productIds: string[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await supabase.from("products")
      .select("id").eq("category", category).eq("active", true).range(off, off + 999);
    if (!data || data.length === 0) break;
    productIds.push(...(data as { id: string }[]).map((p) => p.id));
    if (data.length < 1000) break;
  }
  const sets: SceneSetCardData[] = [];
  for (let i = 0; i < productIds.length; i += 100) {
    const chunk = productIds.slice(i, i + 100);
    const { data } = await supabase.from("scene_sets")
      .select(cardSelect)
      .in("product_id", chunk)
      .eq("status", "published")
      .order("updated_at", { ascending: false })
      .range(0, 999);
    if (!data || data.length === 0) continue;
    sets.push(...((data as Parameters<typeof mapCardRow>[0][]).map(mapCardRow)));
  }
  sets.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return { productCount: productIds.length, sets: sets.slice(0, 500) };
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string; category?: string }> }) {
  const { q, category } = await searchParams;
  const supabase = await createClient();

  // 品类模式：精确按品类名过滤（首页品类卡片入口）
  if (category) {
    const { productCount, sets } = await setsByCategory(supabase, category);
    const results = await withCovers(sets);
    return (
      <main>
        <div className="wrap" style={{ paddingTop: 34, paddingBottom: 10 }}>
          <form className="search" action="/search" method="get" style={{ maxWidth: 640 }}>
            <span className="search-icon"><IconSearch /></span>
            <input name="q" type="text" defaultValue="" placeholder="搜索商品、关键词、设计师或 SKU..." autoComplete="off" autoFocus />
            <button type="submit" className="btn btn-dark">搜索</button>
          </form>
        </div>
        <section className="section" style={{ paddingTop: 12 }}>
          <div className="wrap">
            <div className="section-head">
              <h2 className="section-title">「{category}」品类</h2>
              <span className="section-count">{productCount} 个商品 · {results.length} 个场景套图</span>
            </div>
            {results.length
              ? <RevealScope><div className="ss-grid">{results.map((s) => <SceneSetCard key={s.id} set={s} />)}</div></RevealScope>
              : <div className="empty">该品类下暂无已发布的场景套图。</div>}
          </div>
        </section>
      </main>
    );
  }

  const { data } = await supabase.rpc("search_scene_sets", { q: q ?? "" });
  const results = await withCovers((data ?? []) as SceneSetCardData[]);
  const { data: designers } = await supabase.rpc("search_designer", { q: q ?? "" });
  const designer = (designers ?? [])[0] as { name: string; set_count: number } | undefined;

  return (
    <main>
      <div className="wrap" style={{ paddingTop: 34, paddingBottom: 10 }}>
        <form className="search" action="/search" method="get" style={{ maxWidth: 640 }}>
          <span className="search-icon"><IconSearch /></span>
          <input name="q" type="text" defaultValue={q ?? ""} placeholder="搜索商品、关键词、设计师或 SKU..." autoComplete="off" autoFocus />
          <button type="submit" className="btn btn-dark">搜索</button>
        </form>
      </div>
      <section className="section" style={{ paddingTop: 12 }}>
        <div className="wrap">
          <div className="section-head" style={{ flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
            <h2 className="section-title" style={{ fontSize: 22 }}>“{q || "全部"}”的搜索结果</h2>
            <span className="section-count">{results.length} 个场景套图</span>
          </div>
          {designer && (
            <div className="designer-banner">
              <span className="badge badge-red"><span className="dot" />设计师</span>
              <span className="db-text"><b>{designer.name}</b> — {designer.set_count} 个场景套图</span>
            </div>
          )}
          {results.length
            ? <RevealScope><div className="ss-grid">{results.map((s) => <SceneSetCard key={s.id} set={s} />)}</div></RevealScope>
            : <div className="empty">没有匹配 <b>“{q}”</b> 的场景套图。试试商品名、关键词或设计师。</div>}
        </div>
      </section>
    </main>
  );
}
