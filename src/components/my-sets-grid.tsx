"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { FormatBadge, PsdBadge } from "./badges";
import { shortDate } from "@/lib/placeholders";
import { toast } from "./toast";
import type { SceneSetCardData } from "@/lib/cards";

const TABS = [["all", "全部"], ["published", "已发布"], ["draft", "草稿"], ["trash", "回收站"]] as const;
const STATUS: Record<string, { label: string; badge: string }> = {
  published: { label: "已发布", badge: "badge-green" },
  draft: { label: "草稿", badge: "badge-gray" },
  trash: { label: "回收站", badge: "badge-gray" },
};

export function MySetsGrid({ initialCards, initialFilter, isAdmin, totals }: {
  initialCards: SceneSetCardData[]; initialFilter: string; isAdmin: boolean;
  totals: { all: number; published: number; draft: number; trash: number };
}) {
  const [filter, setFilter] = useState(initialFilter);
  const [cards, setCards] = useState(initialCards);
  const router = useRouter();
  const supabase = createClient();

  function count(k: string) { return k === "all" ? totals.all : totals[k as "published" | "draft" | "trash"] ?? 0; }
  function emptyText() {
    if (filter === "trash") return "回收站是空的。";
    if (filter === "draft") return "没有草稿。上传后点「存草稿」会出现在这里。";
    if (filter === "published") return "还没有已发布的作品。";
    return "还没有场景套图，点右上角「上传套图」开始。";
  }

  async function setStatus(id: string, status: "draft" | "published" | "trash") {
    const { error } = await supabase.from("scene_sets").update({ status }).eq("id", id);
    if (error) { toast("操作失败", error.message); return; }
    setCards((prev) => prev.map((c) => (c.id === id ? { ...c, status } : c)));
    router.refresh();
  }
  async function purge(id: string) {
    const { data, error } = await supabase.from("scene_sets").delete().eq("id", id).select("id");
    if (error || !data || data.length === 0) { toast("删除失败", "无权限或记录不存在"); return; }
    setCards((prev) => prev.filter((c) => c.id !== id));
    router.refresh();
  }

  const list = filter === "all" ? cards : cards.filter((c) => c.status === filter);

  return (
    <>
      <div className="mytabs">
        {TABS.map(([k, l]) => (
          <button key={k} className={`mytab ${filter === k ? "is-on" : ""}`} onClick={() => setFilter(k)}>
            {l}<span className="mytab-count">{count(k)}</span>
          </button>
        ))}
      </div>
      <div className="ss-grid">
        {list.length
          ? list.map((c) => {
              const isTrash = c.status === "trash";
              const st = STATUS[c.status];
              const title = c.name_zh || c.name;
              const body = (
                <>
                  <div className="ss-card-media">
                    {c.cover_url
                      ? <img
                          src={c.cover_url}
                          onError={(e) => {
                            const t = e.currentTarget;
                            t.style.display = "none";
                            const p = t.parentElement;
                            if (p) p.classList.add("no-cover");
                          }}
                          alt={title} loading="lazy"
                        />
                      : <div className="nocover-hint">暂无封面</div>}
                    <span className="mycard-status"><span className={`badge ${st.badge}`}><span className="dot" />{st.label}</span></span>
                  </div>
                  <div className="ss-card-body">
                    <div className="ss-card-top">
                      <h3 className="ss-card-title">{title}</h3>
                      <div className="ss-card-badges"><FormatBadge format={c.format} /><PsdBadge present={c.psd_present} /></div>
                    </div>
                    <p className="ss-card-sub">{c.name}</p>
                    <p className="ss-card-product">{c.product_name_zh ? `${c.product_name_zh} · ` : ""}{c.product_name}</p>
                    <p className="ss-card-meta">{c.scene_count} 个场景 · 更新于 {shortDate(c.updated_at)}</p>
                    <div className="mycard-actions">
                      {isTrash
                        ? (<>
                            <button className="btn btn-sm btn-ghost" onClick={() => setStatus(c.id, "draft")}>恢复</button>
                            {isAdmin && <button className="btn btn-sm btn-ghost danger" onClick={() => purge(c.id)}>永久删除</button>}
                          </>)
                        : (<>
                            <button className="btn btn-sm btn-ghost" onClick={(e) => { e.preventDefault(); e.stopPropagation(); router.push(`/sets/${c.id}`); }}>编辑</button>
                            <button className="btn btn-sm btn-ghost danger" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setStatus(c.id, "trash"); }}>{isAdmin ? "移入回收站" : "申请删除"}</button>
                          </>)}
                    </div>
                  </div>
                </>
              );
              return isTrash
                ? <div key={c.id} className="ss-card mycard is-trash">{body}</div>
                : <Link key={c.id} className="ss-card mycard" href={`/sets/${c.id}`}>{body}</Link>;
            })
          : <div className="empty" style={{ gridColumn: "1/-1" }}>{emptyText()}</div>}
      </div>
    </>
  );
}
