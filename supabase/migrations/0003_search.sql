-- 搜索（§10）：ILIKE + pg_trgm，跨 products / scene_sets / profiles。
-- 设计（Ruling 2）：函数用 SECURITY DEFINER，让设计师能按「其他设计师姓名」搜索（§10 核心），
-- 但只返回 status='published' 的套图，不泄露草稿/他人非公开内容；不放宽 profiles RLS。

create index if not exists products_name_trgm on public.products using gin (name gin_trgm_ops);
create index if not exists products_name_zh_trgm on public.products using gin (name_zh gin_trgm_ops);
create index if not exists products_sku_trgm on public.products using gin (sku gin_trgm_ops);
create index if not exists scene_sets_name_trgm on public.scene_sets using gin (name gin_trgm_ops);
create index if not exists scene_sets_name_zh_trgm on public.scene_sets using gin (name_zh gin_trgm_ops);
create index if not exists profiles_name_trgm on public.profiles using gin (name gin_trgm_ops);

create or replace function public.search_scene_sets(q text)
returns table (
  id uuid, code text, name text, name_zh text,
  format text, scene_count integer, psd_present boolean, status text, updated_at timestamptz,
  product_name text, product_name_zh text, designer_name text
)
language sql stable security definer set search_path = public as $$
  select
    s.id, s.code, s.name, s.name_zh, s.format, s.scene_count, s.psd_present, s.status, s.updated_at,
    p.name, p.name_zh, d.name
  from public.scene_sets s
  join public.products p on p.id = s.product_id
  join public.profiles d on d.id = s.designer_id
  where s.status = 'published'
    and (q is null or q = '' or (
      s.name ilike '%' || q || '%'
      or coalesce(s.name_zh, '') ilike '%' || q || '%'
      or p.name ilike '%' || q || '%'
      or coalesce(p.name_zh, '') ilike '%' || q || '%'
      or p.category ilike '%' || q || '%'
      or p.sku ilike '%' || q || '%'
      or d.name ilike '%' || q || '%'
      or p.keywords::text ilike '%' || q || '%'
      or p.zh::text ilike '%' || q || '%'
      or p.historical_skus::text ilike '%' || q || '%'
      or p.historical_names::text ilike '%' || q || '%'
    ))
  order by s.updated_at desc
  limit 200
$$;

create or replace function public.search_designer(q text)
returns table (id uuid, name text, set_count bigint)
language sql stable security definer set search_path = public as $$
  select d.id, d.name, count(s.id)
  from public.profiles d
  left join public.scene_sets s on s.designer_id = d.id and s.status = 'published'
  where lower(d.name) = lower(trim(q))
  group by d.id, d.name
$$;
