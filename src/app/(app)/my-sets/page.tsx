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

  // 各状态总数 + 下载次数：聚合下推数据库（0007_perf.sql 的 RPC），1 次调用替代多次 count
  const { data: counts } = await supabase.rpc("get_my_set_counts", { uid: user.id });
  const c = (counts?.[0] ?? {}) as { total: number; published: number; draft: number; trash: number };
  const total = Number(c.total ?? 0);
  const totalPublished = Number(c.published ?? 0);
  const totalDraft = Number(c.draft ?? 0);
  const totalTrash = Number(c.trash ?? 0);

  let totalDownloads = 0;
  try {
    const { data: dl } = await supabase.rpc("get_my_downloads", { uid: user.id });
    totalDownloads = Number(dl ?? 0);
  } catch { /* RPC 未部署时静默为 0 */ }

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
          <div className="mystat"><b>{totalPublished}</b><span>已发布</span></div>
          <div className="mystat"><b>{totalDraft}</b><span>草稿</span></div>
          <div className="mystat"><b>{totalTrash}</b><span>回收站</span></div>
          <div className="mystat"><b>{totalDownloads}</b><span>下载次数</span></div>
        </div>
        <MySetsGrid
          initialCards={cards}
          initialFilter={filter ?? "all"}
          isAdmin={profile?.role === "admin"}
          totals={{ all: total, published: totalPublished, draft: totalDraft, trash: totalTrash }}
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
