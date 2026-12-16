import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { cardSelect, mapCardRow } from "@/lib/cards";
import { withCovers, firstThumbKeys, presignCover } from "@/lib/covers";
import { SceneSetCard } from "@/components/scene-set-card";
import { RevealScope } from "@/components/reveal";
import { RecentViewed } from "@/components/recent-viewed";
import { CategoryCovers } from "@/components/category-covers";
import { IconSearch } from "@/components/icons";

export default async function HomePage() {
  const supabase = await createClient();
  // 品类计数 + 每品类最新套图：聚合下推数据库（0007_perf.sql 的 RPC），不再全量拉行
  // RPC 未部署（用户还没跑 SQL）时优雅降级为空品类
  let categories: { category: string; cnt: number }[] = [];
  let covers: { category: string; set_id: string }[] = [];
  try {
    const { data: catRows } = await supabase.rpc("get_category_counts");
    categories = (catRows ?? []) as { category: string; cnt: number }[];
    const { data: coverRows } = await supabase.rpc("get_category_covers");
    covers = (coverRows ?? []) as { category: string; set_id: string }[];
  } catch { /* RPC 未部署，品类区暂时为空 */ }

  // 只给前 100 个热门品类签名封面（1000 张签名的 CPU 与 30MB 图片载荷是页面/浏览器卡顿主因）
  const topCats = new Set(categories.slice(0, 100).map((c) => c.category));
  const catThumbs = await firstThumbKeys(covers.filter((c) => topCats.has(c.category)).map((c) => c.set_id));
  const catCover = new Map<string, string>();
  await Promise.all(covers.map(async (c) => {
    if (!topCats.has(c.category)) return;
    const thumb = catThumbs.get(c.set_id);
    if (thumb) catCover.set(c.category, await presignCover(thumb));
  }));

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
              {categories.map((c) => (
                <Link key={c.category} className="cat-card reveal" data-cat={c.category} href={`/search?category=${encodeURIComponent(c.category)}`}>
                  <div className={`cat-media${catCover.get(c.category) ? "" : " no-cover"}`}>
                    {catCover.get(c.category)
                      ? <img src={catCover.get(c.category)!} alt={c.category} loading="lazy" />
                      : <div className="nocover-hint">暂无封面</div>}
                  </div>
                  <div className="cat-body">
                    <span className="cat-name">{c.category}</span>
                    <span className="cat-count">{c.cnt} 个商品</span>
                  </div>
                </Link>
              ))}
            </div>
          </RevealScope>
          <CategoryCovers categories={categories.map((c) => c.category)} />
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
