import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";
import { cardSelect, mapCardRow } from "@/lib/cards";
import { withCovers } from "@/lib/covers";
import { MySetsGrid } from "@/components/my-sets-grid";

const PAGE_SIZE = 100;

export default async function MySetsPage({ searchParams }: { searchParams: Promise<{ filter?: string; page?: string }> }) {
  const { filter, page } = await searchParams;
  const pageNum = Math.max(1, parseInt(page ?? "1", 10) || 1);
  const supabase = await createClient();
  const { user, profile } = await getUser();
  if (!user) redirect("/login");

  // 各状态总数（head:true 只取 count，轻量）
  const { count: totalAll } = await supabase.from("scene_sets").select("id", { count: "exact", head: true }).eq("designer_id", user.id);
  const { count: totalPublished } = await supabase.from("scene_sets").select("id", { count: "exact", head: true }).eq("designer_id", user.id).eq("status", "published");
  const { count: totalDraft } = await supabase.from("scene_sets").select("id", { count: "exact", head: true }).eq("designer_id", user.id).eq("status", "draft");
  const { count: totalTrash } = await supabase.from("scene_sets").select("id", { count: "exact", head: true }).eq("designer_id", user.id).eq("status", "trash");
  const total = totalAll ?? 0;

  // 我的下载次数（download_events 表未建时静默为 0）
  let totalDownloads = 0;
  try {
    const myIds = [];
    for (let off = 0; ; off += 1000) {
      const { data: ids } = await supabase.from("scene_sets").select("id").eq("designer_id", user.id).range(off, off + 999);
      if (!ids || ids.length === 0) break;
      myIds.push(...ids.map((x) => x.id));
      if (ids.length < 1000) break;
    }
    for (let i = 0; i < myIds.length; i += 400) {
      const chunk = myIds.slice(i, i + 400);
      const { count } = await supabase.from("download_events")
        .select("id", { count: "exact", head: true }).in("scene_set_id", chunk);
      totalDownloads += count ?? 0;
    }
  } catch { /* 表未建 */ }

  // 当前页（按更新时间倒序；分页渲染避免上千卡片 + 上千签名 URL 拖垮页面）
  const from = (pageNum - 1) * PAGE_SIZE;
  const { data } = await supabase
    .from("scene_sets").select(cardSelect)
    .eq("designer_id", user.id)
    .order("updated_at", { ascending: false })
    .range(from, from + PAGE_SIZE - 1);
  const cards = await withCovers(((data ?? []) as Parameters<typeof mapCardRow>[0][]).map(mapCardRow));

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageLink = (p: number) => `/my-sets?page=${p}${filter ? `&filter=${encodeURIComponent(filter)}` : ""}`;

  return (
    <main>
      <div className="wrap">
        <header className="page-head">
          <p className="hero-eyebrow">My Scene Sets</p>
          <h1 className="page-title">我的场景套图</h1>
          <p className="page-sub">管理我上传的全部场景套图 · 按最近更新排序</p>
        </header>
        <div className="mystats">
          <div className="mystat"><b>{total}</b><span>场景套图</span></div>
          <div className="mystat"><b>{totalPublished ?? 0}</b><span>已发布</span></div>
          <div className="mystat"><b>{totalDraft ?? 0}</b><span>草稿</span></div>
          <div className="mystat"><b>{totalTrash ?? 0}</b><span>回收站</span></div>
          <div className="mystat"><b>{totalDownloads}</b><span>下载次数</span></div>
        </div>
        <MySetsGrid
          initialCards={cards}
          initialFilter={filter ?? "all"}
          isAdmin={profile?.role === "admin"}
          totals={{ all: total, published: totalPublished ?? 0, draft: totalDraft ?? 0, trash: totalTrash ?? 0 }}
        />
        {totalPages > 1 && (
          <div className="mypager">
            {pageNum > 1
              ? <Link className="btn btn-ghost btn-sm" href={pageLink(pageNum - 1)}>上一页</Link>
              : <span className="btn btn-ghost btn-sm" style={{ opacity: 0.4 }}>上一页</span>}
            <span className="mypager-info">第 {pageNum} / {totalPages} 页（共 {total} 套）</span>
            {pageNum < totalPages
              ? <Link className="btn btn-ghost btn-sm" href={pageLink(pageNum + 1)}>下一页</Link>
              : <span className="btn btn-ghost btn-sm" style={{ opacity: 0.4 }}>下一页</span>}
          </div>
        )}
      </div>
    </main>
  );
}
