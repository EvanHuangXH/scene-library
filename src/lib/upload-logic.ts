// src/lib/upload-logic.ts — Phase 3 上传纯逻辑（无 I/O、无 env，可单测；设计 §5.2/§5.3 修订版）
// 注意：本文件被 node --test 直接执行（Node 原生 TS type-stripping），只能用可剥离的 TS 语法。

const CODE_SUFFIX_RE = /-\d{1,3}$/;

/** product.code（如 BL-001）去尾部 -NNN 得前缀，count 为该商品现有套图数，返回新 code（如 BL-005）。 */
export function generateSetCode(productCode: string, count: number): string {
  const prefix = productCode.replace(CODE_SUFFIX_RE, "");
  return `${prefix}-${String(count + 1).padStart(3, "0")}`;
}

/** 顺延一个 code 的尾部流水号（publish 时 published code 冲突兜底用）。 */
export function bumpCode(code: string): string {
  const m = code.match(/^(.*-)(\d+)$/);
  if (!m) return `${code}-001`;
  return `${m[1]}${String(Number(m[2]) + 1).padStart(3, "0")}`;
}

/** 取文件名小写扩展名（无点则空串）。 */
export function extOf(filename: string): string {
  const i = filename.lastIndexOf(".");
  return i === -1 ? "" : filename.slice(i + 1).toLowerCase();
}

/** 对象 key 构造（设计 §5.1 布局；seq = 上传流水号，非场景号）。 */
export function sqKey(userId: string, setId: string, seq: number, ext: string): string {
  return `uploads/${userId}/${setId}/sq-${seq}.${ext}`;
}
export function thKey(userId: string, setId: string, seq: number): string {
  return `uploads/${userId}/${setId}/th-${seq}.webp`;
}
export function psdKey(userId: string, setId: string): string {
  return `uploads/${userId}/${setId}/psd.psd`;
}

/** key 必须属于本人前缀：含尾斜杠的 startsWith（防 {uidA}2 前缀混淆）；且不含 ..、以 uploads/ 开头。 */
export function isOwnKey(key: string, userId: string): boolean {
  if (!key.startsWith("uploads/")) return false;
  if (key.includes("..")) return false;
  return key.startsWith(`uploads/${userId}/`);
}

const SQ_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const PSD_CONTENT_TYPES = ["application/octet-stream", "image/vnd.adobe.photoshop"] as const;

/** contentType 允许集（presign 以单一 eq 条件锁定，policy 条件为 AND 无法 OR）。 */
export function checkContentType(kind: "sq" | "th" | "psd", contentType: string): boolean {
  const allowed = kind === "psd" ? PSD_CONTENT_TYPES : SQ_CONTENT_TYPES;
  return (allowed as readonly string[]).includes(contentType);
}

const EXT_RE: Record<"sq" | "th" | "psd", RegExp> = {
  sq: /^.+\.(jpe?g|png|webp)$/i,
  th: /^.+\.webp$/i,
  psd: /^.+\.psd$/i,
};

/** 扩展名白名单（入参卫生，与 contentType 允许集对应）。 */
export function checkExtension(kind: "sq" | "th" | "psd", filename: string): boolean {
  return EXT_RE[kind].test(filename);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: string): boolean {
  return UUID_RE.test(v);
}

export function isPosInt(v: string): boolean {
  return /^\d+$/.test(v) && Number(v) > 0;
}

/** 1:1 软校验：偏差 >2% 拒绝（|w/h − 1| ≤ 0.02 + epsilon 接受，epsilon 吸收浮点误差防恰好 2% 被误拒）；非正尺寸拒绝。设计 §5 拍板项 2。 */
export function checkAspectRatio(width: number, height: number): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return false;
  if (width <= 0 || height <= 0) return false;
  return Math.abs(width / height - 1) <= 0.02 + 1e-9;
}
