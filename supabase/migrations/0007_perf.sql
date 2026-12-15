-- supabase/migrations/0007_perf.sql — 性能优化：聚合下推数据库（首页品类/我的统计/后台统计）
-- 用法：Supabase SQL Editor 粘贴执行。幂等：create or replace。

-- 复合索引：按更新时间取最新（首页品类封面/最近套图/我的套图排序）
create index if not exists scene_sets_status_updated_idx on public.scene_sets (status, updated_at desc);
create index if not exists scene_sets_designer_updated_idx on public.scene_sets (designer_id, updated_at desc);

-- 1) 品类计数（首页）
create or replace function public.get_category_counts()
returns table(category text, cnt bigint)
language sql stable security definer set search_path = public as $$
  select category, count(*)::bigint from products where active group by category order by count(*) desc;
$$;

-- 2) 每品类最新已发布套图（首页封面）
create or replace function public.get_category_covers()
returns table(category text, set_id uuid)
language sql stable security definer set search_path = public as $$
  select distinct on (p.category) p.category, s.id
  from scene_sets s join products p on p.id = s.product_id
  where s.status = 'published'
  order by p.category, s.updated_at desc;
$$;

-- 3) 我的套图各状态计数（1 次查询替代 4 次 count）
create or replace function public.get_my_set_counts(uid uuid)
returns table(total bigint, published bigint, draft bigint, trash bigint)
language sql stable security definer set search_path = public as $$
  select
    count(*)::bigint,
    count(*) filter (where status = 'published')::bigint,
    count(*) filter (where status = 'draft')::bigint,
    count(*) filter (where status = 'trash')::bigint
  from scene_sets
  where designer_id = uid and uid = auth.uid();
$$;

-- 4) 我的套图下载总数（1 次查询替代 N 次 count）
create or replace function public.get_my_downloads(uid uuid)
returns bigint
language sql stable security definer set search_path = public as $$
  select count(*)::bigint
  from download_events d join scene_sets s on s.id = d.scene_set_id
  where s.designer_id = uid and uid = auth.uid();
$$;

-- 5) 设计师统计（管理后台；仅 admin 可见结果）
create or replace function public.get_designer_stats()
returns table(designer_id uuid, name text, email text, published bigint, draft bigint, trash bigint, downloads bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.email,
    coalesce(s.published, 0), coalesce(s.draft, 0), coalesce(s.trash, 0), coalesce(d.dl, 0)
  from profiles p
  left join (
    select designer_id,
      count(*) filter (where status = 'published') published,
      count(*) filter (where status = 'draft') draft,
      count(*) filter (where status = 'trash') trash
    from scene_sets group by designer_id
  ) s on s.designer_id = p.id
  left join (
    select s2.designer_id, count(*) dl
    from download_events de join scene_sets s2 on s2.id = de.scene_set_id
    group by s2.designer_id
  ) d on d.designer_id = p.id
  where public.is_admin() and p.role in ('designer', 'admin')
  order by s.published desc nulls last;
$$;
