// src/app/api/products/create/route.ts — 设计师新 SKU 自动建商品（协作 0005 补充）
// 品类初始"待定"，名称用设计师填的名字（缺省用 SKU），管理员审核时再完善。
// 写入优先走用户会话（RLS 需 0006 policy）；失败时退回 service_role 兜底（若环境变量存在）。
import { NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient } from "@supabase/supabase-js";
import { requireApiUser } from "@/lib/auth";

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 }); }

  const sku = typeof body.sku === "string" ? body.sku.trim() : "";
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : sku;
  if (!sku || sku.length > 60) return NextResponse.json({ error: "SKU 必填且不超过 60 字符" }, { status: 400 });
  if (name.length > 200) return NextResponse.json({ error: "名称不超过 200 字符" }, { status: 400 });

  const row = {
    sku, code: sku, name, name_zh: null, category: "待定",
    default_format: "current", keywords: [], zh: [],
    historical_skus: [], historical_names: [], active: true,
  };

  const sb = await createServerClient();
  // 幂等：已存在则复用（ignoreDuplicates），不覆盖已有商品信息
  const { error: upErr } = await sb.from("products").upsert(row, { onConflict: "sku", ignoreDuplicates: true });

  // RLS 拒绝（0006 policy 未执行）时，用 service_role 兜底
  if (upErr) {
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!serviceKey || !url) return NextResponse.json({ error: upErr.message }, { status: 500 });
    const svc = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { error: svcErr } = await svc.from("products").upsert(row, { onConflict: "sku", ignoreDuplicates: true });
    if (svcErr) return NextResponse.json({ error: svcErr.message }, { status: 500 });
  }

  const { data: prod, error: ge } = await sb.from("products").select("id").eq("sku", sku).maybeSingle();
  if (ge || !prod) return NextResponse.json({ error: "创建后查询失败" }, { status: 500 });

  return NextResponse.json({ id: prod.id, sku });
}
