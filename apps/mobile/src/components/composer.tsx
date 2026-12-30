import { Button, Host, Image as SwiftImage, Menu, ProgressView } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  contentShape,
  disabled,
  frame,
  shapes,
} from "@expo/ui/swift-ui/modifiers";
import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import { SymbolView } from "expo-symbols";
import { type ReactNode, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
  type ViewProps,
} from "react-native";
import Animated, { createAnimatedComponent, LinearTransition } from "react-native-reanimated";

import type { PickedImage } from "#/lib/pick-images.ts";
import { useColors } from "#/lib/theme.ts";
import { MAX_CHAT_IMAGES_PER_MESSAGE } from "@clanki/contracts/chats/images";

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
  modelPicker: ReactNode;
  onChangeText: (text: string) => void;
  onTakePhoto: () => void;
  onChoosePhotos: () => void;
  onRemoveImage: (image: PickedImage) => void;
  onSend: () => void;
};

export function Composer({
  isSending,
  isAttaching,
  text,
  images,
  modelPicker,
  onChangeText,
  onTakePhoto,
  onChoosePhotos,
  onRemoveImage,
  onSend,
}: ComposerProps) {
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  const lineHeight = LINE_HEIGHT * Math.min(fontScale, MAX_FONT_SCALE);
  const [isFocused, setIsFocused] = useState(false);
  const isEmpty = text.trim() === "" && images.length === 0;
  // One line until the user writes, so that the chat gets the room.
  const isOpen = isFocused || text !== "" || images.length > 0 || fontScale > MAX_FONT_SCALE;
  return (
    <AnimatedSurface
      layout={RESIZE}
      style={{
        borderRadius: 26,
        borderCurve: "continuous",
        backgroundColor: hasGlass ? undefined : colors.card,
      }}
    >
      {images.length > 0 ? (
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
        <PhotoMenu
          isBusy={isAttaching}
          isDisabled={isSending || isAttaching || images.length >= MAX_CHAT_IMAGES_PER_MESSAGE}
          onTakePhoto={onTakePhoto}
          onChoosePhotos={onChoosePhotos}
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
  );
}

type PhotoMenuProps = {
  isBusy: boolean;
  isDisabled: boolean;
  onTakePhoto: () => void;
  onChoosePhotos: () => void;
};

function PhotoMenu({ isBusy, isDisabled, onTakePhoto, onChoosePhotos }: PhotoMenuProps) {
  const colors = useColors();
  return (
    <Host style={{ width: BUTTON_SIZE, height: BUTTON_SIZE, opacity: isDisabled ? 0.4 : 1 }}>
      <Menu
        label={
          isBusy ? (
            <ProgressView modifiers={[frame({ width: BUTTON_SIZE, height: BUTTON_SIZE })]} />
          ) : (
            <SwiftImage
              systemName="plus"
              size={19}
              color={colors.text}
              modifiers={[
                frame({ width: BUTTON_SIZE, height: BUTTON_SIZE }),
                contentShape(shapes.rectangle()),
              ]}
            />
          )
        }
        modifiers={[accessibilityLabel("Add photos"), disabled(isDisabled)]}
      >
        <Button label="Take photo" systemImage="camera" onPress={onTakePhoto} />
        <Button label="Choose photos" systemImage="photo" onPress={onChoosePhotos} />
      </Menu>
    </Host>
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Remove photo"
        disabled={isDisabled}
        hitSlop={10}
        onPress={onRemove}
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
    </View>
  );
}
