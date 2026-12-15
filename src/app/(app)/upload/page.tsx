import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { UploadWizard } from "@/components/upload-wizard";

export default async function UploadPage() {
  const { user, profile } = await getUser();
  if (!user) redirect("/login");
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
        {/* 性能优化 0007：商品不再全量预载，SKU 输入时远程搜索（/api/products/search） */}
        <UploadWizard products={[]} role={role} />
      </div>
    </main>
  );
}
