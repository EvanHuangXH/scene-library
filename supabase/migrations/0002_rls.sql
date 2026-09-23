-- supabase/migrations/0002_rls.sql
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.scene_sets enable row level security;
alter table public.scene_files enable row level security;

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create policy "profiles_select" on public.profiles for select
  using (id = auth.uid() or public.is_admin());
create policy "profiles_update_own" on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

create or replace function public.protect_profile_fields() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.email is distinct from old.email or new.id is distinct from old.id)
     and not public.is_admin() then
    raise exception 'not allowed to change role/email/id';
  end if;
  return new;
end $$;
create trigger protect_profile_fields before update on public.profiles
for each row execute function public.protect_profile_fields();

create policy "products_select" on public.products for select
  using (auth.role() = 'authenticated');
create policy "products_insert_admin" on public.products for insert with check (public.is_admin());
create policy "products_update_admin" on public.products for update
  using (public.is_admin()) with check (public.is_admin());
-- 无 products DELETE 策略 = 任何人不可硬删（产品用 active 归档）

create policy "scene_sets_select" on public.scene_sets for select
  using (status = 'published' or designer_id = auth.uid() or public.is_admin());
create policy "scene_sets_insert" on public.scene_sets for insert
  with check (designer_id = auth.uid());
create policy "scene_sets_update" on public.scene_sets for update
  using (designer_id = auth.uid() or public.is_admin())
  with check (designer_id = auth.uid() or public.is_admin());
create policy "scene_sets_delete" on public.scene_sets for delete
  using (public.is_admin());

create policy "scene_files_select" on public.scene_files for select
  using (exists (select 1 from public.scene_sets s
    where s.id = scene_set_id and (s.status = 'published' or s.designer_id = auth.uid() or public.is_admin())));
create policy "scene_files_insert" on public.scene_files for insert
  with check (exists (select 1 from public.scene_sets s where s.id = scene_set_id and s.designer_id = auth.uid()));
create policy "scene_files_update" on public.scene_files for update
  using (exists (select 1 from public.scene_sets s
    where s.id = scene_set_id and (s.designer_id = auth.uid() or public.is_admin())));
create policy "scene_files_delete" on public.scene_files for delete
  using (public.is_admin());
