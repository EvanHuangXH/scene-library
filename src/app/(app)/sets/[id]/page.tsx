import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";
import { mapCardRow, type SceneSetCardData } from "@/lib/cards";
import { presignGet } from "@/lib/r2";
import type { Scene } from "@/lib/placeholders";
import { SceneSetDetail } from "@/components/scene-set-detail";

export default async function SceneSetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { user } = await getUser();
  const { data } = await supabase
    .from("scene_sets")
    .select("id, code, name, name_zh, format, scene_count, psd_present, status, updated_at, product_id, designer_id, products(name, name_zh), profiles(name)")
    .eq("id", id).maybeSingle();
  if (!data) {
    return <main><div className="wrap" style={{ padding: 40 }}><div className="empty">未找到该场景套图。</div></div></main>;
  }
  const card: SceneSetCardData = mapCardRow(data);
  const isMine = user != null && data.designer_id === user.id;

  // 真实文件（scene_files）优先并签发 1h 签名 URL；无文件的种子套图在组件里回退 picsum 占位（设计 §5.5）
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
      scenes.push({
        number: n,
        code: `SC-${card.code}-${String(n).padStart(2, "0")}`,
        square: await presignGet(f.storage_path),
        wide: null,
      });
    }
  }

  return (
    <main>
      <div className="wrap">
        <SceneSetDetail card={card} productId={data.product_id} isMine={isMine} scenes={scenes} />
      </div>
    </main>
  );
}
