import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";
import { img } from "@/lib/placeholders";
import { cardSelect, mapCardRow, type Product } from "@/lib/cards";
import { withCovers } from "@/lib/covers";
import { SceneSetCard } from "@/components/scene-set-card";
import { RevealScope } from "@/components/reveal";
import { ProductEdit } from "@/components/product-edit";

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { profile } = await getUser();
  const { data } = await supabase.from("products").select("*").eq("id", id).maybeSingle();
  const product = data as Product | null;
  if (!product) {
    return <main><div className="wrap" style={{ padding: 40 }}><div className="empty">未找到该商品。</div></div></main>;
  }
  const { data: sets } = await supabase
    .from("scene_sets").select(cardSelect)
    .eq("product_id", id).eq("status", "published")
    .order("updated_at", { ascending: false });
  const cards = await withCovers((sets ?? []).map(mapCardRow));
  const isAdmin = profile?.role === "admin";

  return (
    <main>
      <div className="wrap">
        <div className="product-header">
          <div className="product-image"><img src={img(product.sku, 600, 600)} alt={product.name} /></div>
          <div>
            <div className="product-crumb"><Link href="/">首页</Link><span className="sep">/</span><span>{product.category}</span></div>
            <h1 className="product-name">{product.name}</h1>
            <div className="product-sub">
              <span className="chip label">SKU</span><span className="chip">{product.sku}</span>
              {product.historical_skus.map((h) => (
                <span key={h}><span className="chip label">历史</span><span className="chip">{h}</span></span>
              ))}
            </div>
            <div className="product-sub" style={{ marginTop: 10 }}>
              {product.keywords.map((k) => <span key={k} className="chip">{k}</span>)}
            </div>
            {isAdmin && <div style={{ marginTop: 14 }}><ProductEdit product={product} /></div>}
          </div>
        </div>
        <section className="section">
          <div className="section-head">
            <h2 className="section-title">场景套图</h2>
            <span className="section-count">{cards.length} 个场景套图</span>
          </div>
          {cards.length
            ? <RevealScope><div className="ss-grid">{cards.map((s) => <SceneSetCard key={s.id} set={s} />)}</div></RevealScope>
            : <div className="empty">这个商品还没有场景套图。</div>}
        </section>
      </div>
    </main>
  );
}
