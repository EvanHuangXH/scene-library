export type SceneSetCardData = {
  id: string;
  code: string;
  name: string;
  name_zh: string | null;
  format: "current" | "legacy";
  scene_count: number;
  psd_present: boolean;
  status: "draft" | "published" | "trash";
  updated_at: string;
  product_name: string;
  product_name_zh: string | null;
  designer_name: string;
  cover_url?: string | null;
};

export type Product = {
  id: string;
  sku: string;
  code: string;
  name: string;
  name_zh: string | null;
  category: string;
  default_format: "current" | "legacy";
  keywords: string[];
  zh: string[];
  historical_skus: string[];
  historical_names: string[];
  active: boolean;
  created_at: string;
};

// scene_sets 卡片查询字段（外键内联 products / profiles）
export const cardSelect =
  "id, code, name, name_zh, format, scene_count, psd_present, status, updated_at, product_id, products(name, name_zh), profiles(name)";

// 没有生成 Database 类型时，supabase-js 会把 to-one 外键内联推断成数组；
// 运行时 many-to-one 内联实际返回单个对象。两种形态都接受。
type Embed<T> = T | T[] | null;
const one = <T>(v: Embed<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

type CardRow = {
  id: string; code: string; name: string; name_zh: string | null;
  format: "current" | "legacy"; scene_count: number; psd_present: boolean;
  status: "draft" | "published" | "trash"; updated_at: string;
  products: Embed<{ name: string; name_zh: string | null }>;
  profiles: Embed<{ name: string }>;
};

export function mapCardRow(row: CardRow): SceneSetCardData {
  const product = one(row.products);
  const designer = one(row.profiles);
  return {
    id: row.id, code: row.code, name: row.name, name_zh: row.name_zh,
    format: row.format, scene_count: row.scene_count, psd_present: row.psd_present,
    status: row.status, updated_at: row.updated_at,
    product_name: product?.name ?? "", product_name_zh: product?.name_zh ?? null,
    designer_name: designer?.name ?? "",
  };
}
