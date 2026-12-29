import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { Keyboard, Pressable, Text, TextInput, View } from "react-native";

import { describeAnswers, useQuestionForm } from "@clanki/client/questions";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { useUnfinishedInput } from "#/lib/app-update.ts";
import { useColors } from "#/lib/theme.ts";
import {
  canAnswer,
  type Question,
  type QuestionAnswer,
  type QuestionPart,
} from "@clanki/contracts/chats/questions";

type QuestionCardProps = {
  chatId: string;
  part: QuestionPart;
  /** Not for a background task, which can ask while the user writes. */
  hidesKeyboard?: boolean;
};

export function QuestionCard({ chatId, part, hidesKeyboard = true }: QuestionCardProps) {
  return canAnswer(part) ? (
    <OpenQuestion chatId={chatId} part={part} hidesKeyboard={hidesKeyboard} />
  ) : (
    <ClosedQuestion part={part} />
  );
}

function OpenQuestion({ chatId, part, hidesKeyboard }: Required<QuestionCardProps>) {
  const colors = useColors();
  const form = useQuestionForm(chatId, part);
  useUnfinishedInput(
    form.answers.some((answer) => answer.choices.length > 0 || answer.text !== ""),
  );
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the keyboard would push the question off the screen
  useEffect(() => {
    if (hidesKeyboard) {
      Keyboard.dismiss();
    }
  }, [hidesKeyboard]);

  return (
    <View
      style={{
        gap: 16,
        padding: 14,
        borderRadius: 14,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      {part.questions.map((question, index) => (
        <QuestionField
          key={question.question}
          question={question}
          answer={form.answers[index]}
          isDisabled={form.isSending}
          onToggle={(label) => form.toggle(index, label)}
          onWrite={(text) => form.write(index, text)}
        />
      ))}
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Button label="Skip" isSmall isDisabled={form.isSending} onPress={form.skip} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label="Answer" isPrimary isSmall isDisabled={!form.canSend} onPress={form.send} />
        </View>
      </View>
      <ErrorAlert title="Could not send your answer" error={form.error} />
    </View>
  );
}

type QuestionFieldProps = {
  question: Question;
  answer: QuestionAnswer | undefined;
  isDisabled: boolean;
  onToggle: (label: string) => void;
  onWrite: (text: string) => void;
};

function QuestionField({ question, answer, isDisabled, onToggle, onWrite }: QuestionFieldProps) {
  const colors = useColors();
  return (
    <View style={{ gap: 8 }}>
      <Text
        accessibilityRole="header"
        style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "600" }}
      >
        {question.question}
      </Text>
      {question.options.map(({ label, description, isRecommended = false }) => (
        <Choice
          key={label}
          label={label}
          description={description}
          isRecommended={isRecommended}
          isMultiple={question.multiSelect}
          isChosen={answer?.choices.includes(label) ?? false}
          isDisabled={isDisabled}
          onPress={() => onToggle(label)}
        />
      ))}
      <TextInput
        accessibilityLabel={`Your own answer to: ${question.question}`}
        placeholder="Something else…"
        placeholderTextColor={colors.mutedText}
        editable={!isDisabled}
        value={answer?.text ?? ""}
        onChangeText={onWrite}
        style={{
          minHeight: 44,
          paddingHorizontal: 12,
          borderRadius: 12,
          borderCurve: "continuous",
          backgroundColor: colors.card,
          color: colors.text,
          fontSize: 16,
        }}
      />
    </View>
  );
}

type ChoiceProps = {
  label: string;
  description: string;
  isRecommended: boolean;
  isMultiple: boolean;
  isChosen: boolean;
  isDisabled: boolean;
  onPress: () => void;
};

function Choice({
  label,
  description,
  isRecommended,
  isMultiple,
  isChosen,
  isDisabled,
  onPress,
}: ChoiceProps) {
  const colors = useColors();
  const shape = isMultiple ? "square" : "circle";
  const chosenSymbol = isMultiple ? "checkmark.square.fill" : "checkmark.circle.fill";
  return (
    <Pressable
      accessibilityRole={isMultiple ? "checkbox" : "radio"}
      accessibilityLabel={isRecommended ? `${label}, recommended` : label}
      accessibilityHint={description}
      accessibilityState={{ checked: isChosen, disabled: isDisabled }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: isChosen ? colors.primary : colors.border,
        opacity: isDisabled ? 0.5 : pressed ? 0.7 : 1,
      })}
    >
      <SymbolView
        name={isChosen ? chosenSymbol : shape}
        size={20}
        tintColor={isChosen ? colors.primary : colors.mutedText}
      />
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22 }}>{label}</Text>
        {isRecommended ? (
          <Text style={{ color: colors.primary, fontSize: 14, lineHeight: 19 }}>Recommended</Text>
        ) : null}
        {description ? (
          <Text style={{ color: colors.mutedText, fontSize: 14, lineHeight: 19 }}>
            {description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function ClosedQuestion({ part }: { part: QuestionPart }) {
  const { answers, message } = describeAnswers(part);
  return (
    <View style={{ gap: 8 }}>
      {answers.map(({ question, answer }) => (
        <View key={question}>
          <BodyText isMuted>{question}</BodyText>
          {message === null ? (
            <BodyText isMuted={answer === null}>
              {answer ?? (part.state === "answered" ? "Skipped" : "Not answered")}
            </BodyText>
          ) : null}
        </View>
      ))}
      {message === null ? null : <BodyText>{message}</BodyText>}
    </View>
  );
}
