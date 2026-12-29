import { ActionSheetIOS, Alert } from "react-native";

type Confirmation = { title: string; message: string; action: string; onConfirm: () => void };

/** Before something that cannot be undone. */
export const confirm = ({ title, message, action, onConfirm }: Confirmation) =>
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: action, style: "destructive", onPress: onConfirm },
  ]);

type NameQuestion = {
  title: string;
  message?: string;
  action: string;
  current?: string;
  onName: (name: string) => void;
};

export const askName = ({ title, message, action, current, onName }: NameQuestion) =>
  Alert.prompt(
    title,
    message,
    [
      { text: "Cancel", style: "cancel" },
      {
        text: action,
        onPress: (name?: string) => {
          if (name?.trim()) {
            onName(name);
          }
        },
      },
    ],
    "plain-text",
    current,
  );

type Choice<Value> = { value: Value; label: string };

export const choose = <Value>(
  title: string,
  choices: ReadonlyArray<Choice<Value>>,
  onChoose: (value: Value) => void,
) =>
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title,
      options: [...choices.map(({ label }) => label), "Cancel"],
      cancelButtonIndex: choices.length,
    },
    (index) => {
      const choice = choices[index];
      if (choice) {
        onChoose(choice.value);
      }
    },
  );
