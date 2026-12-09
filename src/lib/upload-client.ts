// src/lib/upload-client.ts — 浏览器端直传/下载工具（设计 §5.2 修订 v2：预签名 PUT；Phase 5：XHR 下载）。
// 仅客户端组件引用；key 由服务端签发，本文件不做任何权限判断。
function xhrPut(url: string, blob: Blob, contentType: string, onProgress: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`上传失败 HTTP ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("网络错误，请重试"));
    xhr.send(blob);
  });
}

/** 预签名 + 直传一步到位，返回最终 key。 */
export async function presignAndPut(opts: {
  setId: string;
  seq: number;
  kind: "sq" | "th" | "psd";
  filename: string;
  contentType: string;
  blob: Blob;
  onProgress?: (p: number) => void;
}): Promise<{ key: string }> {
  const params = new URLSearchParams({
    setId: opts.setId, seq: String(opts.seq), kind: opts.kind,
    filename: opts.filename, contentType: opts.contentType,
  });
  const res = await fetch(`/api/upload/presign?${params}`);
  if (!res.ok) {
    let msg = `预签名失败（${res.status}）`;
    try { msg = (await res.json()).error ?? msg; } catch { /* 保留默认 */ }
    throw new Error(msg);
  }
  const { key, url } = (await res.json()) as { key: string; url: string };
  await xhrPut(url, opts.blob, opts.contentType, opts.onProgress ?? (() => {}));
  return { key };
}

/** XHR 下载（fetch 无下载进度事件；zip 打包逐张拉取用）。403 等失败 reject 供上层提示。 */
export function xhrDownload(url: string, onProgress?: (p: number) => void): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", url);
    xhr.responseType = "arraybuffer";
    xhr.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response as ArrayBuffer);
      else reject(new Error(`下载失败 HTTP ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("网络错误"));
    xhr.send();
  });
}
