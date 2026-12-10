import { createClient } from "@/lib/supabase/server";
import { UploadWizard, type WizardProduct } from "@/components/upload-wizard";

export default async function UploadPage() {
  const sb = await createClient();
  const { data: products } = await sb.from("products")
    .select("id, code, name, name_zh, default_format")
    .eq("active", true)
    .order("code")
    .limit(10000);

  return (
    <main>
      <div className="wrap">
        <header className="page-head">
          <p className="hero-eyebrow">Upload Scene Set</p>
          <h1 className="page-title">上传场景套图</h1>
          <p className="page-sub">拖入方图 → 自动配对场景 → 存草稿或发布。图片直传 R2，不经过服务器中转。</p>
        </header>
        <UploadWizard products={(products ?? []) as WizardProduct[]} />
      </div>
    </main>
  );
}
