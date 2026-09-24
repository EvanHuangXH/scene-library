import { redirect } from "next/navigation";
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
