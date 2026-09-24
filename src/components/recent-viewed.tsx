"use client";
import { useEffect, useState } from "react";
import { SceneSetCard } from "./scene-set-card";
import { RevealScope } from "./reveal";
import type { SceneSetCardData } from "@/lib/cards";

const KEY = "scene-library:recent";

export function RecentViewed() {
  const [items, setItems] = useState<SceneSetCardData[]>([]);
  useEffect(() => {
    // 必须延迟到 effect 内读取 localStorage，否则 SSR 首帧与客户端不一致会引发 hydration 报错。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    try { setItems(JSON.parse(localStorage.getItem(KEY) || "[]")); } catch { setItems([]); }
  }, []);
  return (
    <section className="section">
      <div className="wrap">
        <div className="section-head">
          <h2 className="section-title">最近浏览</h2>
          <span className="section-count">保存在本设备</span>
        </div>
        {items.length
          ? <RevealScope><div className="ss-grid">{items.map((s) => <SceneSetCard key={s.id} set={s} />)}</div></RevealScope>
          : <div className="empty">还没有浏览记录。<b>打开任意场景套图</b>后会自动出现在这里。</div>}
      </div>
    </section>
  );
}
