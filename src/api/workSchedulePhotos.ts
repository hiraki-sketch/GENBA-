import { decode } from "base64-arraybuffer";
import { File } from "expo-file-system";
import { supabase } from "@/lib/supabase";

export const WORK_SCHEDULE_PHOTO_BUCKET = "work-schedule-photos";
/** 1部署・1か月あたりの投稿上限（変更する場合はここだけ直す） */
export const WORK_SCHEDULE_PHOTO_MONTHLY_LIMIT = 1;
const SIGNED_URL_TTL_SECONDS = 3600;
const TABLE = "work_schedule_photos";

export type WorkSchedulePhoto = {
  id: string;
  departmentId: string;
  year: number;
  month: number;
  storagePath: string;
  uploadedBy: string;
  createdAt: string;
  /** 表示用の署名 URL（有効期限 1 時間） */
  url: string;
};

type WorkSchedulePhotoRow = {
  id: string;
  department_id: string;
  year: number;
  month: number;
  storage_path: string;
  uploaded_by: string;
  created_at: string;
};

export type PickedPhoto = {
  uri: string;
  mimeType?: string | null;
};

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function extensionFromMimeType(mimeType: string | null | undefined): string {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/heic") return "heic";
  if (mimeType === "image/heif") return "heif";
  return "jpg";
}

function normalizeLocalUri(uri: string): string {
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(uri)) return uri;
  return `file://${uri}`;
}

export async function fetchDepartmentSchedulePhotos(
  departmentId: string,
  year: number,
  month: number
): Promise<WorkSchedulePhoto[]> {
  const { data, error } = await supabase
    .from(TABLE)
    .select("id, department_id, year, month, storage_path, uploaded_by, created_at")
    .eq("department_id", departmentId)
    .eq("year", year)
    .eq("month", month)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });

  if (error) throw new Error("勤務表写真の取得に失敗しました");

  const rows = (data as WorkSchedulePhotoRow[] | null) ?? [];
  const signed = await Promise.all(
    rows.map((row) =>
      supabase.storage
        .from(WORK_SCHEDULE_PHOTO_BUCKET)
        .createSignedUrl(row.storage_path, SIGNED_URL_TTL_SECONDS)
    )
  );

  return rows.map((row, i) => ({
    id: row.id,
    departmentId: row.department_id,
    year: row.year,
    month: row.month,
    storagePath: row.storage_path,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
    url: signed[i]?.data?.signedUrl ?? "",
  }));
}

async function countMonthlyPhotos(
  departmentId: string,
  year: number,
  month: number
): Promise<number> {
  const { count, error } = await supabase
    .from(TABLE)
    .select("id", { count: "exact", head: true })
    .eq("department_id", departmentId)
    .eq("year", year)
    .eq("month", month)
    .is("deleted_at", null);

  if (error) throw new Error("勤務表写真の件数確認に失敗しました");
  return count ?? 0;
}

export async function uploadDepartmentSchedulePhotos(params: {
  departmentId: string;
  userId: string;
  year: number;
  month: number;
  photos: PickedPhoto[];
}): Promise<void> {
  const { departmentId, userId, year, month, photos } = params;
  if (photos.length === 0) return;

  const current = await countMonthlyPhotos(departmentId, year, month);
  if (current + photos.length > WORK_SCHEDULE_PHOTO_MONTHLY_LIMIT) {
    throw new Error(
      `1か月の投稿上限は${WORK_SCHEDULE_PHOTO_MONTHLY_LIMIT}枚です（現在${current}枚）`
    );
  }

  const batchId = Date.now();
  const uploadedPaths: string[] = [];

  try {
    for (let i = 0; i < photos.length; i += 1) {
      const photo = photos[i];
      const contentType = photo.mimeType ?? "image/jpeg";
      const extension = extensionFromMimeType(contentType);
      const path = `${departmentId}/${monthKey(year, month)}/${batchId}-${i}.${extension}`;

      const file = new File(normalizeLocalUri(photo.uri));
      const base64 = await file.base64();
      const arrayBuffer = decode(base64);

      const { error: uploadError } = await supabase.storage
        .from(WORK_SCHEDULE_PHOTO_BUCKET)
        .upload(path, arrayBuffer, { contentType, upsert: false });

      if (uploadError) throw new Error("写真のアップロードに失敗しました");
      uploadedPaths.push(path);
    }

    const { error: insertError } = await supabase.from(TABLE).insert(
      uploadedPaths.map((storagePath) => ({
        department_id: departmentId,
        year,
        month,
        storage_path: storagePath,
        uploaded_by: userId,
      }))
    );
    if (insertError) throw new Error("勤務表写真の登録に失敗しました");
  } catch (e) {
    // 途中で失敗したら、アップロード済みの実ファイルを掃除する
    if (uploadedPaths.length > 0) {
      await supabase.storage.from(WORK_SCHEDULE_PHOTO_BUCKET).remove(uploadedPaths);
    }
    throw e;
  }
}

/**
 * Storage の実ファイル削除 → 論理削除（RPC: delete_work_schedule_photo）の順で行う。
 *
 * 順序の理由:
 *  - Storage の SELECT / DELETE は「未削除の行がある写真」にだけ効く。
 *    先に論理削除すると管理者でも実ファイルを消せず、ファイルが残ってしまう。
 *  - 先にファイルを消し、失敗したら DB には触れず中断する（削除済みなのにファイルが残る状態を作らない）。
 *  - RPC が失敗してもファイルは消えているだけなので、再実行で削除を完了できる。
 * 権限（同じ部署の admin）は RPC 側で検証し、deleted_at / deleted_by を記録する。
 * admin 以外の remove() は RLS により何も消えない。
 */
export async function deleteDepartmentSchedulePhoto(photo: {
  id: string;
  storagePath: string;
}): Promise<void> {
  const { error: removeError } = await supabase.storage
    .from(WORK_SCHEDULE_PHOTO_BUCKET)
    .remove([photo.storagePath]);
  if (removeError) throw new Error("写真ファイルの削除に失敗しました");

  const { error } = await supabase.rpc("delete_work_schedule_photo", {
    p_id: photo.id,
  });

  if (error) {
    if (error.message?.includes("forbidden_or_not_found")) {
      throw new Error("削除権限がありません");
    }
    throw new Error("写真の削除に失敗しました");
  }
}
