import { TextInput, type TextInputProps } from "react-native";

import { useUnfinishedInput } from "#/lib/app-update.ts";
import { useColors } from "#/lib/theme.ts";

type TextFieldProps = Pick<
  TextInputProps,
  | "placeholder"
  | "value"
  | "onChangeText"
  | "editable"
  | "keyboardType"
  | "returnKeyType"
  | "onSubmitEditing"
  | "secureTextEntry"
> & { accessibilityLabel: string };

/** For an address, a link or a code, so iOS corrects and fills in nothing. */
export function TextField(props: TextFieldProps) {
  const colors = useColors();
  useUnfinishedInput(Boolean(props.value));
  return (
    <TextInput
      {...props}
      placeholderTextColor={colors.mutedText}
      autoCapitalize="none"
      autoCorrect={false}
      textContentType="none"
      style={{
        minHeight: 50,
        paddingHorizontal: 16,
        fontSize: 17,
        borderRadius: 14,
        borderCurve: "continuous",
        backgroundColor: colors.card,
        color: props.editable === false ? colors.mutedText : colors.text,
      }}
    />
  );
}
