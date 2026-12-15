// src/app/admin/page.tsx — 管理后台：待审核 / 删除请求 / 设计师统计 / 邀请（协作 0005）
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/auth";
import { AdminDashboard } from "@/components/admin-dashboard";

export type ReviewRow = {
  id: string; code: string; name: string; name_zh: string | null; scene_count: number;
  updated_at: string; status: string; designer_id: string;
  products: { code: string; category: string } | null; profiles: { name: string } | null;
};
export type DesignerStat = {
  id: string; name: string; email: string; published: number; draft: number; trash: number; downloads: number;
};

export default async function AdminPage() {
  const { profile } = await requireAdmin();
  const sb = await createClient();

  // 待审核：全部草稿（admin RLS 可见他人 draft）
  const { data: drafts } = await sb.from("scene_sets")
    .select("id, code, name, name_zh, scene_count, updated_at, status, designer_id, products(code, category), profiles(name)")
    .eq("status", "draft")
    .order("updated_at", { ascending: false })
    .range(0, 199);

  // 删除请求：回收站里的他人套图（设计师发起，待批准/拒绝）
  const { data: trash } = await sb.from("scene_sets")
    .select("id, code, name, name_zh, scene_count, updated_at, status, designer_id, products(code, category), profiles(name)")
    .eq("status", "trash")
    .neq("designer_id", profile.id)
    .order("updated_at", { ascending: false })
    .range(0, 199);

  // 设计师统计：套图数按人聚合
  const sets: { id: string; designer_id: string; status: string }[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await sb.from("scene_sets").select("id, designer_id, status").range(off, off + 999);
    if (!data || data.length === 0) break;
    sets.push(...(data as typeof sets));
    if (data.length < 1000) break;
  }
  const { data: profiles } = await sb.from("profiles").select("id, name, email, role");

  // 下载统计（表未建时静默为 0——待用户跑 0005_collab.sql）
  const bySet = new Map<string, number>();
  try {
    for (let off = 0; off < 30000; off += 1000) {
      const { data: ev } = await sb.from("download_events").select("scene_set_id").range(off, off + 999);
      if (!ev || ev.length === 0) break;
      for (const e of ev) bySet.set(e.scene_set_id, (bySet.get(e.scene_set_id) ?? 0) + 1);
      if (ev.length < 1000) break;
    }
  } catch { /* download_events 未建表 */ }

  const stats: DesignerStat[] = (profiles ?? [])
    .filter((p) => p.role === "designer" || p.role === "admin")
    .map((p) => {
      let published = 0, draft = 0, trash = 0, downloads = 0;
      for (const s of sets) {
        if (s.designer_id !== p.id) continue;
        if (s.status === "published") published++;
        else if (s.status === "draft") draft++;
        else if (s.status === "trash") trash++;
        downloads += bySet.get(s.id) ?? 0;
      }
      return { id: p.id, name: p.name, email: p.email, published, draft, trash, downloads };
    })
    .filter((s) => s.published + s.draft + s.trash > 0 || s.downloads > 0)
    .sort((a, b) => b.published - a.published);

  return (
    <main>
      <div className="wrap">
        <header className="page-head">
          <p className="hero-eyebrow">Admin</p>
          <h1 className="page-title">管理后台</h1>
          <p className="page-sub">审核设计师提交的套图 · 处理删除申请 · 查看统计 · 邀请新设计师</p>
        </header>
        <AdminDashboard
          drafts={(drafts ?? []) as unknown as ReviewRow[]}
          trash={(trash ?? []) as unknown as ReviewRow[]}
          stats={stats}
          adminName={profile.name}
        />
      </div>
    </main>
  );
}
