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

  // 设计师统计：聚合下推数据库（0007_perf.sql 的 RPC），不再全量拉行
  let stats: DesignerStat[] = [];
  try {
    const { data: rows } = await sb.rpc("get_designer_stats");
    stats = ((rows ?? []) as (Omit<DesignerStat, "id"> & { designer_id: string })[]).map((s) => ({
      id: s.designer_id, name: s.name, email: s.email,
      published: Number(s.published ?? 0), draft: Number(s.draft ?? 0),
      trash: Number(s.trash ?? 0), downloads: Number(s.downloads ?? 0),
    }));
  } catch { /* RPC 未部署时统计为空 */ }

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
