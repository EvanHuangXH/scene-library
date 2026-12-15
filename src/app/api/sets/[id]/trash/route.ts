// src/app/api/sets/[id]/trash/route.ts — 移入回收站 = 删除申请（协作 0005）
// 设计师对自己套图发起删除申请（status→trash），管理员在后台最终批准/拒绝；管理员可直接移入。
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth";
import { isUuid } from "@/lib/upload-logic";

const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;
  const { user } = auth;

  if (!isUuid(id)) return bad("id 必须是 UUID");

  const sb = await createClient();
  const { data: set } = await sb.from("scene_sets").select("id, designer_id, status").eq("id", id).maybeSingle();
  if (!set) return NextResponse.json({ error: "套图不存在或无权访问" }, { status: 404 });

  const { data: profile } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (set.designer_id !== user.id && !isAdmin) {
    return NextResponse.json({ error: "只能删除自己的套图" }, { status: 403 });
  }
  if (set.status === "trash") return NextResponse.json({ error: "已在回收站（删除申请已提交）" }, { status: 409 });

  const { error } = await sb.from("scene_sets").update({ status: "trash" }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
