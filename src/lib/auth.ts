import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function getUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { user: null, profile: null };
  const { data: profile } = await supabase
    .from("profiles").select("id, email, name, role").eq("id", user.id).maybeSingle();
  return { user, profile: profile as { id: string; email: string; name: string; role: string } | null };
}

export async function requireUser() {
  const { user } = await getUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin() {
  const { user, profile } = await getUser();
  if (!user) redirect("/login");
  if (profile?.role !== "admin") redirect("/");
  return { user, profile };
}

// API 路由版鉴权（区别于上面的页面 redirect 版）：未登录返回 JSON 401 响应。
// 用法：const auth = await requireApiUser(); if (auth.unauthorized) return auth.unauthorized; const { user } = auth;
export async function requireApiUser() {
  const { user } = await getUser();
  if (!user) {
    return { user: null, unauthorized: NextResponse.json({ error: "未登录" }, { status: 401 }) };
  }
  return { user, unauthorized: null };
}
