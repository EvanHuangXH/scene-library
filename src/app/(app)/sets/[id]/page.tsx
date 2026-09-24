import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";
import { mapCardRow, type SceneSetCardData } from "@/lib/cards";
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
  return (
    <main>
      <div className="wrap">
        <SceneSetDetail card={card} productId={data.product_id} isMine={isMine} />
      </div>
    </main>
  );
}
