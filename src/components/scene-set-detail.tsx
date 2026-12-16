"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { scenesFor, type Scene } from "@/lib/placeholders";
import { FormatBadge, PsdBadge } from "./badges";
import { ProductEdit } from "./product-edit";
import { IconArrowLeft, IconDownload, IconCheck, IconX, IconChevronLeft, IconChevronRight } from "./icons";
import { toast } from "./toast";
import { presignAndPut, xhrDownload } from "@/lib/upload-client";
import { RECENT_KEY, type RecentMeta } from "@/lib/recent";
import type { SceneSetCardData, Product } from "@/lib/cards";

type Props = { card: SceneSetCardData; productId: string; isMine: boolean; isAdmin: boolean; scenes: Scene[] | null; psdUrl: string | null; product?: Product | null };

const PSD_LIMIT = 1024 * 1024 * 1024;

/** 触发下载：跨域签名 URL 靠其 Content-Disposition: attachment 生效；blob 走同源 objectURL。 */
function triggerDownloadUrl(url: string) {
  const a = document.createElement("a");
  a.href = url;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
function triggerDownloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function SceneSetDetail({ card, productId, isMine, isAdmin, scenes: realScenes, psdUrl, product }: Props) {
  // 真实文件（scene_files，服务端已签名）优先；无文件的种子套图用 picsum 占位
  const scenes = realScenes && realScenes.length ? realScenes : scenesFor(card.code, card.scene_count, card.format);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [lb, setLb] = useState<number | null>(null);
  const router = useRouter();
  const psdRef = useRef<HTMLInputElement>(null);
  const [psdBusy, setPsdBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [trashing, setTrashing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editNameZh, setEditNameZh] = useState("");
  const [editFormat, setEditFormat] = useState<"current" | "legacy">("current");
  const [editSaving, setEditSaving] = useState(false);

  // 下载统计（协作 0005）：表未建时接口静默跳过
  function trackDownload(kind: "sq" | "zip" | "psd") {
    void fetch("/api/downloads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ set_id: card.id, kind }),
    }).catch(() => {});
  }

  useEffect(() => {
    try {
      const meta: RecentMeta = { id: card.id, code: card.code, name: card.name, name_zh: card.name_zh, updated_at: card.updated_at };
      const prev = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]") as RecentMeta[];
      localStorage.setItem(RECENT_KEY, JSON.stringify([meta, ...prev.filter((x) => x.id !== card.id)].slice(0, 8)));
    } catch {}
  }, [card]);

  function toggle(i: number) {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(i)) n.delete(i); else n.add(i);
      return n;
    });
  }
  const [zipBusy, setZipBusy] = useState<{ target: "all" | "selected"; label: string } | null>(null);

  function downloadSingle(i: number) {
    const sc = scenes[i];
    if (sc?.squareDownload) { trackDownload("sq"); triggerDownloadUrl(sc.squareDownload); }
    else toast("示例套图无源文件");
  }

  async function downloadZip(indices: number[], target: "all" | "selected") {
    const chosen = indices.map((i) => scenes[i]).filter((s): s is Scene => !!s?.squareDownload);
    if (chosen.length === 0) { toast("示例套图无源文件"); return; }
    setZipBusy({ target, label: `0/${chosen.length}` });
    trackDownload("zip");
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      let done = 0;
      for (const sc of chosen) {
        const buf = await xhrDownload(sc.squareDownload!);
        zip.file(`${sc.code}.jpg`, buf);
        done += 1;
        setZipBusy({ target, label: `${done}/${chosen.length}` });
      }
      const blob = await zip.generateAsync({ type: "blob" });
      triggerDownloadBlob(blob, `${card.code}_scenes.zip`);
    } catch {
      toast("打包失败", "链接可能已过期，请刷新页面后重试");
    } finally {
      setZipBusy(null);
    }
  }

  async function uploadPsd(file: File) {
    if (file.size > PSD_LIMIT) { toast("PSD 太大", "超过 1GB 上限"); return; }
    setPsdBusy(true);
    try {
      const contentType = file.type || "application/octet-stream";
      const { key } = await presignAndPut({
        setId: card.id, seq: 1, kind: "psd", filename: file.name, contentType, blob: file,
      });
      const res = await fetch(`/api/sets/${card.id}/psd`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, filename: file.name, size: file.size }),
      });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) { toast("PSD 上传失败", String(data.error ?? `HTTP ${res.status}`)); return; }
      toast("PSD 已上传");
      router.refresh();
    } catch (e) {
      toast("PSD 上传失败", e instanceof Error ? e.message : "网络错误");
    } finally {
      setPsdBusy(false);
    }
  }

  async function publish() {
    setPublishing(true);
    try {
      const res = await fetch(`/api/sets/${card.id}/publish`, { method: "POST" });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) { toast("发布失败", String(data.error ?? `HTTP ${res.status}`)); return; }
      toast("已发布");
      router.refresh();
    } catch (e) {
      toast("发布失败", e instanceof Error ? e.message : "网络错误");
    } finally {
      setPublishing(false);
    }
  }

  async function trash() {
    setTrashing(true);
    try {
      const res = await fetch(`/api/sets/${card.id}/trash`, { method: "POST" });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) { toast("操作失败", String(data.error ?? `HTTP ${res.status}`)); return; }
      toast("已提交删除申请", "等待管理员确认后才会真正删除");
      router.refresh();
    } catch (e) {
      toast("操作失败", e instanceof Error ? e.message : "网络错误");
    } finally {
      setTrashing(false);
    }
  }

  // Phase 6：元信息编辑（设计 §3.2）
  function startEdit() {
    setEditName(card.name);
    setEditNameZh(card.name_zh ?? "");
    setEditFormat(card.format);
    setEditing(true);
  }
  async function saveEdit() {
    if (!editName.trim()) { toast("名称不能为空"); return; }
    setEditSaving(true);
    try {
      const res = await fetch(`/api/sets/${card.id}/edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName.trim(), name_zh: editNameZh.trim() || null, format: editFormat }),
      });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) { toast("保存失败", String(data.error ?? `HTTP ${res.status}`)); return; }
      toast("已保存");
      setEditing(false);
      router.refresh();
    } catch (e) {
      toast("保存失败", e instanceof Error ? e.message : "网络错误");
    } finally {
      setEditSaving(false);
    }
  }

  return (
    <>
      <div className="scene-header">
        <Link className="back-link" href={`/products/${productId}`}><IconArrowLeft /><span>返回 {card.product_name}</span></Link>
        <div className="scene-title-row">
          {editing ? (
            <div className="scene-edit">
              <label className="upw-field">
                名称 *
                <input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="如 Pet Birthday Party" />
              </label>
              <label className="upw-field">
                中文名
                <input value={editNameZh} onChange={(e) => setEditNameZh(e.target.value)} placeholder="如 宠物生日派对" />
              </label>
              <div className="upw-field">
                版式
                <div className="upw-radio-row">
                  <label className="upw-radio"><input type="radio" checked={editFormat === "current"} onChange={() => setEditFormat("current")} /> 现行（下载附带 9:16）</label>
                  <label className="upw-radio"><input type="radio" checked={editFormat === "legacy"} onChange={() => setEditFormat("legacy")} /> 旧版（仅 1:1）</label>
                </div>
              </div>
              <div className="scene-edit-actions">
                <button className="btn btn-sm btn-ghost" onClick={() => setEditing(false)}>取消</button>
                <button className="btn btn-sm btn-dark" disabled={editSaving} onClick={() => void saveEdit()}>{editSaving ? "保存中…" : "保存"}</button>
              </div>
            </div>
          ) : (
            <div>
              <h1 className="scene-title">{card.name_zh || card.name}</h1>
              <div className="scene-meta">
                <span className="mono">{card.name}</span><span className="sep">·</span>
                <span>设计 <b>{card.designer_name}</b></span><span className="sep">·</span>
                <span>{card.scene_count} 个场景</span><span className="sep">·</span>
                <FormatBadge format={card.format} /><PsdBadge present={card.psd_present} />
              </div>
            </div>
          )}
          <div className="scene-actions">
            {psdUrl
              ? <a className="btn btn-ghost" href={psdUrl} onClick={() => trackDownload("psd")}><IconDownload /><span>下载 PSD</span></a>
              : <button className="btn btn-ghost" disabled title="无 PSD"><IconDownload /><span>无 PSD</span></button>}
            <button className="btn btn-dark" disabled={zipBusy !== null} onClick={() => void downloadZip(scenes.map((_, i) => i), "all")}>
              <IconDownload /><span>{zipBusy?.target === "all" ? `打包中 (${zipBusy.label})` : "下载全部场景"}</span>
            </button>
            {card.status === "draft" && isAdmin && (
              <button className="btn btn-dark" disabled={publishing} onClick={() => void publish()}>
                {publishing ? "发布中…" : "发布"}
              </button>
            )}
            {isMine && (
              <>
                <button className="btn btn-ghost" disabled={psdBusy} onClick={() => psdRef.current?.click()}>
                  {psdBusy ? "上传中…" : card.psd_present ? "更换 PSD" : "补传 PSD"}
                </button>
                {card.status === "draft" && !isAdmin && (
                  <span className="btn btn-ghost" style={{ opacity: 0.7 }} title="已提交审核，管理员确认后发布">待审核</span>
                )}
                {card.status !== "trash" && (
                  <button className="btn btn-ghost danger" disabled={trashing} onClick={() => void trash()}>
                    {trashing ? "提交中…" : "申请删除"}
                  </button>
                )}
                {card.status === "trash" && (
                  <span className="btn btn-ghost" style={{ opacity: 0.7 }}>已申请删除，待管理员确认</span>
                )}
              </>
            )}
            {(isMine || isAdmin) && <button className="btn btn-ghost" disabled={editing} onClick={startEdit}>编辑</button>}
            <input
              ref={psdRef} type="file" hidden accept=".psd"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPsd(f); e.target.value = ""; }}
            />
          </div>
        </div>
      </div>

      {isAdmin && product && (
        <div className="scene-product-panel">
          <div className="spp-head">
            <b>商品信息</b>
            <span className="mono">SKU {product.code}</span>
          </div>
          <div className="spp-rows">
            <div className="spp-row"><span>品类（首页显示名）</span><b>{product.category}</b></div>
            <div className="spp-row"><span>商品名称</span><b>{product.name}</b></div>
            <div className="spp-row"><span>英文关键词</span><b>{(product.keywords ?? []).join(", ") || "—"}</b></div>
            <div className="spp-row"><span>中文关键词</span><b>{(product.zh ?? []).join("，") || "—"}</b></div>
          </div>
          <ProductEdit product={product} />
        </div>
      )}

      <div className="gallery-toolbar">
        <div className="gallery-label"><b>{card.scene_count}</b> 个场景 · 仅展示 <b>1:1 方形</b></div>
        <div className="gallery-note">{card.format === "current" ? "下载会附带对应的 9:16" : "老品 · 仅 1:1"}</div>
      </div>

      <div className="gallery">
        {scenes.map((sc, i) => (
          <div key={sc.number} className={`scene-tile ${selected.has(i) ? "selected" : ""}`}>
            <div className="scene-tile-media" onClick={() => setLb(i)}>
              <img src={sc.square.replace("/900/900", "/600/600")} alt={sc.code} loading="lazy" />
              <label className="scene-tile-check" title="选择" onClick={(e) => e.stopPropagation()}>
                <input type="checkbox" checked={selected.has(i)} onChange={() => toggle(i)} />
                <IconCheck />
              </label>
              <button className="scene-tile-dl" title="下载" onClick={(e) => { e.stopPropagation(); downloadSingle(i); }}>
                <IconDownload />
              </button>
            </div>
            <div className="scene-tile-meta">
              <span className="mono">{sc.code}</span>
              <span className="ratio">{card.format === "current" ? "1:1 + 9:16" : "1:1"}</span>
            </div>
          </div>
        ))}
      </div>

      <div className={`selection-bar ${selected.size ? "show" : ""}`}>
        <span className="count">{selected.size ? `${selected.size} 已选` : ""}</span>
        <button className="clear" onClick={() => setSelected(new Set())}>清空</button>
        <button className="btn btn-sm" disabled={zipBusy !== null} onClick={() => void downloadZip([...selected], "selected")}>
          {zipBusy?.target === "selected" ? `打包中 (${zipBusy.label})` : `下载已选${selected.size ? ` (${selected.size})` : ""}`}
        </button>
      </div>

      {lb != null && (
        <Lightbox scenes={scenes} index={lb}
          onClose={() => setLb(null)}
          onPrev={() => setLb((lb + scenes.length - 1) % scenes.length)}
          onNext={() => setLb((lb + 1) % scenes.length)}
          onDownload={() => downloadSingle(lb)} />
      )}
    </>
  );
}

function Lightbox({ scenes, index, onClose, onPrev, onNext, onDownload }: {
  scenes: Scene[]; index: number;
  onClose: () => void; onPrev: () => void; onNext: () => void; onDownload: () => void;
}) {
  const sc = scenes[index];
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") onPrev();
      else if (e.key === "ArrowRight") onNext();
    }
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose, onPrev, onNext]);
  return (
    <div className="lightbox open">
      <div className="lightbox-backdrop" onClick={onClose} />
      <button className="lightbox-close" onClick={onClose} title="关闭"><IconX /></button>
      <button className="lightbox-nav prev" onClick={onPrev} title="上一张"><IconChevronLeft /></button>
      <button className="lightbox-nav next" onClick={onNext} title="下一张"><IconChevronRight /></button>
      <div className="lightbox-stage">
        <div className="lightbox-img-wrap"><img src={sc.square} alt={sc.code} /></div>
        <div className="lightbox-foot">
          <div className="lightbox-meta">
            <span className="mono">{sc.code}</span>
            <span className="lightbox-sub">{index + 1} / {scenes.length}</span>
          </div>
          <div className="lightbox-actions">
            <button className="btn btn-dark" onClick={onDownload}><IconDownload /><span>下载</span></button>
          </div>
        </div>
      </div>
    </div>
  );
}
