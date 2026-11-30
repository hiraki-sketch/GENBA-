import { Image } from "expo-image";
import { View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;

type ZoomableImageProps = {
  uri: string;
  /** 表示領域の幅（省略時は画面幅） */
  width?: number;
  /** 表示領域の高さ（省略時は画面高さ） */
  height?: number;
};

function clamp(value: number, min: number, max: number) {
  "worklet";
  return Math.min(Math.max(value, min), max);
}

/** 拡大率 scale のときの、中心からの最大移動量 */
function maxOffset(size: number, scale: number) {
  "worklet";
  return (size * (scale - 1)) / 2;
}

/**
 * ピンチ（指の位置を基準）で拡大・縮小、拡大中はドラッグで移動、
 * ダブルタップでタップ位置を拡大／元に戻す。
 * Modal 内で使う場合は、親を GestureHandlerRootView で囲むこと（Android 対応）。
 *
 * 座標計算: 画面中心を原点とし、指の位置 f を拡大の前後で動かさないために
 *   t1 = f - (s1 / s0) * (f - t0)
 * （s: 拡大率、t: 移動量）を使う。
 * ジェスチャは変形しない外側の View に付け、座標が拡大の影響を受けないようにしている。
 */
export function ZoomableImage({ uri, width, height }: ZoomableImageProps) {
  const window = useWindowDimensions();
  const viewWidth = width ?? window.width;
  const viewHeight = height ?? window.height;

  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedTranslateX = useSharedValue(0);
  const savedTranslateY = useSharedValue(0);
  const startFocalX = useSharedValue(0);
  const startFocalY = useSharedValue(0);

  const pinch = Gesture.Pinch()
    .onStart((e) => {
      // アニメーション途中でも現在値から始める
      savedScale.value = scale.value;
      savedTranslateX.value = translateX.value;
      savedTranslateY.value = translateY.value;
      startFocalX.value = e.focalX - viewWidth / 2;
      startFocalY.value = e.focalY - viewHeight / 2;
    })
    .onUpdate((e) => {
      const nextScale = clamp(savedScale.value * e.scale, MIN_SCALE, MAX_SCALE);
      const ratio = nextScale / savedScale.value;
      const focalX = e.focalX - viewWidth / 2;
      const focalY = e.focalY - viewHeight / 2;
      const maxX = maxOffset(viewWidth, nextScale);
      const maxY = maxOffset(viewHeight, nextScale);
      scale.value = nextScale;
      translateX.value = clamp(
        focalX - ratio * (startFocalX.value - savedTranslateX.value),
        -maxX,
        maxX
      );
      translateY.value = clamp(
        focalY - ratio * (startFocalY.value - savedTranslateY.value),
        -maxY,
        maxY
      );
    })
    .onEnd(() => {
      savedScale.value = scale.value;
      savedTranslateX.value = translateX.value;
      savedTranslateY.value = translateY.value;
    });

  // 1 本指のドラッグのみ（2 本指の移動はピンチ側で処理する）
  const pan = Gesture.Pan()
    .maxPointers(1)
    .onStart(() => {
      savedTranslateX.value = translateX.value;
      savedTranslateY.value = translateY.value;
    })
    .onUpdate((e) => {
      if (scale.value <= 1) return;
      const maxX = maxOffset(viewWidth, scale.value);
      const maxY = maxOffset(viewHeight, scale.value);
      translateX.value = clamp(savedTranslateX.value + e.translationX, -maxX, maxX);
      translateY.value = clamp(savedTranslateY.value + e.translationY, -maxY, maxY);
    })
    .onEnd(() => {
      savedTranslateX.value = translateX.value;
      savedTranslateY.value = translateY.value;
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e, success) => {
      if (!success) return;
      if (scale.value > 1) {
        scale.value = withTiming(1);
        savedScale.value = 1;
        translateX.value = withTiming(0);
        translateY.value = withTiming(0);
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
      } else {
        // タップした位置が動かないように拡大する
        const focalX = e.x - viewWidth / 2;
        const focalY = e.y - viewHeight / 2;
        const ratio = DOUBLE_TAP_SCALE / scale.value;
        const maxX = maxOffset(viewWidth, DOUBLE_TAP_SCALE);
        const maxY = maxOffset(viewHeight, DOUBLE_TAP_SCALE);
        const nextX = clamp(focalX - ratio * (focalX - translateX.value), -maxX, maxX);
        const nextY = clamp(focalY - ratio * (focalY - translateY.value), -maxY, maxY);
        scale.value = withTiming(DOUBLE_TAP_SCALE);
        translateX.value = withTiming(nextX);
        translateY.value = withTiming(nextY);
        savedScale.value = DOUBLE_TAP_SCALE;
        savedTranslateX.value = nextX;
        savedTranslateY.value = nextY;
      }
    });

  const gesture = Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, pan));

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  return (
    <GestureDetector gesture={gesture}>
      {/* 外側（変形しない）にジェスチャを付け、内側を変形させる */}
      <View style={{ width: viewWidth, height: viewHeight }}>
        <Animated.View style={[{ width: viewWidth, height: viewHeight }, animatedStyle]}>
          <Image
            source={{ uri }}
            style={{ width: viewWidth, height: viewHeight }}
            contentFit="contain"
          />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}
