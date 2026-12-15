"use client";
// 商品信息编辑表单（仅 admin 可见入口；含关键词编辑——协作 0005）
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "./toast";
import type { Product } from "@/lib/cards";

export function ProductEdit({ product }: { product: Product }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(product.name);
  const [nameZh, setNameZh] = useState(product.name_zh ?? "");
  const [category, setCategory] = useState(product.category);
  const [keywords, setKeywords] = useState((product.keywords ?? []).join(", "));
  const [zh, setZh] = useState((product.zh ?? []).join("，"));
  const [saving, setSaving] = useState(false);

  function startEdit() {
    setName(product.name);
    setNameZh(product.name_zh ?? "");
    setCategory(product.category);
    setKeywords((product.keywords ?? []).join(", "));
    setZh((product.zh ?? []).join("，"));
    setEditing(true);
  }
  async function save() {
    if (!name.trim()) { toast("名称不能为空"); return; }
    if (!category.trim()) { toast("品类不能为空"); return; }
    setSaving(true);
    try {
      const res = await fetch(`/api/products/${product.id}/edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(), name_zh: nameZh.trim() || null, category: category.trim(),
          keywords: keywords.split(/[,，]/).map((x) => x.trim()).filter(Boolean).slice(0, 10),
          zh: zh.split(/[,，]/).map((x) => x.trim()).filter(Boolean).slice(0, 10),
        }),
      });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) { toast("保存失败", String(data.error ?? `HTTP ${res.status}`)); return; }
      toast("已保存");
      setEditing(false);
      router.refresh();
    } catch (e) {
      toast("保存失败", e instanceof Error ? e.message : "网络错误");
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return <button className="btn btn-sm btn-ghost" onClick={startEdit}>编辑商品信息</button>;
  }
  return (
    <div className="scene-edit">
      <label className="upw-field">
        商品名称 *
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="upw-field">
        中文名
        <input value={nameZh} onChange={(e) => setNameZh(e.target.value)} />
      </label>
      <label className="upw-field">
        品类 *
        <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="如 马克杯（填错会拆出新品类，请与现有品类一致）" />
      </label>
      <label className="upw-field">
        英文关键词（逗号分隔，≤10 个）
        <input value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="mug, personalized, gift…" />
      </label>
      <label className="upw-field">
        中文关键词（逗号分隔，≤10 个）
        <input value={zh} onChange={(e) => setZh(e.target.value)} placeholder="马克杯，定制，礼物…" />
      </label>
      <div className="scene-edit-actions">
        <button className="btn btn-sm btn-ghost" onClick={() => setEditing(false)}>取消</button>
        <button className="btn btn-sm btn-dark" disabled={saving} onClick={() => void save()}>{saving ? "保存中…" : "保存"}</button>
      </div>
    </div>
  );
}
