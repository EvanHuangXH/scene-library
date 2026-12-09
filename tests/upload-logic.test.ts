// tests/upload-logic.test.ts — Phase 3 T2 纯逻辑红绿测试（node --test，Node 26 原生跑 TS）
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateSetCode, bumpCode, extOf, sqKey, thKey, psdKey, isOwnKey,
  checkContentType, checkExtension, isUuid, isPosInt, checkAspectRatio,
} from "../src/lib/upload-logic.ts";

const UID = "11111111-2222-3333-4444-555555555555";
const SID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

test("generateSetCode：去 -NNN 前缀 + 3 位零填充流水", () => {
  assert.equal(generateSetCode("BL-001", 4), "BL-005");
  assert.equal(generateSetCode("PJ-014", 0), "PJ-001");
  assert.equal(generateSetCode("BL-001", 99), "BL-100");
});

test("bumpCode：顺延尾部流水号", () => {
  assert.equal(bumpCode("BL-005"), "BL-006");
  assert.equal(bumpCode("BL-999"), "BL-1000");
  assert.equal(bumpCode("NOPATTERN"), "NOPATTERN-001");
});

test("extOf：小写扩展名", () => {
  assert.equal(extOf("a.JPG"), "jpg");
  assert.equal(extOf("photo.jpeg"), "jpeg");
  assert.equal(extOf("noext"), "");
});

test("key 构造：sq/th/psd 布局符合设计 §5.1", () => {
  assert.equal(sqKey(UID, SID, 3, "jpg"), `uploads/${UID}/${SID}/sq-3.jpg`);
  assert.equal(thKey(UID, SID, 3), `uploads/${UID}/${SID}/th-3.webp`);
  assert.equal(psdKey(UID, SID), `uploads/${UID}/${SID}/psd.psd`);
});

test("isOwnKey：本人前缀通过；{uidA}2 混淆 / 越界 / .. / 非 uploads 拒绝", () => {
  assert.equal(isOwnKey(`uploads/${UID}/${SID}/sq-1.jpg`, UID), true);
  assert.equal(isOwnKey(`uploads/${UID}2/${SID}/sq-1.jpg`, UID), false);
  assert.equal(isOwnKey(`uploads/other-uid/${SID}/sq-1.jpg`, UID), false);
  assert.equal(isOwnKey(`uploads/${UID}/../x.jpg`, UID), false);
  assert.equal(isOwnKey(`other/${UID}/${SID}/x.jpg`, UID), false);
});

test("checkContentType：sq 三种图；psd 两种；交叉拒绝", () => {
  assert.equal(checkContentType("sq", "image/jpeg"), true);
  assert.equal(checkContentType("sq", "image/png"), true);
  assert.equal(checkContentType("sq", "image/webp"), true);
  assert.equal(checkContentType("sq", "image/gif"), false);
  assert.equal(checkContentType("sq", "application/octet-stream"), false);
  assert.equal(checkContentType("psd", "application/octet-stream"), true);
  assert.equal(checkContentType("psd", "image/vnd.adobe.photoshop"), true);
  assert.equal(checkContentType("psd", "image/png"), false);
});

test("checkExtension：kind 白名单（大小写不敏感）", () => {
  assert.equal(checkExtension("sq", "a.jpg"), true);
  assert.equal(checkExtension("sq", "a.jpeg"), true);
  assert.equal(checkExtension("sq", "a.PNG"), true);
  assert.equal(checkExtension("sq", "a.gif"), false);
  assert.equal(checkExtension("sq", "a.psd"), false);
  assert.equal(checkExtension("th", "a.webp"), true);
  assert.equal(checkExtension("th", "a.jpg"), false);
  assert.equal(checkExtension("psd", "a.psd"), true);
  assert.equal(checkExtension("psd", "a.zip"), false);
});

test("isUuid / isPosInt", () => {
  assert.equal(isUuid(SID), true);
  assert.equal(isUuid("123e4567-e89b-12d3-a456-426614174000"), true);
  assert.equal(isUuid("abc"), false);
  assert.equal(isUuid(""), false);
  assert.equal(isPosInt("1"), true);
  assert.equal(isPosInt("0"), false);
  assert.equal(isPosInt("-1"), false);
  assert.equal(isPosInt("1.5"), false);
  assert.equal(isPosInt("abc"), false);
  assert.equal(isPosInt(""), false);
});

test("checkAspectRatio：>2% 拒绝；2% 边界接受（epsilon 防浮点误拒）；非正尺寸拒绝", () => {
  assert.equal(checkAspectRatio(2000, 2000), true);
  assert.equal(checkAspectRatio(1000, 990), true);
  assert.equal(checkAspectRatio(1020, 1000), true); // 恰好 2%
  assert.equal(checkAspectRatio(1000, 979), false); // 2.15%
  assert.equal(checkAspectRatio(1000, 900), false);
  assert.equal(checkAspectRatio(0, 1000), false);
  assert.equal(checkAspectRatio(-100, 100), false);
  assert.equal(checkAspectRatio(1000, NaN), false);
});
