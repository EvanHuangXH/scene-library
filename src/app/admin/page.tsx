// src/app/admin/page.tsx
"use client";
import { useState } from "react";

export default function AdminPage() {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/invite", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, name }),
    });
    const j = await res.json();
    setMsg(j.error ? `失败：${j.error}` : `已发送邀请给 ${email}`);
  }
  return (
    <form onSubmit={invite}>
      <h1>邀请设计师</h1>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="姓名" required />
      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="邮箱" required />
      <button className="btn btn-dark" type="submit">发送邀请</button>
      {msg && <p>{msg}</p>}
    </form>
  );
}
