"use client";
// 品类管理（协作 0005 扩展）：查看全部品类 → 合并品类 / 单个商品移品类
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { toast } from "./toast";

type Cat = { category: string; cnt: number };
type Prod = { id: string; sku: string; code: string; name: string; name_zh: string | null; category: string; active: boolean };

export function CategoryManager() {
  const [cats, setCats] = useState<Cat[]>([]);
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [prods, setProds] = useState<Prod[]>([]);
  const [loadingProds, setLoadingProds] = useState(false);
  const [merging, setMerging] = useState<string | null>(null);
  const [mergeTarget, setMergeTarget] = useState("");
  const [moving, setMoving] = useState<string | null>(null);
  const [moveTarget, setMoveTarget] = useState("");

  const supabase = createClient();

  async function reloadCats() {
    const { data } = await supabase.rpc("get_category_counts");
    setCats(((data ?? []) as Cat[]).map((c) => ({ ...c, cnt: Number(c.cnt) })));
  }
  useEffect(() => { void reloadCats(); }, []);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return cats;
    return cats.filter((c) => c.category.toLowerCase().includes(s));
  }, [cats, q]);

  async function toggleExpand(cat: string) {
    if (expanded === cat) { setExpanded(null); setProds([]); return; }
    setExpanded(cat);
    setLoadingProds(true);
    try {
      const res = await fetch(`/api/admin/categories/products?category=${encodeURIComponent(cat)}`);
      const data = await res.json().catch(() => ({}));
      setProds((data.products ?? []) as Prod[]);
    } finally { setLoadingProds(false); }
  }

  async function doMerge(from: string) {
    if (!mergeTarget || mergeTarget === from) { toast("请选择目标品类"); return; }
    const res = await fetch("/api/admin/categories/merge", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: mergeTarget }),
    });
    const data = await res.json().catch(() => ({} as Record<string, unknown>));
    if (!res.ok) { toast("合并失败", String(data.error ?? res.status)); return; }
    toast(`已合并 ${data.moved} 个商品到「${mergeTarget}」`);
    setMerging(null); setMergeTarget(""); setExpanded(null);
    void reloadCats();
  }

  async function doMove(p: Prod) {
    if (!moveTarget.trim()) { toast("请输入目标品类名"); return; }
    const res = await fetch(`/api/admin/products/${p.id}/category`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: moveTarget.trim() }),
    });
    const data = await res.json().catch(() => ({} as Record<string, unknown>));
    if (!res.ok) { toast("移动失败", String(data.error ?? res.status)); return; }
    toast(`${p.code} 已移入「${moveTarget.trim()}」`);
    setMoving(null); setMoveTarget("");
    void reloadCats();
    if (expanded) void toggleExpand(expanded);
  }

  return (
    <div className="adm-list">
      <div className="adm-toolbar">
        <input
          className="adm-search" value={q} placeholder="搜索品类名…"
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="adm-note">共 {cats.length} 个品类</span>
      </div>
      {filtered.map((c) => (
        <div key={c.category} className="adm-row">
          <div className="adm-info">
            <div className="adm-title">{c.category}</div>
            <div className="adm-sub">{c.cnt} 个商品</div>
          </div>
          <div className="adm-actions">
            {merging === c.category ? (
              <>
                <select value={mergeTarget} onChange={(e) => setMergeTarget(e.target.value)}>
                  <option value="">合并到…</option>
                  {cats.filter((x) => x.category !== c.category).map((x) => (
                    <option key={x.category} value={x.category}>{x.category}（{x.cnt}）</option>
                  ))}
                </select>
                <button className="btn btn-sm btn-dark" onClick={() => void doMerge(c.category)}>确认合并</button>
                <button className="btn btn-sm btn-ghost" onClick={() => setMerging(null)}>取消</button>
              </>
            ) : (
              <>
                <button className="btn btn-sm btn-ghost" onClick={() => void toggleExpand(c.category)}>
                  {expanded === c.category ? "收起" : "查看商品"}
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => { setMerging(c.category); setMergeTarget(""); }}>合并到…</button>
              </>
            )}
          </div>
          {expanded === c.category && (
            <div className="adm-prods">
              {loadingProds ? <div className="adm-note">加载中…</div>
                : prods.length
                  ? prods.map((p) => (
                      <div key={p.id} className="adm-prod-row">
                        <span className="mono">{p.code}</span>
                        <span className="adm-prod-name">{p.name_zh || p.name}</span>
                        {moving === p.id ? (
                          <span className="adm-actions">
                            <input className="adm-move-input" value={moveTarget} placeholder="目标品类名"
                              onChange={(e) => setMoveTarget(e.target.value)} />
                            <button className="btn btn-sm btn-dark" onClick={() => void doMove(p)}>移动</button>
                            <button className="btn btn-sm btn-ghost" onClick={() => setMoving(null)}>取消</button>
                          </span>
                        ) : (
                          <button className="btn btn-sm btn-ghost" onClick={() => { setMoving(p.id); setMoveTarget(""); }}>移品类</button>
                        )}
                      </div>
                    ))
                  : <div className="adm-note">该品类下没有商品</div>}
            </div>
          )}
        </div>
      ))}
      {!filtered.length && <div className="empty">没有匹配的品类</div>}
    </div>
  );
}
