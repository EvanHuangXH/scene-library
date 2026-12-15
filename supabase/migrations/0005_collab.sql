-- supabase/migrations/0005_collab.sql
-- 多人协作 v1：下载统计（排行榜/收藏后续版本再建表）
-- 用法：在 Supabase 后台 → SQL Editor → 粘贴本文件全部内容 → Run
-- 幂等：IF NOT EXISTS，重复执行无副作用。

-- 下载事件流水：每个下载动作一条（单图 sq / 打包 zip / PSD）
create table if not exists public.download_events (
  id bigint generated always as identity primary key,
  scene_set_id uuid references public.scene_sets(id) on delete cascade,
  scene_file_id uuid references public.scene_files(id) on delete cascade,
  kind text not null check (kind in ('sq','zip','psd')),
  downloader_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists download_events_set_idx on public.download_events (scene_set_id, created_at desc);

alter table public.download_events enable row level security;

-- 登录用户可记录下载（统计用）；查询仅 admin 与套图作者（个人统计用）
create policy "download_events_insert_auth" on public.download_events for insert
  with check (auth.role() = 'authenticated');
create policy "download_events_select" on public.download_events for select
  using (
    public.is_admin()
    or exists (
      select 1 from public.scene_sets s
      where s.id = scene_set_id and s.designer_id = auth.uid()
    )
  );
