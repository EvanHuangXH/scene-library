// src/app/login/page.tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const router = useRouter();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setErr(error.message);
    else router.push("/");
  }
  return (
    <form onSubmit={submit} className="login">
      <h1>场景图库</h1>
      <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="邮箱" autoComplete="email" required />
      <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="密码" autoComplete="current-password" required />
      {err && <p className="err">{err}</p>}
      <button type="submit" className="btn btn-dark">登录</button>
    </form>
  );
}
