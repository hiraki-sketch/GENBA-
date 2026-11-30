import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import type { User } from "../../types";
import {
  deleteDepartmentSchedulePhoto,
  fetchDepartmentSchedulePhotos,
  uploadDepartmentSchedulePhotos,
  WORK_SCHEDULE_PHOTO_MONTHLY_LIMIT,
  type PickedPhoto,
  type WorkSchedulePhoto,
} from "../api/workSchedulePhotos";

/** 写真選択 API は開発ビルドに含まれていない場合があるため動的 import する（異常報告と同じ方針） */
async function pickPhotos(limit: number): Promise<PickedPhoto[] | null> {
  let ImagePickerModule: any;
  try {
    ImagePickerModule = await import("expo-image-picker");
  } catch {
    throw new Error("このビルドには写真選択モジュールが含まれていません。開発ビルドを再作成してください。");
  }

  const requestPermission =
    ImagePickerModule?.requestMediaLibraryPermissionsAsync ??
    ImagePickerModule?.default?.requestMediaLibraryPermissionsAsync;
  const launchLibrary =
    ImagePickerModule?.launchImageLibraryAsync ??
    ImagePickerModule?.default?.launchImageLibraryAsync;

  if (typeof requestPermission !== "function" || typeof launchLibrary !== "function") {
    throw new Error("このビルドでは写真選択APIを利用できません。開発ビルドを再作成してください。");
  }

  const permission = await requestPermission();
  if (!permission.granted) {
    throw new Error("写真へのアクセス権限が必要です");
  }

  const result = await launchLibrary({
    mediaTypes: ["images"],
    allowsMultipleSelection: limit > 1,
    quality: 0.8,
    selectionLimit: limit,
  });

  if (result.canceled) return null;

  return result.assets
    .filter((asset: { uri?: string }) => Boolean(asset.uri))
    .map((asset: { uri: string; mimeType?: string | null }) => ({
      uri: asset.uri,
      mimeType: asset.mimeType ?? null,
    }));
}

export function useDepartmentSchedulePhotos(user: User) {
  const queryClient = useQueryClient();
  const today = new Date();

  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);

  const departmentId = user.departmentId ?? "";
  const canDelete = user.role === "admin";
  const queryKey = ["workSchedulePhotos", departmentId, year, month];

  const photosQuery = useQuery({
    queryKey,
    enabled: Boolean(departmentId),
    queryFn: () => fetchDepartmentSchedulePhotos(departmentId, year, month),
  });

  const photos = photosQuery.data ?? [];
  const remaining = Math.max(0, WORK_SCHEDULE_PHOTO_MONTHLY_LIMIT - photos.length);

  const uploadMutation = useMutation({
    mutationFn: (picked: PickedPhoto[]) =>
      uploadDepartmentSchedulePhotos({
        departmentId,
        userId: user.id,
        year,
        month,
        photos: picked,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteDepartmentSchedulePhoto,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  /** 写真を選んで投稿。キャンセル時は null を返す */
  const pickAndUpload = useCallback(async (): Promise<boolean> => {
    if (remaining <= 0) {
      throw new Error(`1か月の投稿上限は${WORK_SCHEDULE_PHOTO_MONTHLY_LIMIT}枚です`);
    }
    const picked = await pickPhotos(remaining);
    if (!picked || picked.length === 0) return false;
    await uploadMutation.mutateAsync(picked);
    return true;
  }, [remaining, uploadMutation]);

  const selectedPhoto: WorkSchedulePhoto | null =
    photos.find((p) => p.id === selectedPhotoId) ?? null;

  const goPrevYear = useCallback(() => setYear((y) => y - 1), []);
  const goNextYear = useCallback(() => setYear((y) => y + 1), []);

  return {
    state: {
      year,
      month,
      selectedPhotoId,
      isUploading: uploadMutation.isPending,
      isDeleting: deleteMutation.isPending,
    },
    data: {
      photos,
      selectedPhoto,
      remaining,
      limit: WORK_SCHEDULE_PHOTO_MONTHLY_LIMIT,
    },
    derived: {
      canDelete,
      hasDepartment: Boolean(departmentId),
      isLoading: photosQuery.isPending && Boolean(departmentId),
      isError: photosQuery.isError,
    },
    actions: {
      setMonth,
      goPrevYear,
      goNextYear,
      setSelectedPhotoId,
      pickAndUpload,
      deletePhoto: (photo: WorkSchedulePhoto) => deleteMutation.mutateAsync(photo),
    },
  };
}
