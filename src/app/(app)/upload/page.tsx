import { createClient } from "@/lib/supabase/server";
import { UploadWizard, type WizardProduct } from "@/components/upload-wizard";

export default async function UploadPage() {
  const sb = await createClient();
  const productRows: { id: string; code: string; name: string; name_zh: string | null; default_format: string }[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await sb.from("products")
      .select("id, code, name, name_zh, default_format")
      .eq("active", true)
      .order("code")
      .range(off, off + 999);
    if (!data || data.length === 0) break;
    productRows.push(...(data as typeof productRows));
    if (data.length < 1000) break;
  }

  return (
    <main>
      <div className="wrap">
        <header className="page-head">
          <p className="hero-eyebrow">Upload Scene Set</p>
          <h1 className="page-title">上传场景套图</h1>
          <p className="page-sub">拖入方图 → 自动配对场景 → 存草稿或发布。图片直传 R2，不经过服务器中转。</p>
        </header>
        <UploadWizard products={(productRows ?? []) as WizardProduct[]} />
      </div>
    </main>
  );
}
