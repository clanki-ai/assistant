import { Button, Host, Image as SwiftImage, Menu, ProgressView } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  contentShape,
  disabled,
  frame,
  shapes,
} from "@expo/ui/swift-ui/modifiers";
import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactNode, useState } from "react";
import { Image, Pressable, ScrollView, TextInput, View } from "react-native";

import type { PickedImage } from "#/lib/pick-images.ts";
import { useColors } from "#/lib/theme.ts";
import { MAX_CHAT_IMAGES_PER_MESSAGE } from "@clanki/contracts/chats/images";

/** Between the height of one line and of two, with the padding. */
const TWO_LINES = 50;
const ROW_HEIGHT = 52;
const BUTTON_SIZE = 44;
const ROW_PADDING = 4;

type ComposerProps = {
  isRunning: boolean;
  isSending: boolean;
  isStopping: boolean;
  isAttaching: boolean;
  text: string;
  images: readonly PickedImage[];
  renderModelPicker: (isCompact: boolean) => ReactNode;
  onChangeText: (text: string) => void;
  onTakePhoto: () => void;
  onChoosePhotos: () => void;
  onRemoveImage: (image: PickedImage) => void;
  onSend: () => void;
  onStop: () => void;
};

export function Composer({
  isRunning,
  isSending,
  isStopping,
  isAttaching,
  text,
  images,
  renderModelPicker,
  onChangeText,
  onTakePhoto,
  onChoosePhotos,
  onRemoveImage,
  onSend,
  onStop,
}: ComposerProps) {
  const colors = useColors();
  // Before iOS 26 there is no glass.
  const hasGlass = isGlassEffectAPIAvailable();
  const Surface = hasGlass ? GlassView : View;
  const [hasMoreLines, setHasMoreLines] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const isEmpty = text.trim() === "" && images.length === 0;
  // One line until the user writes, so that the chat gets the room.
  const isOpen = isFocused || text !== "" || images.length > 0;
  const buttonsAfterText = isRunning ? 2 : 1;
  return (
    <Surface
      {...(hasGlass ? { isInteractive: true } : {})}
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
      <TextInput
        placeholder="Message Clanki…"
        placeholderTextColor={colors.mutedText}
        multiline
        value={text}
        onChangeText={onChangeText}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        onContentSizeChange={({ nativeEvent }) =>
          setHasMoreLines(nativeEvent.contentSize.height > TWO_LINES)
        }
        style={[
          { paddingTop: 16, fontSize: 17, color: colors.text },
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
                marginRight: ROW_PADDING + buttonsAfterText * BUTTON_SIZE,
              },
        ]}
      />
      <View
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
        <View
          pointerEvents={isOpen ? "auto" : "none"}
          accessibilityElementsHidden={!isOpen}
          style={{
            flex: 1,
            flexDirection: "row",
            justifyContent: "flex-end",
            opacity: isOpen ? 1 : 0,
          }}
        >
          {renderModelPicker(!hasMoreLines)}
        </View>
        {isRunning ? (
          <RowButton label="Stop" symbol="stop.fill" isDisabled={isStopping} onPress={onStop} />
        ) : null}
        <RowButton
          label="Send message"
          symbol="arrow.up"
          isFilled
          isDisabled={isSending || isAttaching || isEmpty}
          onPress={onSend}
        />
      </View>
    </Surface>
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

type RowButtonProps = {
  label: string;
  symbol: SymbolViewProps["name"];
  isFilled?: boolean;
  isDisabled: boolean;
  onPress: () => void;
};

function RowButton({ label, symbol, isFilled = false, isDisabled, onPress }: RowButtonProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: BUTTON_SIZE,
        height: BUTTON_SIZE,
        alignItems: "center",
        justifyContent: "center",
        opacity: isDisabled ? 0.4 : pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          width: 34,
          height: 34,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 17,
          backgroundColor: isFilled ? colors.primary : undefined,
        }}
      >
        <SymbolView
          name={symbol}
          size={isFilled ? 16 : 19}
          weight={isFilled ? "semibold" : "medium"}
          tintColor={isFilled ? colors.primaryText : colors.text}
        />
      </View>
    </Pressable>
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
