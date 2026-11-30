--- 全体勤務：部署ごとの勤務表写真
-- 投稿：同じ部署の全員
-- 削除：同じ部署の admin のみ（論理削除 + Storage 削除）

-- =========================
-- 1. テーブル
-- =========================
create table if not exists public.work_schedule_photos (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id) on delete cascade,
  year integer not null check (year between 2000 and 2100),
  month integer not null check (month between 1 and 12),
  storage_path text not null,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists work_schedule_photos_dept_ym_idx
  on public.work_schedule_photos (department_id, year, month)
  where deleted_at is null;

-- =========================
-- 2. テーブル RLS
-- =========================
alter table public.work_schedule_photos enable row level security;

-- 閲覧：同じ部署の全員（削除済みは除外）
drop policy if exists "wsp_select_same_department" on public.work_schedule_photos;
create policy "wsp_select_same_department"
on public.work_schedule_photos
for select
to authenticated
using (
  deleted_at is null
  and department_id = (
    select p.department_id from public.profiles p where p.id = auth.uid()
  )
);

-- 投稿：同じ部署の全員（自分名義・自分の部署のみ）
drop policy if exists "wsp_insert_same_department" on public.work_schedule_photos;
create policy "wsp_insert_same_department"
on public.work_schedule_photos
for insert
to authenticated
with check (
  uploaded_by = auth.uid()
  and department_id = (
    select p.department_id from public.profiles p where p.id = auth.uid()
  )
);

-- 削除（論理削除の UPDATE）：同じ部署の admin のみ
drop policy if exists "wsp_update_admin_same_department" on public.work_schedule_photos;
create policy "wsp_update_admin_same_department"
on public.work_schedule_photos
for update
to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.department_id = work_schedule_photos.department_id
  )
)
with check (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.department_id = work_schedule_photos.department_id
  )
);

-- =========================
-- 3. Storage バケット（非公開）
-- =========================
insert into storage.buckets (id, name, public)
values ('work-schedule-photos', 'work-schedule-photos', false)
on conflict (id) do nothing;

-- パスは「<department_id>/<YYYY-MM>/<file>」。先頭フォルダ = 部署ID で判定する。

-- 閲覧（署名 URL 発行にも必要）
drop policy if exists "wsp_storage_select_same_department" on storage.objects;
create policy "wsp_storage_select_same_department"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'work-schedule-photos'
  and (storage.foldername(name))[1] = (
    select p.department_id::text from public.profiles p where p.id = auth.uid()
  )
);

-- アップロード：同じ部署の全員
drop policy if exists "wsp_storage_insert_same_department" on storage.objects;
create policy "wsp_storage_insert_same_department"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'work-schedule-photos'
  and (storage.foldername(name))[1] = (
    select p.department_id::text from public.profiles p where p.id = auth.uid()
  )
);

-- 削除：同じ部署の admin のみ
drop policy if exists "wsp_storage_delete_admin_same_department" on storage.objects;
create policy "wsp_storage_delete_admin_same_department"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'work-schedule-photos'
  and (storage.foldername(name))[1] = (
    select p.department_id::text from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  )
);
