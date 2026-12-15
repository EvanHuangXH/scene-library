import { getUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, profile } = await getUser();
  if (!user) redirect("/login");
  return (
    <>
      <SiteNav name={profile?.name ?? ""} email={user.email ?? ""} isAdmin={profile?.role === "admin"} />
      {children}
      <SiteFooter />
    </>
  );
}
