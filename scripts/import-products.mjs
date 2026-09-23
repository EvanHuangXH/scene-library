// scripts/import-products.mjs
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
const service = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const csv = readFileSync(process.argv[2], "utf8");
const [head, ...lines] = csv.trim().split(/\r?\n/);
const cols = head.split(",");
const arr = lines.map((l) => {
  const v = l.split(",");
  const o = {}; cols.forEach((c, i) => { o[c] = v[i]; });
  return {
    sku: o.sku, code: o.code, name: o.name, name_zh: o.name_zh, category: o.category,
    default_format: o.default_format || "current",
    keywords: (o.keywords || "").split(";").map((x) => x.trim()).filter(Boolean),
    zh: (o.zh || "").split(";").map((x) => x.trim()).filter(Boolean),
    historical_skus: (o.historical_skus || "").split(";").map((x) => x.trim()).filter(Boolean),
    historical_names: (o.historical_names || "").split(";").map((x) => x.trim()).filter(Boolean),
  };
});
const { error } = await service.from("products").upsert(arr, { onConflict: "sku" });
if (error) { console.error(error); process.exit(1); }
console.log(`已导入/更新 ${arr.length} 个产品`);
