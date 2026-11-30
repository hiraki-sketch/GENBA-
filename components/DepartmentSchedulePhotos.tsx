import { ChevronLeft, ChevronRight, Trash2, X } from "lucide-react-native";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useDepartmentSchedulePhotos } from "../src/hooks/useDepartmentSchedulePhotos";
import type { User } from "../types";
import { ZoomableImage } from "./ui/ZoomableImage";

const MONTH_LABELS = Array.from({ length: 12 }, (_, i) => `${i + 1}月`);

type Props = {
  user: User;
};

export function DepartmentSchedulePhotos({ user }: Props) {
  const { state, data, derived, actions } = useDepartmentSchedulePhotos(user);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [actionError, setActionError] = useState<string | null>(null);

  const handleUpload = async () => {
    setActionError(null);
    try {
      await actions.pickAndUpload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "投稿に失敗しました");
    }
  };

  const handleDelete = () => {
    const photo = data.selectedPhoto;
    if (!photo) return;
    Alert.alert("写真を削除", "この写真を削除します。よろしいですか？", [
      { text: "キャンセル", style: "cancel" },
      {
        text: "削除",
        style: "destructive",
        onPress: () => {
          actions
            .deletePhoto(photo)
            .then(() => actions.setSelectedPhotoId(null))
            .catch((e: unknown) => {
              Alert.alert("削除エラー", e instanceof Error ? e.message : "削除に失敗しました");
            });
        },
      },
    ]);
  };

  if (!derived.hasDepartment) {
    return (
      <View className="bg-white rounded-xl border border-gray-200 p-4">
        <Text className="text-sm text-gray-600">
          部署が設定されていないため、全体勤務を利用できません。
        </Text>
      </View>
    );
  }

  const thumbSize = (windowWidth - 32 - 8 * 2) / 3;

  return (
    <View style={{ gap: 12 }}>
      {/* 年・月の選択 */}
      <View className="bg-white rounded-xl border border-gray-200 p-3">
        <View className="flex-row items-center justify-between mb-3">
          <Pressable
            onPress={actions.goPrevYear}
            accessibilityLabel="前の年"
            className="p-2 rounded-lg bg-gray-100"
          >
            <ChevronLeft size={20} color="#374151" />
          </Pressable>
          <Text className="text-lg font-bold text-gray-800">{state.year}年</Text>
          <Pressable
            onPress={actions.goNextYear}
            accessibilityLabel="次の年"
            className="p-2 rounded-lg bg-gray-100"
          >
            <ChevronRight size={20} color="#374151" />
          </Pressable>
        </View>

        <View style={styles.monthGrid}>
          {MONTH_LABELS.map((label, i) => {
            const m = i + 1;
            const selected = state.month === m;
            return (
              <Pressable
                key={label}
                onPress={() => actions.setMonth(m)}
                style={[styles.monthChip, selected && styles.monthChipSelected]}
              >
                <Text style={[styles.monthText, selected && styles.monthTextSelected]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* 投稿 */}
      <View className="bg-white rounded-xl border border-gray-200 p-3">
        <View className="flex-row items-center justify-between">
          <Text className="text-sm text-gray-600">
            投稿 {data.photos.length}/{data.limit}枚
          </Text>
          <Pressable
            onPress={handleUpload}
            disabled={state.isUploading || data.remaining <= 0}
            className={`px-4 py-2 rounded-xl ${
              state.isUploading || data.remaining <= 0 ? "bg-gray-300" : "bg-blue-600"
            }`}
          >
            <Text className="font-bold text-white">
              {state.isUploading ? "投稿中..." : "写真を追加"}
            </Text>
          </Pressable>
        </View>
        {actionError ? (
          <Text className="mt-2 text-sm text-red-600">{actionError}</Text>
        ) : null}
      </View>

      {/* 一覧 */}
      <View className="bg-white rounded-xl border border-gray-200 p-3 min-h-40">
        {derived.isLoading ? (
          <ActivityIndicator size="large" />
        ) : derived.isError ? (
          <Text className="text-sm text-red-600">写真の取得に失敗しました</Text>
        ) : data.photos.length === 0 ? (
          <Text className="text-sm text-gray-500 text-center py-8">
            {state.year}年{state.month}月の勤務表写真はまだありません
          </Text>
        ) : (
          <ScrollView scrollEnabled={false}>
            <View style={styles.thumbGrid}>
              {data.photos.map((photo) => (
                <Pressable
                  key={photo.id}
                  onPress={() => actions.setSelectedPhotoId(photo.id)}
                  style={{ width: thumbSize, height: thumbSize }}
                  className="rounded-lg overflow-hidden bg-gray-100"
                >
                  {photo.url ? (
                    <Image
                      source={{ uri: photo.url }}
                      style={{ width: "100%", height: "100%" }}
                      resizeMode="cover"
                    />
                  ) : null}
                </Pressable>
              ))}
            </View>
          </ScrollView>
        )}
      </View>

      {/* 全画面表示 */}
      <Modal
        visible={Boolean(data.selectedPhoto)}
        transparent={false}
        animationType="fade"
        onRequestClose={() => actions.setSelectedPhotoId(null)}
      >
        <GestureHandlerRootView style={styles.fullscreen}>
          <View style={styles.fullscreenTopBar}>
            <Pressable
              onPress={() => actions.setSelectedPhotoId(null)}
              accessibilityLabel="閉じる"
              style={styles.iconButton}
            >
              <X size={26} color="#ffffff" />
            </Pressable>

            {derived.canDelete ? (
              <Pressable
                onPress={handleDelete}
                disabled={state.isDeleting}
                accessibilityLabel="写真を削除"
                style={styles.iconButton}
              >
                <Trash2 size={24} color="#fca5a5" />
              </Pressable>
            ) : null}
          </View>

          {data.selectedPhoto?.url ? (
            <ZoomableImage
              key={data.selectedPhoto.id}
              uri={data.selectedPhoto.url}
              width={windowWidth}
              height={windowHeight - 120}
            />
          ) : null}
        </GestureHandlerRootView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  monthGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  monthChip: {
    width: "23%",
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "#D1D5DB",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
  },
  monthChipSelected: {
    backgroundColor: "#2563EB",
    borderColor: "#2563EB",
  },
  monthText: {
    color: "#374151",
    fontSize: 13,
    fontWeight: "700",
  },
  monthTextSelected: {
    color: "#FFFFFF",
  },
  thumbGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  fullscreen: {
    flex: 1,
    backgroundColor: "#000000",
    justifyContent: "center",
  },
  fullscreenTopBar: {
    position: "absolute",
    top: 48,
    left: 16,
    right: 16,
    zIndex: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
});
