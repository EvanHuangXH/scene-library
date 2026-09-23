-- supabase/migrations/0001_init.sql
create extension if not exists pg_trgm;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null default '',
  avatar text,
  role text not null default 'designer' check (role in ('designer','admin')),
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  code text not null,
  name text not null,
  name_zh text,
  category text not null,
  default_format text not null default 'current' check (default_format in ('current','legacy')),
  keywords text[] not null default '{}',
  zh text[] not null default '{}',
  historical_skus text[] not null default '{}',
  historical_names text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.scene_sets (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  name_zh text,
  product_id uuid not null references public.products(id),
  designer_id uuid not null references public.profiles(id),
  format text not null check (format in ('current','legacy')),
  scene_count integer not null default 0,
  psd_present boolean not null default false,
  psd_storage_path text,
  bundle_path text,
  bundle_status text not null default 'missing' check (bundle_status in ('missing','generating','ready','failed')),
  bundle_updated_at timestamptz,
  status text not null default 'draft' check (status in ('draft','published','trash')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index scene_sets_designer_idx on public.scene_sets (designer_id);
create index scene_sets_status_idx on public.scene_sets (status);
create index scene_sets_product_idx on public.scene_sets (product_id);

create table public.scene_files (
  id uuid primary key default gen_random_uuid(),
  scene_set_id uuid not null references public.scene_sets(id) on delete cascade,
  scene_number integer,
  type text not null check (type in ('sq','vertical','psd')),
  storage_path text not null,
  thumbnail_path text,
  filename text not null,
  width integer,
  height integer,
  size bigint,
  created_at timestamptz not null default now()
);
create unique index scene_files_pair_unique on public.scene_files (scene_set_id, scene_number, type) where scene_number is not null;
create unique index scene_files_psd_unique on public.scene_files (scene_set_id) where type = 'psd';
create index scene_files_set_idx on public.scene_files (scene_set_id);

-- updated_at
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger scene_sets_updated_at before update on public.scene_sets
for each row execute function public.set_updated_at();

-- scene_count / psd_present 由 scene_files 自动维护
create or replace function public.maintain_scene_set_stats() returns trigger language plpgsql as $$
declare target_id uuid;
begin
  target_id := coalesce(new.scene_set_id, old.scene_set_id);
  update public.scene_sets
  set scene_count = (select count(distinct scene_number) from public.scene_files where scene_set_id = target_id and type = 'sq'),
      psd_present = exists (select 1 from public.scene_files where scene_set_id = target_id and type = 'psd')
  where id = target_id;
  return coalesce(new, old);
end $$;
create trigger scene_files_stats after insert or update or delete on public.scene_files
for each row execute function public.maintain_scene_set_stats();

-- 注册即建 profile
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'name', ''), 'designer')
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();
