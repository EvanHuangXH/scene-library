import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";
import { UploadWizard, type WizardProduct } from "@/components/upload-wizard";

export default async function UploadPage() {
  const sb = await createClient();
  const { user, profile } = await getUser();
  if (!user) redirect("/login");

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

  const role = profile?.role === "admin" ? "admin" : "designer";

  return (
    <main>
      <div className="wrap">
        <header className="page-head">
          <p className="hero-eyebrow">Upload Scene Set</p>
          <h1 className="page-title">上传场景套图</h1>
          <p className="page-sub">
            {role === "admin"
              ? "拖入方图 → 自动配对场景 → 存草稿或发布。图片直传 R2，不经过服务器中转。"
              : "拖入方图 → 填 SKU 和名称 → 提交审核。管理员确认后发布，关键词与品类由管理员完善。"}
          </p>
        </header>
        <UploadWizard products={(productRows ?? []) as WizardProduct[]} role={role} />
      </div>
    </main>
  );
}
