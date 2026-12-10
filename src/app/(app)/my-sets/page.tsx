import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";
import { cardSelect, mapCardRow } from "@/lib/cards";
import { withCovers } from "@/lib/covers";
import { MySetsGrid } from "@/components/my-sets-grid";

export default async function MySetsPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const { filter } = await searchParams;
  const supabase = await createClient();
  const { user, profile } = await getUser();
  if (!user) redirect("/login");
  const rows: Parameters<typeof mapCardRow>[0][] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await supabase
      .from("scene_sets").select(cardSelect)
      .eq("designer_id", user.id)
      .order("updated_at", { ascending: false })
      .range(off, off + 999);
    if (!data || data.length === 0) break;
    rows.push(...(data as Parameters<typeof mapCardRow>[0][]));
    if (data.length < 1000) break;
  }
  const cards = await withCovers(rows.map(mapCardRow));
  const counts = {
    published: cards.filter((c) => c.status === "published").length,
    draft: cards.filter((c) => c.status === "draft").length,
    trash: cards.filter((c) => c.status === "trash").length,
  };
  const totalScenes = cards.reduce((n, c) => n + c.scene_count, 0);

  return (
    <main>
      <div className="wrap">
        <header className="page-head">
          <p className="hero-eyebrow">My Scene Sets</p>
          <h1 className="page-title">我的场景套图</h1>
          <p className="page-sub">管理我上传的全部场景套图 · 按最近更新排序</p>
        </header>
        <div className="mystats">
          <div className="mystat"><b>{cards.length}</b><span>场景套图</span></div>
          <div className="mystat"><b>{totalScenes}</b><span>场景</span></div>
          <div className="mystat"><b>{counts.draft}</b><span>草稿</span></div>
          <div className="mystat"><b>{counts.trash}</b><span>回收站</span></div>
        </div>
        <MySetsGrid initialCards={cards} initialFilter={filter ?? "all"} isAdmin={profile?.role === "admin"} />
      </div>
    </main>
  );
}
