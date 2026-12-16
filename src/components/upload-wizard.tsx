"use client";
// Phase 3 上传向导（设计 §5.4）：拖入方图 → R2 预签名 PUT 直传（XHR 有进度事件）→ canvas 出 512px webp 缩略图
// → 拖拽排序（编号 = 位置，key 含 seq 无需重签）→ 存草稿/发布。
// 上传中关页只产生 R2 孤儿对象（清理在 backlog），不产生脏数据。
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "./toast";
import { checkAspectRatio } from "@/lib/upload-logic";
import { presignAndPut } from "@/lib/upload-client";

export type WizardProduct = {
  id: string;
  code: string;
  name: string;
  name_zh: string | null;
  default_format: "current" | "legacy";
};

type ItemStatus = "pending" | "uploading" | "done" | "error";
type Item = {
  seq: number;
  file: File;
  filename: string;
  key: string;
  thumbKey: string;
  width: number;
  height: number;
  previewUrl: string;
  progress: number;
  status: ItemStatus;
  error?: string;
};
type PsdState = { file: File; filename: string; key: string; size: number; progress: number; status: ItemStatus; error?: string };

const PSD_LIMIT = 1024 * 1024 * 1024;

const contentTypeOf = (file: File) =>
  file.type || (file.name.toLowerCase().endsWith(".psd") ? "application/octet-stream" : "");

async function makeThumb(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  try {
    const side = 512;
    const canvas = document.createElement("canvas");
    canvas.width = side; canvas.height = side;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas 不可用");
    ctx.drawImage(bmp, 0, 0, side, side);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("缩略图生成失败"))), "image/webp", 0.8));
  } finally {
    bmp.close();
  }
}

