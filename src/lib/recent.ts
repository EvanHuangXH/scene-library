// src/lib/recent.ts — "最近浏览"的 localStorage 轻量元信息（设计 §5 拍板项 4：只存元信息，渲染时向 cards 接口取真，
// 顺带堵住"他人 draft 泄漏给同浏览器下一个账号"的隐私漏洞）
export const RECENT_KEY = "scene-library:recent";

export type RecentMeta = {
  id: string;
  code: string;
  name: string;
  name_zh: string | null;
  updated_at: string;
};
