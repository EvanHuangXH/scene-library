"use client";
// 管理后台面板：待审核 / 删除请求 / 设计师统计 / 邀请设计师（协作 0005）
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "./toast";
import { shortDate } from "@/lib/placeholders";
import { CategoryManager } from "./category-manager";
import type { ReviewRow, DesignerStat } from "@/app/admin/page";

type Tab = "review" | "delete" | "stats" | "cats" | "invite";

export function AdminDashboard({ drafts, trash, stats, adminName }: {
  drafts: ReviewRow[]; trash: ReviewRow[]; stats: DesignerStat[]; adminName: string;
}) {
  const [tab, setTab] = useState<Tab>("review");
  const router = useRouter();

  async function act(url: string, body: Record<string, unknown>, okMsg: string) {
    const res = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({} as Record<string, unknown>));
    if (!res.ok) { toast("操作失败", String(data.error ?? `HTTP ${res.status}`)); return false; }
    toast(okMsg);
    router.refresh();
    return true;
  }

  const publish = (id: string) => act(`/api/sets/${id}/publish`, {}, "已发布");
  const reject = (id: string) => act(`/api/sets/${id}/trash`, {}, "已移入回收站（退回）");
  const approveDelete = (id: string) => act("/api/admin/delete-set", { id }, "已彻底删除（含 R2 对象）");
  const restore = (id: string) => act("/api/admin/restore-set", { id }, "已恢复为已发布");

  const row = (r: ReviewRow) => (
    <div key={r.id} className="adm-row">
      <div className="adm-info">
        <div className="adm-title">{r.name_zh || r.name}<span className="mono"> {r.code}</span></div>
        <div className="adm-sub">
          SKU <span className="mono">{r.products?.code ?? "-"}</span>
          {r.products?.category === "待定" && <span className="badge-warn">品类待定</span>}
          <span className="sep">·</span>设计师 <b>{r.profiles?.name ?? "-"}</b>
          <span className="sep">·</span>{r.scene_count} 个场景
          <span className="sep">·</span>{shortDate(r.updated_at)}
        </div>
      </div>
      <div className="adm-actions">
        <Link className="btn btn-sm btn-ghost" href={`/sets/${r.id}`}>查看/编辑</Link>
        <button className="btn btn-sm btn-dark" onClick={() => void publish(r.id)}>发布</button>
        <button className="btn btn-sm btn-ghost danger" onClick={() => void reject(r.id)}>退回</button>
      </div>
    </div>
  );

  return (
    <div className="adm">
      <div className="mytabs">
        <button className={`mytab ${tab === "review" ? "is-on" : ""}`} onClick={() => setTab("review")}>待审核<span className="mytab-count">{drafts.length}</span></button>
        <button className={`mytab ${tab === "delete" ? "is-on" : ""}`} onClick={() => setTab("delete")}>删除请求<span className="mytab-count">{trash.length}</span></button>
        <button className={`mytab ${tab === "stats" ? "is-on" : ""}`} onClick={() => setTab("stats")}>设计师统计</button>
        <button className={`mytab ${tab === "cats" ? "is-on" : ""}`} onClick={() => setTab("cats")}>品类管理</button>
        <button className={`mytab ${tab === "invite" ? "is-on" : ""}`} onClick={() => setTab("invite")}>邀请设计师</button>
      </div>

      {tab === "review" && (
        <div className="adm-list">
          {drafts.length ? drafts.map(row) : <div className="empty">没有待审核的套图。设计师提交后出现在这里。</div>}
        </div>
      )}

      {tab === "delete" && (
        <div className="adm-list">
          {trash.length ? trash.map((r) => (
            <div key={r.id} className="adm-row">
              <div className="adm-info">
                <div className="adm-title">{r.name_zh || r.name}<span className="mono"> {r.code}</span></div>
                <div className="adm-sub">
                  SKU <span className="mono">{r.products?.code ?? "-"}</span>
                  <span className="sep">·</span>设计师 <b>{r.profiles?.name ?? "-"}</b>
                  <span className="sep">·</span>{r.scene_count} 个场景
                  <span className="sep">·</span>{shortDate(r.updated_at)}
                </div>
              </div>
              <div className="adm-actions">
                <Link className="btn btn-sm btn-ghost" href={`/sets/${r.id}`}>查看</Link>
                <button className="btn btn-sm btn-dark" onClick={() => void approveDelete(r.id)}>批准删除</button>
                <button className="btn btn-sm btn-ghost" onClick={() => void restore(r.id)}>拒绝（恢复）</button>
              </div>
            </div>
          )) : <div className="empty">没有删除申请。设计师申请删除后出现在这里。</div>}
        </div>
      )}

      {tab === "stats" && (
        <div className="adm-stats">
          <table className="adm-table">
            <thead>
              <tr><th>设计师</th><th>已发布套图</th><th>草稿</th><th>回收站</th><th>下载次数</th></tr>
            </thead>
            <tbody>
              {stats.length ? stats.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}<span className="adm-email mono"> {s.email}</span></td>
                  <td>{s.published}</td>
                  <td>{s.draft}</td>
                  <td>{s.trash}</td>
                  <td>{s.downloads}</td>
                </tr>
              )) : <tr><td colSpan={5} className="empty">暂无数据</td></tr>}
            </tbody>
          </table>
          <p className="adm-note">下载次数需在 Supabase SQL Editor 执行 supabase/migrations/0005_collab.sql 后开始累计。</p>
        </div>
      )}

      {tab === "cats" && <CategoryManager />}

      {tab === "invite" && <InviteForm adminName={adminName} />}
    </div>
  );
}

function InviteForm({ adminName }: { adminName: string }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/invite", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, name }),
    });
    const j = await res.json();
    setMsg(j.error ? `失败：${j.error}` : `已发送邀请给 ${email}`);
  }
  return (
    <form className="adm-invite" onSubmit={invite}>
      <p>以管理员 {adminName} 的身份邀请新设计师（发邀请邮件，对方点击链接设置密码）。</p>
      <label className="upw-field">姓名<input value={name} onChange={(e) => setName(e.target.value)} placeholder="姓名" required /></label>
      <label className="upw-field">邮箱<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="邮箱" required /></label>
      <button className="btn btn-dark" type="submit">发送邀请</button>
      {msg && <p>{msg}</p>}
    </form>
  );
}