export function UploadWizard({ products, role = "admin" }: { products: WizardProduct[]; role?: "admin" | "designer" }) {
  const isDesigner = role !== "admin";
  const router = useRouter();
  // setId 不渲染进 DOM，SSR 与客户端的值不同不会造成 hydration 不一致；实际生效的是客户端值。
  const [setId] = useState(() => crypto.randomUUID());
  const seqRef = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragOver, setDragOver] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [psd, setPsd] = useState<PsdState | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [productId, setProductId] = useState("");
  const [skuQuery, setSkuQuery] = useState("");
  const [skuFocus, setSkuFocus] = useState(false);
  const [name, setName] = useState("");
  const [nameZh, setNameZh] = useState("");
  const [format, setFormat] = useState<"current" | "legacy">("current");
  const [saving, setSaving] = useState(false);

  // SKU 搜索：本地初始列表 + 远程搜索（性能优化 0007，不再预载全量商品）
  const q = skuQuery.trim().toLowerCase();
  const localMatches = !q
    ? []
    : products.filter((p) =>
        p.code.toLowerCase().includes(q) ||
        (p.name ?? "").toLowerCase().includes(q) ||
        (p.name_zh ?? "").toLowerCase().includes(q));
  const [remoteResults, setRemoteResults] = useState<WizardProduct[]>([]);
  const [searching, setSearching] = useState(false);
  const searchSeq = useRef(0);

  useEffect(() => {
    if (!q) { setRemoteResults([]); return; }
    const seq = ++searchSeq.current;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/products/search?q=${encodeURIComponent(q)}`);
        const data = await res.json().catch(() => ({ results: [] as WizardProduct[] }));
        if (searchSeq.current === seq) setRemoteResults((data.results ?? []) as WizardProduct[]);
      } catch { /* 忽略搜索失败 */ }
      if (searchSeq.current === seq) setSearching(false);
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);

  const seen = new Set<string>();
  const suggestions = [...localMatches, ...remoteResults]
    .filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)))
    .slice(0, 10);
  const [creatingSku, setCreatingSku] = useState(false);
  const [createdProduct, setCreatedProduct] = useState<WizardProduct | null>(null);
  const selectedProduct = products.find((p) => p.id === productId) ?? remoteResults.find((p) => p.id === productId) ?? createdProduct;

  // 新 SKU：自动创建商品（品类=待定，管理员审核时完善）。返回商品 id，失败返回 null
  async function createProductBySku(sku: string): Promise<string | null> {
    if (!sku.trim()) return null;
    setCreatingSku(true);
    try {
      const res = await fetch("/api/products/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sku: sku.trim(), name: name.trim() || sku.trim() }),
      });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) { toast("创建商品失败", String(data.error ?? `HTTP ${res.status}`)); return null; }
      const id = String(data.id);
      setProductId(id);
      setCreatedProduct({ id, code: sku.trim(), name: name.trim() || sku.trim(), name_zh: null, default_format: "current" });
      toast("已创建新商品", "品类暂为「待定」，管理员审核时会完善");
      return id;
    } catch (e) {
      toast("创建商品失败", e instanceof Error ? e.message : "网络错误");
      return null;
    } finally {
      setCreatingSku(false);
    }
  }

  const itemsRef = useRef<Item[]>([]);
  itemsRef.current = items;
  useEffect(() => () => { itemsRef.current.forEach((i) => URL.revokeObjectURL(i.previewUrl)); }, []);

  async function uploadItem(it: Item) {
    setItems((prev) => prev.map((x) => (x.seq === it.seq ? { ...x, status: "uploading", progress: 0, error: undefined } : x)));
    try {
      const contentType = contentTypeOf(it.file) || "image/jpeg";
      // 注意：onProgress 在 presignAndPut 未返回时就会被 XHR 进度事件调用，
      // 不能引用下方才赋值的 key（TDZ）；key 只在收尾时用到，进度回调只更新 progress。
      const { key } = await presignAndPut({
        setId, seq: it.seq, kind: "sq", filename: it.filename, contentType, blob: it.file,
        onProgress: (p) => setItems((prev) => prev.map((x) => (x.seq === it.seq ? { ...x, progress: p } : x))),
      });
      let thumbKey = "";
      try {
        const thumb = await makeThumb(it.file);
        const { key: tKey } = await presignAndPut({ setId, seq: it.seq, kind: "th", filename: "thumb.webp", contentType: "image/webp", blob: thumb });
        thumbKey = tKey;
      } catch (e) {
        // 设计 §7：缩略图失败仅告警，原图仍可用（finalize 发现 th 缺失会置 thumbnail_path 为 null，卡片回退 picsum）
        console.warn("缩略图生成失败", e);
      }
      setItems((prev) => prev.map((x) => (x.seq === it.seq ? { ...x, key, thumbKey, status: "done", progress: 1 } : x)));
    } catch (e) {
      setItems((prev) => prev.map((x) => (x.seq === it.seq ? { ...x, status: "error", error: e instanceof Error ? e.message : "上传失败" } : x)));
    }
  }

  async function addFiles(files: File[]) {
    for (const file of files) {
      if (!file.type.startsWith("image/")) { toast("已跳过", `${file.name} 不是图片`); continue; }
      let w = 0, h = 0;
      try {
        const bmp = await createImageBitmap(file);
        w = bmp.width; h = bmp.height;
        bmp.close();
      } catch { toast("已跳过", `${file.name} 无法读取`); continue; }
      if (!checkAspectRatio(w, h)) { toast("已跳过", `${file.name} 不是 1:1 方图（偏差 >2%）`); continue; }
      const seq = ++seqRef.current;
      const it: Item = {
        seq, file, filename: file.name, key: "", thumbKey: "",
        width: w, height: h, previewUrl: URL.createObjectURL(file),
        progress: 0, status: "pending",
      };
      setItems((prev) => [...prev, it]);
      void uploadItem(it);
    }
  }

  async function uploadPsd(file: File) {
    if (file.size > PSD_LIMIT) { toast("PSD 太大", "超过 1GB 上限"); return; }
    const state: PsdState = { file, filename: file.name, key: "", size: file.size, progress: 0, status: "uploading" };
    setPsd(state);
    try {
      const contentType = contentTypeOf(file) || "application/octet-stream";
      // 同 sq 上传：进度回调不得引用下方才赋值的 key（TDZ）
      const { key } = await presignAndPut({
        setId, seq: 1, kind: "psd", filename: file.name, contentType, blob: file,
        onProgress: (p) => setPsd((prev) => (prev ? { ...prev, progress: p } : prev)),
      });
      setPsd((prev) => (prev ? { ...prev, key, status: "done", progress: 1 } : prev));
    } catch (e) {
      setPsd((prev) => (prev ? { ...prev, status: "error", error: e instanceof Error ? e.message : "上传失败" } : prev));
    }
  }

  function removeItem(seq: number) {
    setItems((prev) => {
      const it = prev.find((x) => x.seq === seq);
      if (it) URL.revokeObjectURL(it.previewUrl);
      return prev.filter((x) => x.seq !== seq);
    });
  }
  function move(i: number, dir: -1 | 1) {
    setItems((prev) => {
      const j = i + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }
  function reorder(from: number, to: number) {
    setItems((prev) => {
      if (from === to) return prev;
      const next = [...prev];
      const [x] = next.splice(from, 1);
      next.splice(to, 0, x);
      return next;
    });
  }

  async function save(status: "draft" | "published") {
    let pid: string | null = productId || null;
    // 自动创建：SKU 框里有内容但还没选商品 → 先以该 SKU 建商品（品类待定，管理员审核完善）
    if (!pid && skuQuery.trim()) {
      pid = await createProductBySku(skuQuery.trim());
      if (!pid) { toast("请选择商品或输入有效 SKU"); return; }
    }
    if (!pid) { toast("请选择商品"); return; }
    if (!name.trim()) { toast("请填写名称"); return; }
    if (items.length === 0) { toast("请先拖入方图"); return; }
    if (items.some((i) => i.status !== "done")) { toast("有图片未上传完成", "失败或进行中的请重试/移除"); return; }
    if (psd && psd.status !== "done") { toast("PSD 未上传完成", "失败请重试或移除"); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/upload/finalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          setId, name: name.trim(), name_zh: nameZh.trim() || null,
          product_id: pid, format, status,
          items: items.map((i) => ({ seq: i.seq, key: i.key, filename: i.filename, width: i.width, height: i.height, size: i.file.size })),
          psd: psd ? { key: psd.key, filename: psd.filename, size: psd.size } : null,
        }),
      });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) { toast("保存失败", String(data.error ?? `HTTP ${res.status}`)); setSaving(false); return; }
      toast(status === "published" ? "已发布" : isDesigner ? "已提交审核，等待管理员确认发布" : "已存草稿");
      router.push(`/sets/${data.id}`);
    } catch (e) {
      toast("保存失败", e instanceof Error ? e.message : "网络错误");
      setSaving(false);
    }
  }

  return (
    <div className="upw">
      <section
        className={`upw-drop${dragOver ? " over" : ""}`}
        onClick={() => fileRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDragEnter={() => { dragDepth.current += 1; setDragOver(true); }}
        onDragLeave={() => { dragDepth.current -= 1; if (dragDepth.current <= 0) setDragOver(false); }}
        onDrop={(e) => { e.preventDefault(); dragDepth.current = 0; setDragOver(false); void addFiles(Array.from(e.dataTransfer.files)); }}
      >
        拖入 <b>1:1 方图</b>（jpg / png / webp，单张 ≤21MB）或点击选择，上传后自动配对场景
        <input
          ref={fileRef} type="file" hidden multiple accept="image/jpeg,image/png,image/webp"
          onChange={(e) => { void addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }}
        />
      </section>

      {items.length > 0 && (
        <ul className="upw-list">
          {items.map((it, i) => (
            <li
              key={it.seq} className={`upw-item${dragIndex === i ? " dragging" : ""}`}
              draggable
              onDragStart={(e) => { e.dataTransfer.setData("text/plain", String(i)); setDragIndex(i); }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); reorder(Number(e.dataTransfer.getData("text/plain")), i); setDragIndex(null); }}
              onDragEnd={() => setDragIndex(null)}
            >
              <div className="upw-num">{i + 1}</div>
              <img className="upw-thumb" src={it.previewUrl} alt={it.filename} />
              <div className="upw-meta">
                <div className="upw-name">{it.filename}</div>
                <div className="upw-dims">{it.width}×{it.height}</div>
                {it.status === "uploading" && <div className="upw-bar"><i style={{ width: `${Math.round(it.progress * 100)}%` }} /></div>}
                {it.status === "pending" && <div className="upw-note">排队中…</div>}
                {it.status === "error" && (
                  <div className="upw-err">{it.error}<button onClick={() => void uploadItem(it)}>重试</button></div>
                )}
              </div>
              <div className="upw-ops">
                <button className="btn btn-sm btn-ghost" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                <button className="btn btn-sm btn-ghost" disabled={i === items.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button className="btn btn-sm btn-ghost danger" onClick={() => removeItem(it.seq)}>移除</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <section className="upw-psd">
        {psd ? (
          <>
            <div className="upw-meta">
              <div className="psd-name">{psd.filename}</div>
              {psd.status === "uploading" && <div className="upw-bar"><i style={{ width: `${Math.round(psd.progress * 100)}%` }} /></div>}
              {psd.status === "done" && <div className="upw-note">{(psd.size / 1048576).toFixed(1)} MB · 已上传</div>}
              {psd.status === "error" && <div className="upw-err">{psd.error}<button onClick={() => void uploadPsd(psd.file)}>重试</button></div>}
            </div>
            <button className="btn btn-sm btn-ghost danger" onClick={() => setPsd(null)}>移除</button>
          </>
        ) : (
          <>
            <span className="psd-hint"><b>PSD 源文件</b>（可选，≤1GB；没有可发布后到详情页补传）</span>
            <label className="btn btn-sm btn-ghost">
              选择 PSD
              <input type="file" hidden accept=".psd" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPsd(f); e.target.value = ""; }} />
            </label>
          </>
        )}
      </section>

      <section className="upw-form">
        <label className="upw-field">
          SKU / 商品 *
          <input
            value={selectedProduct ? `${selectedProduct.code}（${selectedProduct.name_zh || selectedProduct.name}）` : skuQuery}
            placeholder="输入 SKU 搜索，如 CAPS260001"
            onChange={(e) => { setSkuQuery(e.target.value); setProductId(""); }}
            onFocus={() => setSkuFocus(true)}
            onBlur={() => setTimeout(() => setSkuFocus(false), 200)}
          />
          {q && !productId && !searching && (
            <div className="upw-suggest-hint">库中未找到「{skuQuery.trim()}」——点「提交审核」时将自动以该 SKU 创建商品</div>
          )}
          {skuFocus && !productId && q && (
            <div className="upw-suggest">
              {suggestions.length
                ? suggestions.map((p) => (
                    <button
                      key={p.id} type="button" className="upw-suggest-item"
                      onClick={() => { setProductId(p.id); setSkuQuery(""); setFormat(p.default_format); }}
                    >
                      <span className="mono">{p.code}</span>
                      <span>{p.name_zh || p.name}</span>
                    </button>
                  ))
                : searching
                  ? <div className="upw-suggest-empty">搜索中…</div>
                  : (
                      <button
                        type="button" className="upw-suggest-item upw-suggest-new"
                        disabled={creatingSku}
                        onClick={() => void createProductBySku(skuQuery)}
                      >
                        {creatingSku ? "创建中…" : `以新 SKU「${skuQuery.trim()}」创建商品并继续`}
                      </button>
                    )}
            </div>
          )}
        </label>
        <label className="upw-field">
          名称 *
          <input value={name} placeholder="如 Christmas Bedroom" onChange={(e) => setName(e.target.value)} />
        </label>
        {!isDesigner && (
          <label className="upw-field">
            中文名
            <input value={nameZh} placeholder="如 圣诞卧室" onChange={(e) => setNameZh(e.target.value)} />
          </label>
        )}
        {!isDesigner && (
          <div className="upw-field">
            版式
            <div className="upw-radio-row">
              <label className="upw-radio"><input type="radio" checked={format === "current"} onChange={() => setFormat("current")} /> 现行</label>
              <label className="upw-radio"><input type="radio" checked={format === "legacy"} onChange={() => setFormat("legacy")} /> 旧版</label>
            </div>
          </div>
        )}
      </section>

      <div className="upw-actions">
        <span className="upw-hint">
          {isDesigner ? "提交审核后由管理员补关键词、确认品类并发布；草稿仅自己可见" : "发布后所有人可见；草稿仅自己可见，可随时回来继续"}
        </span>
        <button className="btn btn-ghost" disabled={saving} onClick={() => void save("draft")}>{isDesigner ? "存草稿" : "存草稿"}</button>
        {isDesigner ? (
          <button className="btn btn-dark" disabled={saving} onClick={() => void save("draft")}>{saving ? "提交中…" : "提交审核"}</button>
        ) : (
          <button className="btn btn-dark" disabled={saving} onClick={() => void save("published")}>{saving ? "保存中…" : "发布"}</button>
        )}
      </div>
    </div>
  );
}
