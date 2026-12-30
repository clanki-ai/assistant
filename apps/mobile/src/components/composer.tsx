import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import { SymbolView } from "expo-symbols";
import { type ReactNode, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
  type ViewProps,
} from "react-native";
import Animated, { createAnimatedComponent, LinearTransition } from "react-native-reanimated";

import { AttachMenu } from "#/components/attach-menu.tsx";
import { FileChip } from "#/components/file-chip.tsx";
import type { PickedFile } from "#/lib/pick-files.ts";
import type { PickedImage } from "#/lib/pick-images.ts";
import { useColors } from "#/lib/theme.ts";

const ROW_HEIGHT = 52;
const LINE_HEIGHT = 20;
/** Larger text does not fit next to the buttons. */
const MAX_FONT_SCALE = 1.5;
const BUTTON_SIZE = 44;
const ROW_PADDING = 4;
/** All parts move together, or the buttons would leave the field while it grows. */
const RESIZE_MS = 200;
const RESIZE = LinearTransition.duration(RESIZE_MS);

// Before iOS 26 there is no glass.
const hasGlass = isGlassEffectAPIAvailable();

function Surface(props: ViewProps) {
  return hasGlass ? <GlassView isInteractive {...props} /> : <View {...props} />;
}

const AnimatedSurface = createAnimatedComponent(Surface);
const AnimatedTextInput = createAnimatedComponent(TextInput);

type ComposerProps = {
  isSending: boolean;
  isAttaching: boolean;
  text: string;
  images: readonly PickedImage[];
  files: readonly PickedFile[];
  /** For another photo or file. */
  hasRoom: boolean;
  modelPicker: ReactNode;
  onChangeText: (text: string) => void;
  onTakePhoto: () => void;
  onChoosePhotos: () => void;
  onChooseFiles: () => void;
  onRemoveImage: (image: PickedImage) => void;
  onRemoveFile: (file: PickedFile) => void;
  onSend: () => void;
};

export function Composer({
  isSending,
  isAttaching,
  text,
  images,
  files,
  hasRoom,
  modelPicker,
  onChangeText,
  onTakePhoto,
  onChoosePhotos,
  onChooseFiles,
  onRemoveImage,
  onRemoveFile,
  onSend,
}: ComposerProps) {
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  const lineHeight = LINE_HEIGHT * Math.min(fontScale, MAX_FONT_SCALE);
  const [isFocused, setIsFocused] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const hasAttachments = images.length + files.length > 0;
  const isEmpty = text.trim() === "" && !hasAttachments;
  // One line until the user writes, so that the chat gets the room.
  const isOpen = isFocused || text !== "" || hasAttachments || fontScale > MAX_FONT_SCALE;
  return (
    <View>
      <AnimatedSurface
        layout={RESIZE}
        style={{
          borderRadius: 26,
          borderCurve: "continuous",
          backgroundColor: hasGlass ? undefined : colors.card,
        }}
      >
        {hasAttachments ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 8, paddingHorizontal: 14, paddingTop: 14 }}
          >
            {images.map((image) => (
              <Thumbnail
                key={image.id}
                uri={image.uri}
                isDisabled={isSending}
                onRemove={() => onRemoveImage(image)}
              />
            ))}
            {files.map((picked) => (
              <View key={picked.id} style={{ justifyContent: "center" }}>
                <FileChip name={picked.file.name} isPending />
                <RemoveBadge
                  label={`Remove ${picked.file.name}`}
                  isDisabled={isSending}
                  onPress={() => onRemoveFile(picked)}
                />
              </View>
            ))}
          </ScrollView>
        ) : null}
        <AnimatedTextInput
          layout={RESIZE}
          placeholder="Message Clanki…"
          placeholderTextColor={colors.mutedText}
          selectionColor={colors.link}
          multiline
          value={text}
          onChangeText={onChangeText}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          style={[
            { paddingTop: (ROW_HEIGHT - lineHeight) / 2, fontSize: 17, color: colors.text },
            isOpen
              ? {
                  minHeight: 40,
                  maxHeight: 160,
                  marginBottom: ROW_HEIGHT,
                  paddingBottom: 4,
                  paddingHorizontal: 18,
                }
              : {
                  height: ROW_HEIGHT,
                  marginLeft: ROW_PADDING + BUTTON_SIZE,
                  marginRight: ROW_PADDING + BUTTON_SIZE,
                },
          ]}
        />
        <Animated.View
          layout={RESIZE}
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            flexDirection: "row",
            alignItems: "center",
            padding: ROW_PADDING,
          }}
        >
          <AttachButton
            isBusy={isAttaching}
            isDisabled={isSending || isAttaching || !hasRoom}
            isOpen={isMenuOpen}
            onPress={() => setIsMenuOpen(true)}
          />
          {/* Hidden and not left out, because its sheet closes the keyboard and must stay. */}
          <Animated.View
            pointerEvents={isOpen ? "auto" : "none"}
            accessibilityElementsHidden={!isOpen}
            style={{
              flex: 1,
              flexDirection: "row",
              justifyContent: "flex-end",
              opacity: isOpen ? 1 : 0,
              transitionProperty: "opacity",
              transitionDuration: RESIZE_MS,
              transitionTimingFunction: "ease-in-out",
            }}
          >
            {modelPicker}
          </Animated.View>
          <SendButton isDisabled={isSending || isAttaching || isEmpty} onPress={onSend} />
        </Animated.View>
      </AnimatedSurface>
      <AttachMenu
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        onTakePhoto={onTakePhoto}
        onChoosePhotos={onChoosePhotos}
        onChooseFiles={onChooseFiles}
      />
    </View>
  );
}

