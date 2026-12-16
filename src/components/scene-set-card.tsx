"use client";
import Link from "next/link";
import { FormatBadge, PsdBadge } from "./badges";
import { shortDate } from "@/lib/placeholders";
import type { SceneSetCardData } from "@/lib/cards";

export function SceneSetCard({ set }: { set: SceneSetCardData }) {
  const title = set.name_zh || set.name;
  return (
    <Link className="ss-card reveal" href={`/sets/${set.id}`}>
      <div className="ss-card-media">
        {set.cover_url
          ? <img
              src={set.cover_url}
              onError={(e) => {
                // 首次失败先重试一次（R2 瞬时网络抖动很常见）；仍失败才回退无封面占位
                const t = e.currentTarget;
                if (!t.dataset.retried) {
                  t.dataset.retried = "1";
                  setTimeout(() => { t.src = ""; setTimeout(() => { t.src = set.cover_url!; }, 100); }, 1200);
                  return;
                }
                t.style.display = "none";
                const p = t.parentElement;
                if (p) p.classList.add("no-cover");
              }}
              alt={title} loading="lazy"
            />
          : <div className="nocover-hint">暂无封面</div>}
      </div>
      <div className="ss-card-body">
        <div className="ss-card-top">
          <h3 className="ss-card-title">{title}</h3>
          <div className="ss-card-badges"><FormatBadge format={set.format} /><PsdBadge present={set.psd_present} /></div>
        </div>
        <p className="ss-card-sub">{set.name}</p>
        <p className="ss-card-product">{set.product_name_zh ? `${set.product_name_zh} · ` : ""}{set.product_name}</p>
        <p className="ss-card-meta">设计 {set.designer_name} · {set.scene_count} 个场景 · 更新于 {shortDate(set.updated_at)}</p>
      </div>
    </Link>
  );
}
