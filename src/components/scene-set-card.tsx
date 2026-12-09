"use client";
import Link from "next/link";
import { FormatBadge, PsdBadge } from "./badges";
import { coverUrl, shortDate } from "@/lib/placeholders";
import type { SceneSetCardData } from "@/lib/cards";

export function SceneSetCard({ set }: { set: SceneSetCardData }) {
  const title = set.name_zh || set.name;
  return (
    <Link className="ss-card reveal" href={`/sets/${set.id}`}>
      <div className="ss-card-media">
        <img
          src={set.cover_url || coverUrl(set.code)}
          onError={(e) => {
            // 签名 URL 过期/缩略图缺失时回退 picsum（设计 §5.5），data-fb 防回退图本身失败时死循环
            const t = e.currentTarget;
            if (!t.dataset.fb) { t.dataset.fb = "1"; t.src = coverUrl(set.code); }
          }}
          alt={title} loading="lazy"
        />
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
