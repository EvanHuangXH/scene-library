import { createClient } from "@/lib/supabase/server";
import { SceneSetCard } from "@/components/scene-set-card";
import { RevealScope } from "@/components/reveal";
import { IconSearch } from "@/components/icons";
import type { SceneSetCardData } from "@/lib/cards";
import { withCovers } from "@/lib/covers";

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const supabase = await createClient();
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
