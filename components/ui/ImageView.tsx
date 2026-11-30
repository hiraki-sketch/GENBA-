import { X } from "lucide-react-native";
import { Modal, Pressable } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ZoomableImage } from "./ZoomableImage";

type ImageViewProps = {
  uri: string | null;
  onClose: () => void;
};

export function ImageView({ uri, onClose }: ImageViewProps) {
  return (
    <Modal visible={Boolean(uri)} transparent animationType="fade" onRequestClose={onClose}>
      {/* Modal 内でジェスチャを使うため GestureHandlerRootView が必要 */}
      <GestureHandlerRootView
        style={{ flex: 1, backgroundColor: "#000000", justifyContent: "center" }}
      >
        <Pressable
          onPress={onClose}
          className="absolute right-4 top-14 z-10 rounded-full bg-white/20 p-2"
        >
          <X size={22} color="#fff" />
        </Pressable>
        {uri ? <ZoomableImage key={uri} uri={uri} /> : null}
      </GestureHandlerRootView>
    </Modal>
  );
}
