// src/lib/r2.ts — R2 S3 客户端工厂 + 预签名（设计 §5.2 修订 v2；仅服务端使用，密钥绝不进客户端 bundle）
// 注意：本版本 @aws-sdk/s3-request-presigner 已移除 createPresignedPost，改用预签名 PUT：
// Content-Type 经签名锁定；尺寸上限改为 finalize 时用 HEAD 的 ContentLength 强制（§5.3 修订 v2）。
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`缺少环境变量 ${name}（R2 未配置，见设计文档 §6 前置条件）`);
  return v;
}

let _client: S3Client | null = null;

export function getR2(): { client: S3Client; bucket: string } {
  if (!_client) {
    _client = new S3Client({
      region: "auto",
      endpoint: `https://${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: env("R2_ACCESS_KEY_ID"),
        secretAccessKey: env("R2_SECRET_ACCESS_KEY"),
      },
    });
  }
  return { client: _client, bucket: env("R2_BUCKET_NAME") };
}

const PRESIGN_TTL_SECONDS = 600;

/** 预签名 PUT：浏览器 XHR 直传（fetch 无进度事件）；Content-Type 参与签名被锁定。key 归属已由调用方校验。 */
export async function presignPut(opts: {
  key: string;
  contentType: string;
  expiresIn?: number;
}): Promise<string> {
  const { client, bucket } = getR2();
  const command = new PutObjectCommand({ Bucket: bucket, Key: opts.key, ContentType: opts.contentType });
  return getSignedUrl(client, command, {
    expiresIn: opts.expiresIn ?? PRESIGN_TTL_SECONDS,
    signableHeaders: new Set(["content-type"]),
  });
}

/** 预签名 GET：画廊/封面统一 1h（设计 §5.5）。 */
export async function presignGet(key: string, expiresIn = 3600): Promise<string> {
  const { client, bucket } = getR2();
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn });
}

/** 预签名下载：附 Content-Disposition: attachment 强制下载（跨域 <a download> 无效，disposition 纳入签名；Phase 5 设计 §3.1）。 */
export async function presignDownload(key: string, filename: string, expiresIn = 3600): Promise<string> {
  const { client, bucket } = getR2();
  const safe = filename.replace(/["\\\r\n]/g, "_");
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
    ResponseContentDisposition: `attachment; filename="${safe}"`,
  });
  return getSignedUrl(client, command, { expiresIn });
}

/** HEAD 对象：不存在返回 null；存在返回长度与 Content-Type（finalize/补传 PSD 的合规校验用）。 */
export async function headObject(key: string): Promise<{ contentLength: number; contentType: string | undefined } | null> {
  const { client, bucket } = getR2();
  try {
    const res = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return { contentLength: res.ContentLength ?? 0, contentType: res.ContentType };
  } catch {
    return null;
  }
}
