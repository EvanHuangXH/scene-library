"use client";
// 最近浏览（设计 §5 拍板项 4）：localStorage 只存轻量元信息，渲染时向 cards 接口取新鲜卡片 + 签名封面，
// 接口自带可见性过滤（他人 draft 不返回），也解决签名 URL 过期问题。
import { useEffect, useState } from "react";
import { SceneSetCard } from "./scene-set-card";
import { RevealScope } from "./reveal";
import { RECENT_KEY, type RecentMeta } from "@/lib/recent";
import type { SceneSetCardData } from "@/lib/cards";

export function RecentViewed() {
  const [items, setItems] = useState<SceneSetCardData[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    // localStorage 读取必须延后到 effect（SSR 首帧一致）；空列表分支的同步 setState 沿用项目惯例豁免。
    let metas: RecentMeta[] = [];
    try { metas = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch {}
    const ids = metas.slice(0, 8).map((m) => m.id);
    if (!ids.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoaded(true);
      return;
    }
    fetch(`/api/sets/cards?ids=${encodeURIComponent(ids.join(","))}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => setItems((d.cards ?? []) as SceneSetCardData[]))
      .catch(() => setItems([]))
      .finally(() => setLoaded(true));
  }, []);
  return (
    <section className="section">
      <div className="wrap">
        <div className="section-head">
          <h2 className="section-title">最近浏览</h2>
          <span className="section-count">保存在本设备</span>
        </div>
        {!loaded
          ? null
          : items.length
            ? <RevealScope><div className="ss-grid">{items.map((s) => <SceneSetCard key={s.id} set={s} />)}</div></RevealScope>
            : <div className="empty">还没有浏览记录。<b>打开任意场景套图</b>后会自动出现在这里。</div>}
      </div>
    </section>
  );
}
