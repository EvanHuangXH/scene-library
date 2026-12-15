"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { IconPlus } from "./icons";

export function SiteNav({ name, email, isAdmin }: { name: string; email: string; isAdmin?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const initial = (name || email || "?").slice(0, 1);
  async function signOut() {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }
  return (
    <header className="nav">
      <div className="nav-inner">
        <Link className="brand" href="/">场景图库</Link>
        <nav className="nav-links">
          <Link href="/" className={pathname === "/" ? "is-active" : ""}>首页</Link>
          <Link href="/my-sets" className={pathname === "/my-sets" ? "is-active" : ""}>我的场景套图</Link>
          {isAdmin && <Link href="/admin" className={pathname === "/admin" ? "is-active" : ""}>管理后台</Link>}
        </nav>
        <div className="nav-spacer" />
        <Link className="btn btn-dark btn-sm nav-cta" href="/upload"><IconPlus /><span>上传套图</span></Link>
        <div className="nav-user">
          <span className="nav-user-label">已登录</span>
          <div className="avatar">{initial}</div>
          <span className="nav-user-name">{name || email}</span>
          <button className="btn btn-ghost btn-sm" onClick={signOut}>退出</button>
        </div>
      </div>
    </header>
  );
}
