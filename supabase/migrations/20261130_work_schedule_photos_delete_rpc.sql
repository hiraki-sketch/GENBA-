-- 全体勤務表写真：論理削除を RPC 化（20261129_work_schedule_photos.sql の後に実行）
--
-- 背景:
--   SELECT ポリシーが `deleted_at is null` のため、クライアントからの
--   UPDATE（deleted_at を入れる）は「更新後の行が SELECT ポリシーを満たさない」
--   として RLS で拒否される。削除は SECURITY DEFINER の関数経由に変更する。

-- 1. 「誰が削除したか」を記録する列
alter table public.work_schedule_photos
  add column if not exists deleted_by uuid references auth.users(id) on delete set null;

-- 2. クライアントからの直接 UPDATE は不可にする（ポリシー削除 = 全拒否）
drop policy if exists "wsp_update_admin_same_department" on public.work_schedule_photos;

-- 3. 削除用 RPC：同じ部署の admin のみ。成功時は storage_path を返す
create or replace function public.delete_work_schedule_photo(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_path text;
begin
  update public.work_schedule_photos w
  set deleted_at = now(),
      deleted_by = auth.uid()
  where w.id = p_id
    and w.deleted_at is null
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'admin'
        and p.department_id = w.department_id
    )
  returning w.storage_path into v_path;

  if v_path is null then
    raise exception 'forbidden_or_not_found' using errcode = 'P0001';
  end if;

  return v_path;
end;
$$;

revoke all on function public.delete_work_schedule_photo(uuid) from public, anon;
grant execute on function public.delete_work_schedule_photo(uuid) to authenticated;
