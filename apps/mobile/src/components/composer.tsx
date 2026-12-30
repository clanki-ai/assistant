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
import { Image, Pressable, ScrollView, TextInput, useWindowDimensions, View } from "react-native";

import type { PickedImage } from "#/lib/pick-images.ts";
import { useColors } from "#/lib/theme.ts";
import { MAX_CHAT_IMAGES_PER_MESSAGE } from "@clanki/contracts/chats/images";

const ROW_HEIGHT = 52;
const LINE_HEIGHT = 20;
/** Larger text does not fit next to the buttons. */
const MAX_FONT_SCALE = 1.5;
const BUTTON_SIZE = 44;
const ROW_PADDING = 4;

type ComposerProps = {
  canStop: boolean;
  isSending: boolean;
  isStopping: boolean;
  isAttaching: boolean;
  text: string;
  images: readonly PickedImage[];
  modelPicker: ReactNode;
  onChangeText: (text: string) => void;
  onTakePhoto: () => void;
  onChoosePhotos: () => void;
  onRemoveImage: (image: PickedImage) => void;
  onSend: () => void;
  onStop: () => void;
};

export function Composer({
  canStop,
  isSending,
  isStopping,
  isAttaching,
  text,
  images,
  modelPicker,
  onChangeText,
  onTakePhoto,
  onChoosePhotos,
  onRemoveImage,
  onSend,
  onStop,
}: ComposerProps) {
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  const lineHeight = LINE_HEIGHT * Math.min(fontScale, MAX_FONT_SCALE);
  // Before iOS 26 there is no glass.
  const hasGlass = isGlassEffectAPIAvailable();
  const Surface = hasGlass ? GlassView : View;
  const [isFocused, setIsFocused] = useState(false);
  const isEmpty = text.trim() === "" && images.length === 0;
  // One line until the user writes, so that the chat gets the room.
  const isOpen = isFocused || text !== "" || images.length > 0 || fontScale > MAX_FONT_SCALE;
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
          {modelPicker}
        </View>
        {canStop ? (
          <RowButton label="Stop" symbol="stop.fill" isDisabled={isStopping} onPress={onStop} />
        ) : null}
        {canStop && isEmpty ? null : (
          <RowButton
            label="Send message"
            symbol="arrow.up"
            isPrimary
            isDisabled={isSending || isAttaching || isEmpty}
            onPress={onSend}
          />
        )}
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
  isPrimary?: boolean;
  isDisabled: boolean;
  onPress: () => void;
};

function RowButton({ label, symbol, isPrimary = false, isDisabled, onPress }: RowButtonProps) {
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
        opacity: isDisabled && !isPrimary ? 0.4 : pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          width: 34,
          height: 34,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 17,
          backgroundColor: isPrimary && !isDisabled ? colors.primary : colors.control,
        }}
      >
        <SymbolView
          name={symbol}
          size={isPrimary ? 16 : 13}
          weight="semibold"
          tintColor={isPrimary ? (isDisabled ? colors.mutedText : colors.primaryText) : colors.text}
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
