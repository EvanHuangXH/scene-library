// src/app/api/upload/presign/route.ts — 预签名 PUT 签发（设计 §5.2/§5.3 修订 v2）
import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { presignPut } from "@/lib/r2";
import { sqKey, thKey, psdKey, isUuid, isPosInt, checkExtension, checkContentType, extOf } from "@/lib/upload-logic";

const bad = (msg: string) => NextResponse.json({ error: msg }, { status: 400 });

export async function GET(req: NextRequest) {
  const auth = await requireApiUser();
  if (auth.unauthorized) return auth.unauthorized;
  const { user } = auth;

  const sp = req.nextUrl.searchParams;
  const setId = sp.get("setId") ?? "";
  const seqStr = sp.get("seq") ?? "";
  const kind = sp.get("kind") ?? "";
  const filename = sp.get("filename") ?? "";
  const contentType = sp.get("contentType") ?? "";

  if (!isUuid(setId)) return bad("setId 必须是 UUID");
  if (!isPosInt(seqStr)) return bad("seq 必须是正整数");
  if (kind !== "sq" && kind !== "th" && kind !== "psd") return bad("kind 必须是 sq/th/psd");
  if (!checkExtension(kind, filename)) return bad("文件扩展名不在白名单");
  if (!checkContentType(kind, contentType)) return bad("Content-Type 不在允许集");

  const seq = Number(seqStr);
  const key = kind === "psd" ? psdKey(user.id, setId)
    : kind === "th" ? thKey(user.id, setId, seq)
    : sqKey(user.id, setId, seq, extOf(filename));

  const url = await presignPut({ key, contentType });
  return NextResponse.json({ key, url });
}
