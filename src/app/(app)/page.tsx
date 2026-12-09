import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { CATEGORIES } from "@/lib/categories";
import { img } from "@/lib/placeholders";
import { cardSelect, mapCardRow } from "@/lib/cards";
import { withCovers } from "@/lib/covers";
import { SceneSetCard } from "@/components/scene-set-card";
import { RevealScope } from "@/components/reveal";
import { RecentViewed } from "@/components/recent-viewed";
import { IconSearch } from "@/components/icons";

export default async function HomePage() {
  const supabase = await createClient();
  const { data: products } = await supabase.from("products").select("category");
  const counts = new Map<string, number>();
  for (const p of (products ?? [])) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);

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
              {CATEGORIES.map((c) => (
                <Link key={c.name} className="cat-card reveal" href={`/search?q=${encodeURIComponent(c.name)}`}>
                  <div className="cat-media"><img src={img(c.seed, 500, 640)} alt={c.zh} loading="lazy" /></div>
                  <div className="cat-body">
                    <span className="cat-name">{c.zh}</span>
                    <span className="cat-sub">{c.name}</span>
                    <span className="cat-count">{counts.get(c.name) ?? 0} 个商品</span>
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
