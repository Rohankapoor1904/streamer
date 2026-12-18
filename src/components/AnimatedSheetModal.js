import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Easing,
  Modal,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';

/**
 * useModalTransition
 * Drives GPU-composited backdrop fade + spring sheet/dialog entrance animations
 * whenever `visible` becomes true. Keeps `visible` state synchronous so
 * closing never leaves ghost overlays or stalls tests.
 */
export function useModalTransition(visible, variant = 'sheet') {
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const contentProgress = useRef(new Animated.Value(0)).current;
  const activeAnimRef = useRef(null);

  useEffect(() => {
    activeAnimRef.current?.stop?.();
    if (!visible) {
      backdropOpacity.setValue(0);
      contentProgress.setValue(0);
      return undefined;
    }

    backdropOpacity.setValue(0);
    contentProgress.setValue(0);

    const anim = Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(contentProgress, {
        toValue: 1,
        tension: variant === 'dialog' ? 240 : 210,
        friction: variant === 'dialog' ? 20 : 23,
        useNativeDriver: true,
      }),
    ]);

    activeAnimRef.current = anim;
    anim.start();

    return () => {
      anim.stop();
      if (activeAnimRef.current === anim) {
        activeAnimRef.current = null;
      }
    };
  }, [visible, variant, backdropOpacity, contentProgress]);

  const contentAnimatedStyle = useMemo(() => {
    if (variant === 'dialog') {
      return {
        opacity: contentProgress.interpolate({
          inputRange: [0, 0.35, 1],
          outputRange: [0, 1, 1],
        }),
        transform: [
          {
            scale: contentProgress.interpolate({
              inputRange: [0, 1],
              outputRange: [0.92, 1],
            }),
          },
          {
            translateY: contentProgress.interpolate({
              inputRange: [0, 1],
              outputRange: [14, 0],
            }),
          },
        ],
      };
    }

    const startOffset = variant === 'fullscreen' ? 36 : 48;
    return {
      opacity: contentProgress.interpolate({
        inputRange: [0, 0.3, 1],
        outputRange: [0, 1, 1],
      }),
      transform: [
        {
          translateY: contentProgress.interpolate({
            inputRange: [0, 1],
            outputRange: [startOffset, 0],
          }),
        },
      ],
    };
  }, [variant, contentProgress]);

  return {
    backdropOpacity,
    contentProgress,
    contentAnimatedStyle,
  };
}

/**
 * AnimatedSheetModal
 * Drop-in replacement for React Native's `<Modal animationType="slide"|"fade">`
 * that fades the backdrop smoothly while springing the sheet/dialog into place.
 */
export default function AnimatedSheetModal({
  visible,
  onRequestClose,
  onBackdropPress,
  dismissDisabled = false,
  variant = 'sheet',
  backdropColor = 'rgba(0, 0, 0, 0.65)',
  overlayStyle,
  contentStyle,
  presentationStyle,
  statusBarTranslucent = true,
  backdropAccessibilityLabel = 'Dismiss modal',
  children,
}) {
  const { backdropOpacity, contentAnimatedStyle } = useModalTransition(Boolean(visible), variant);

  const handleClose = () => {
    if (dismissDisabled) return;
    if (onBackdropPress) {
      onBackdropPress();
    } else {
      onRequestClose?.();
    }
  };

  if (variant === 'fullscreen') {
    return (
      <Modal
        visible={Boolean(visible)}
        animationType="none"
        presentationStyle={presentationStyle || 'fullScreen'}
        onRequestClose={dismissDisabled ? undefined : onRequestClose}
      >
        <Animated.View style={[styles.fullscreenWrap, contentAnimatedStyle, contentStyle]}>
          {children}
        </Animated.View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={Boolean(visible)}
      transparent
      animationType="none"
      statusBarTranslucent={statusBarTranslucent}
      onRequestClose={dismissDisabled ? undefined : onRequestClose}
    >
      <View
        style={[
          styles.overlay,
          variant === 'dialog' ? styles.overlayDialog : styles.overlaySheet,
          overlayStyle,
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: backdropColor, opacity: backdropOpacity },
          ]}
        />
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={handleClose}
          accessibilityLabel={backdropAccessibilityLabel}
        />
        <Animated.View
          style={[
            variant === 'dialog' ? styles.dialogContentWrap : styles.sheetContentWrap,
            contentAnimatedStyle,
            contentStyle,
          ]}
        >
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fullscreenWrap: {
    flex: 1,
  },
  overlay: {
    flex: 1,
  },
  overlaySheet: {
    justifyContent: 'flex-end',
  },
  overlayDialog: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetContentWrap: {
    width: '100%',
    maxHeight: '92%',
    flexShrink: 1,
  },
  dialogContentWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
