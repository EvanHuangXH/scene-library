import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";
import { mapCardRow, type SceneSetCardData, type Product } from "@/lib/cards";
import { presignGet, presignDownload } from "@/lib/r2";
import type { Scene } from "@/lib/placeholders";
import { SceneSetDetail } from "@/components/scene-set-detail";

export default async function SceneSetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { user, profile } = await getUser();
  const isAdmin = profile?.role === "admin";
  const { data } = await supabase
    .from("scene_sets")
    .select("id, code, name, name_zh, format, scene_count, psd_present, status, updated_at, product_id, designer_id, products(name, name_zh), profiles(name)")
    .eq("id", id).maybeSingle();
  if (!data) {
    return <main><div className="wrap" style={{ padding: 40 }}><div className="empty">未找到该场景套图。</div></div></main>;
  }
  const card: SceneSetCardData = mapCardRow(data);
  const isMine = user != null && data.designer_id === user.id;

  // 审核用：管理员在套图页直接编辑商品（品类/关键词/名称），无需跳转商品页
  let product: Product | null = null;
  if (isAdmin) {
    const { data: prod } = await supabase.from("products")
      .select("id, sku, code, name, name_zh, category, default_format, keywords, zh, historical_skus, historical_names, active, created_at")
      .eq("id", data.product_id).maybeSingle();
    product = (prod ?? null) as Product | null;
  }

  // 真实文件（scene_files）优先：每张 sq 双签名（inline 展示 + attachment 下载，Phase 5 设计 §3.1）
  const { data: files } = await supabase
    .from("scene_files")
    .select("scene_number, storage_path")
    .eq("scene_set_id", id).eq("type", "sq")
    .order("scene_number", { ascending: true });
  let scenes: Scene[] | null = null;
  if (files && files.length > 0) {
    scenes = [];
    for (const f of files) {
      const n = f.scene_number ?? scenes.length + 1;
      const code = `SC-${card.code}-${String(n).padStart(2, "0")}`;
      scenes.push({
        number: n,
        code,
        square: await presignGet(f.storage_path),
        wide: null,
        squareDownload: await presignDownload(f.storage_path, `${code}.jpg`),
      });
    }
  }

  // PSD 下载 URL（Phase 5 设计 §3.2；无 PSD 行则为 null，按钮禁用）
  const { data: psdRow } = await supabase
    .from("scene_files").select("storage_path")
    .eq("scene_set_id", id).eq("type", "psd").maybeSingle();
  const psdUrl = psdRow?.storage_path ? await presignDownload(psdRow.storage_path, `${card.code}.psd`) : null;

  return (
    <main>
      <div className="wrap">
        <SceneSetDetail card={card} productId={data.product_id} isMine={isMine} isAdmin={isAdmin} scenes={scenes} psdUrl={psdUrl} product={product} />
      </div>
    </main>
  );
}
