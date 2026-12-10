import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { cardSelect, mapCardRow } from "@/lib/cards";
import { withCovers, firstThumbKeys } from "@/lib/covers";
import { presignGet } from "@/lib/r2";
import { SceneSetCard } from "@/components/scene-set-card";
import { RevealScope } from "@/components/reveal";
import { RecentViewed } from "@/components/recent-viewed";
import { IconSearch } from "@/components/icons";

export default async function HomePage() {
  const supabase = await createClient();
  // 品类卡片 = 数据库驱动：按商品品类计数排序渲染（新增半成品自动出现，无需改代码）
  // 注意：PostgREST max-rows=1000，limit 会被截断 → 分页循环取全量
  const productRows: { category: string }[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await supabase.from("products").select("category").eq("active", true).range(off, off + 999);
    if (!data || data.length === 0) break;
    productRows.push(...(data as { category: string }[]));
    if (data.length < 1000) break;
  }
  const counts = new Map<string, number>();
  for (const p of productRows) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  const categories = [...counts.entries()].sort((a, b) => b[1] - a[1]);

  // 每个品类取最新一套已发布套图的真实封面（绝不显示与产品无关的随机图）；同样分页取全量
  const setRows: { id: string; products: { category: string | null }[] | { category: string | null } | null }[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await supabase.from("scene_sets")
      .select("id, products(category)")
      .eq("status", "published")
      .order("updated_at", { ascending: false })
      .range(off, off + 999);
    if (!data || data.length === 0) break;
    setRows.push(...(data as typeof setRows));
    if (data.length < 1000) break;
  }
  const catSetId = new Map<string, string>();
  for (const s of setRows) {
    const cat = Array.isArray(s.products) ? s.products[0]?.category : s.products?.category;
    if (cat && !catSetId.has(cat)) catSetId.set(cat, s.id);
  }
  const catThumbs = await firstThumbKeys([...catSetId.values()]);
  const catCover = new Map<string, string>();
  for (const [cat, setId] of catSetId) {
    const thumb = catThumbs.get(setId);
    if (thumb) catCover.set(cat, await presignGet(thumb));
  }

  const { data: recent } = await supabase
    .from("scene_sets").select(cardSelect)
    .eq("status", "published").order("updated_at", { ascending: false }).limit(4);
  const recentCards = await withCovers((recent ?? []).map(mapCardRow));

  return (
    <main>
      <section className="hero">
        <div className="hero-inner">
          <p className="hero-eyebrow">场景图模板库</p>
          <h1 className="hero-title">你想找哪个商品？</h1>
          <form className="search" action="/search" method="get">
            <span className="search-icon"><IconSearch /></span>
            <input name="q" type="text" placeholder="搜索商品、关键词、设计师或 SKU..." autoComplete="off" />
            <button type="submit" className="btn btn-dark">搜索</button>
          </form>
          <p className="hero-hint">试试 <b>「圣诞卧室」</b>、<b>「雪貂绒毯」</b>，或设计师 <b>「李琳」</b></p>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="section-head"><h2 className="section-title">按品类浏览</h2></div>
          <RevealScope>
            <div className="cat-grid">
              {categories.map(([name, count]) => (
                <Link key={name} className="cat-card reveal" href={`/search?q=${encodeURIComponent(name)}`}>
                  <div className={`cat-media${catCover.get(name) ? "" : " no-cover"}`}>
                    {catCover.get(name)
                      ? <img src={catCover.get(name)!} alt={name} loading="lazy" />
                      : <div className="nocover-hint">暂无封面</div>}
                  </div>
                  <div className="cat-body">
                    <span className="cat-name">{name}</span>
                    <span className="cat-count">{count} 个商品</span>
                  </div>
                </Link>
              ))}
            </div>
          </RevealScope>
        </div>
      </section>

      <RecentViewed />

      <section className="section">
        <div className="wrap">
          <div className="section-head"><h2 className="section-title">最近新增</h2></div>
          <RevealScope>
            <div className="ss-grid">
              {recentCards.map((set) => <SceneSetCard key={set.id} set={set} />)}
            </div>
          </RevealScope>
        </div>
      </section>
    </main>
  );
}
