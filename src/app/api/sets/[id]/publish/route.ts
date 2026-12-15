// src/app/api/sets/[id]/publish/route.ts — 草稿发布（设计 §5.3 修订版）
// code 兜底：finalize 编号可能与他人 draft 撞号（RLS 隐藏他人 draft），发布时对 published 冲突顺延，
// 保证"已发布 code 在同商品下唯一"；并发发布竞态概率极低，沿用设计已接受的容忍度。
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";
import { isUuid, bumpCode } from "@/lib/upload-logic";

const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;
  const { user } = auth;

  if (!isUuid(id)) return bad("id 必须是 UUID");

  const sb = await createClient();
  const { data: set } = await sb.from("scene_sets")
    .select("id, code, product_id, designer_id, status, scene_count").eq("id", id).maybeSingle();
  if (!set) return NextResponse.json({ error: "套图不存在或无权访问" }, { status: 404 });

  // 协作流（0005）：设计师提交审核后由管理员确认发布；管理员可发布任意套图
  const { data: profile } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") {
    return NextResponse.json({ error: "已提交审核，等待管理员确认发布" }, { status: 403 });
  }
  if (set.status !== "draft") return NextResponse.json({ error: "仅草稿可发布" }, { status: 409 });
  if (set.scene_count < 1) return NextResponse.json({ error: "至少需要 1 个场景" }, { status: 409 });

  let code = set.code;
  for (let i = 0; i < 20; i++) {
    const { data: clash } = await sb.from("scene_sets").select("id")
      .eq("product_id", set.product_id).eq("code", code).eq("status", "published").limit(1);
    if (!clash || clash.length === 0) break;
    code = bumpCode(code);
  }

  const { error } = await sb.from("scene_sets").update({ status: "published", code }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, code });
}
