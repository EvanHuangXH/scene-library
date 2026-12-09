"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { scenesFor, type Scene } from "@/lib/placeholders";
import { FormatBadge, PsdBadge } from "./badges";
import { IconArrowLeft, IconDownload, IconCheck, IconX, IconChevronLeft, IconChevronRight, IconLock } from "./icons";
import { toast } from "./toast";
import { presignAndPut } from "@/lib/upload-client";
import { RECENT_KEY, type RecentMeta } from "@/lib/recent";
import type { SceneSetCardData } from "@/lib/cards";

type Props = { card: SceneSetCardData; productId: string; isMine: boolean; scenes: Scene[] | null };

const PSD_LIMIT = 1024 * 1024 * 1024;

export function SceneSetDetail({ card, productId, isMine, scenes: realScenes }: Props) {
  // 真实文件（scene_files，服务端已签名）优先；无文件的种子套图用 picsum 占位
  const scenes = realScenes && realScenes.length ? realScenes : scenesFor(card.code, card.scene_count, card.format);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [lb, setLb] = useState<number | null>(null);
  const router = useRouter();
  const psdRef = useRef<HTMLInputElement>(null);
  const [psdBusy, setPsdBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);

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
  const dlToast = (label: string) => toast("下载功能将在 Phase 5 上线", label);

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

  return (
    <>
      <div className="scene-header">
        <Link className="back-link" href={`/products/${productId}`}><IconArrowLeft /><span>返回 {card.product_name}</span></Link>
        <div className="scene-title-row">
          <div>
            <h1 className="scene-title">{card.name_zh || card.name}</h1>
            <div className="scene-meta">
              <span className="mono">{card.name}</span><span className="sep">·</span>
              <span>设计 <b>{card.designer_name}</b></span><span className="sep">·</span>
              <span>{card.scene_count} 个场景</span><span className="sep">·</span>
              <FormatBadge format={card.format} /><PsdBadge present={card.psd_present} />
            </div>
          </div>
          <div className="scene-actions">
            <button className="btn btn-ghost" onClick={() => dlToast(`${card.name}.psd`)} disabled={!card.psd_present} title={card.psd_present ? "" : "无 PSD"}>
              <IconDownload /><span>{card.psd_present ? "下载 PSD" : "无 PSD"}</span>
            </button>
            <button className="btn btn-dark" onClick={() => dlToast(`全部 ${card.scene_count} 个场景`)}><IconDownload /><span>下载全部场景</span></button>
            {isMine && (
              <>
                <button className="btn btn-ghost" disabled={psdBusy} onClick={() => psdRef.current?.click()}>
                  {psdBusy ? "上传中…" : card.psd_present ? "更换 PSD" : "补传 PSD"}
                </button>
                {card.status === "draft" && (
                  <button className="btn btn-dark" disabled={publishing} onClick={() => void publish()}>
                    {publishing ? "发布中…" : "发布"}
                  </button>
                )}
                <button className="btn btn-ghost" onClick={() => toast("编辑", "后续版本上线")}>编辑</button>
              </>
            )}
            {!isMine && <button className="btn btn-ghost" disabled title="仅作者可编辑"><IconLock />编辑</button>}
            <input
              ref={psdRef} type="file" hidden accept=".psd"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPsd(f); e.target.value = ""; }}
            />
          </div>
        </div>
      </div>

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
              <button className="scene-tile-dl" title="下载" onClick={(e) => { e.stopPropagation(); dlToast(sc.code); }}>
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
        <button className="btn btn-sm" onClick={() => dlToast(`${selected.size} 个场景`)}>下载已选{selected.size ? ` (${selected.size})` : ""}</button>
      </div>

      {lb != null && (
        <Lightbox scenes={scenes} index={lb}
          onClose={() => setLb(null)}
          onPrev={() => setLb((lb + scenes.length - 1) % scenes.length)}
          onNext={() => setLb((lb + 1) % scenes.length)}
          onDownload={() => dlToast(scenes[lb].code)} />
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