type AttachButtonProps = {
  isBusy: boolean;
  isDisabled: boolean;
  isOpen: boolean;
  onPress: () => void;
};

function AttachButton({ isBusy, isDisabled, isOpen, onPress }: AttachButtonProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Add photos or files"
      accessibilityState={{ expanded: isOpen }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: BUTTON_SIZE,
        height: BUTTON_SIZE,
        alignItems: "center",
        justifyContent: "center",
        opacity: isDisabled ? 0.4 : pressed ? 0.5 : 1,
      })}
    >
      {isBusy ? (
        <ActivityIndicator />
      ) : (
        <SymbolView name="plus" size={19} tintColor={colors.text} />
      )}
    </Pressable>
  );
}

const SEND_CHANGE = { transitionDuration: 150, transitionTimingFunction: "ease" } as const;

type SendButtonProps = { isDisabled: boolean; onPress: () => void };

function SendButton({ isDisabled, onPress }: SendButtonProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Send message"
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: BUTTON_SIZE,
        height: BUTTON_SIZE,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Animated.View
        style={{
          width: 34,
          height: 34,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 17,
          backgroundColor: isDisabled ? colors.control : colors.primary,
          transitionProperty: "backgroundColor",
          ...SEND_CHANGE,
        }}
      >
        <SendArrow color={colors.mutedText} isShown={isDisabled} />
        <SendArrow color={colors.primaryText} isShown={!isDisabled} />
      </Animated.View>
    </Pressable>
  );
}

/** One for each color, because the color of a symbol cannot change slowly. */
function SendArrow({ color, isShown }: { color: string; isShown: boolean }) {
  return (
    <Animated.View
      style={{
        position: "absolute",
        opacity: isShown ? 1 : 0,
        transitionProperty: "opacity",
        ...SEND_CHANGE,
      }}
    >
      <SymbolView name="arrow.up" size={16} weight="semibold" tintColor={color} />
    </Animated.View>
  );
}

type ThumbnailProps = { uri: string; isDisabled: boolean; onRemove: () => void };

function Thumbnail({ uri, isDisabled, onRemove }: ThumbnailProps) {
  const colors = useColors();
  return (
    <View>
      <Image
        accessibilityLabel="Photo to send"
        source={{ uri }}
        style={{ width: 72, height: 72, borderRadius: 14, backgroundColor: colors.card }}
      />
      <RemoveBadge label="Remove photo" isDisabled={isDisabled} onPress={onRemove} />
    </View>
  );
}

type RemoveBadgeProps = { label: string; isDisabled: boolean; onPress: () => void };

function RemoveBadge({ label, isDisabled, onPress }: RemoveBadgeProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={isDisabled}
      hitSlop={10}
      onPress={onPress}
      style={{
        position: "absolute",
        top: 4,
        right: 4,
        width: 22,
        height: 22,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 11,
        backgroundColor: colors.background,
      }}
    >
      <SymbolView name="xmark" size={10} weight="bold" tintColor={colors.text} />
    </Pressable>
  );
}
