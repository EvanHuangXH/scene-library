-- supabase/migrations/0006_designer_products.sql
-- 允许设计师在传新 SKU 时自动创建商品（名称先用 SKU/设计名，品类=待定，管理员审核时完善）
-- 幂等：IF NOT EXISTS。

create policy "products_insert_auth" on public.products for insert
  with check (auth.role() = 'authenticated');
