-- 全体勤務表写真：Storage の SELECT を「未削除の行がある写真」だけに制限する
-- （20261129 / 20261130 の後に実行）
--
-- 背景:
--   これまでの Storage SELECT ポリシーは「バケット + 部署フォルダ」しか見ておらず、
--   論理削除（deleted_at）を知らなかった。実ファイルが残っていると、
--   同じ部署の人が list() / createSignedUrl() で削除済みの写真を見られた。
--
-- 変更後:
--   - 同じ部署フォルダ かつ work_schedule_photos に「未削除の行」がある場合のみ閲覧可
--   - 論理削除済み / DB に行がない（孤立ファイル）は、Storage API からも見えない
--
-- 注意:
--   - サブクエリは呼び出し元の RLS で評価される（work_schedule_photos の SELECT ポリシー
--     により、自部署かつ deleted_at is null の行だけが対象）。
--   - 管理者の Storage 削除（remove）は DELETE ... RETURNING のため、対象行が
--     SELECT ポリシーを満たす必要がある。アプリ側は「Storage 削除 → RPC で論理削除」
--     の順で呼ぶこと（src/api/workSchedulePhotos.ts 対応済み）。
--   - アップロードは INSERT ポリシーのみで動作する想定。もし投稿時に
--     RLS エラーになる場合は、下の「ロールバック用」を実行して元に戻すこと。

-- 検索用インデックス（ポリシーの exists で storage_path を引く）
create index if not exists work_schedule_photos_storage_path_live_idx
  on public.work_schedule_photos (storage_path)
  where deleted_at is null;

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
  and exists (
    select 1
    from public.work_schedule_photos w
    where w.storage_path = storage.objects.name
      and w.deleted_at is null
      and w.department_id::text = (storage.foldername(storage.objects.name))[1]
  )
);

-- =========================
-- ロールバック用（問題が出たときだけ実行。通常は実行しない）
-- =========================
-- drop policy if exists "wsp_storage_select_same_department" on storage.objects;
-- create policy "wsp_storage_select_same_department"
-- on storage.objects
-- for select
-- to authenticated
-- using (
--   bucket_id = 'work-schedule-photos'
--   and (storage.foldername(name))[1] = (
--     select p.department_id::text from public.profiles p where p.id = auth.uid()
--   )
-- );
