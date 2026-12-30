import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { Keyboard, Pressable, Text, TextInput, useWindowDimensions, View } from "react-native";

import { describeAnswers, useQuestionForm } from "@clanki/client/questions";
import { BodyText } from "#/components/body-text.tsx";
import { ButtonPair } from "#/components/button-pair.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { RowGroup } from "#/components/section.tsx";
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
        padding: 16,
        borderRadius: 26,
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
      <ButtonPair
        main={
          <Button label="Answer" isPrimary isSmall isDisabled={!form.canSend} onPress={form.send} />
        }
        other={
          <Button label="Skip" isPlain isSmall isDisabled={form.isSending} onPress={form.skip} />
        }
      />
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
    <View style={{ gap: 12 }}>
      <Text
        accessibilityRole="header"
        style={{ color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: "600" }}
      >
        {question.question}
      </Text>
      <RowGroup>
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
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingHorizontal: 16,
            backgroundColor: colors.card,
          }}
        >
          <SymbolView name="pencil" size={22} tintColor={colors.mutedText} />
          <TextInput
            accessibilityLabel={`Your own answer to: ${question.question}`}
            placeholder="Your own answer…"
            placeholderTextColor={colors.mutedText}
            selectionColor={colors.link}
            editable={!isDisabled}
            value={answer?.text ?? ""}
            onChangeText={onWrite}
            style={{ flex: 1, minHeight: 52, color: colors.text, fontSize: 17 }}
          />
        </View>
      </RowGroup>
    </View>
  );
}

const LINE_HEIGHT = 22;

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
  const { fontScale } = useWindowDimensions();
  const shape = isMultiple ? "square" : "circle";
  const chosenSymbol = isMultiple ? "checkmark.square.fill" : "checkmark.circle.fill";
  return (
    <Pressable
      accessibilityRole={isMultiple ? "checkbox" : "radio"}
      accessibilityLabel={[label, isRecommended && "recommended", description]
        .filter(Boolean)
        .join(", ")}
      accessibilityState={{ checked: isChosen, disabled: isDisabled }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        flexDirection: "row",
        // Next to the label, also when the text below it takes many lines.
        alignItems: "flex-start",
        gap: 12,
        paddingVertical: 12,
        paddingHorizontal: 16,
        backgroundColor: pressed ? colors.border : colors.card,
      })}
    >
      <View style={{ height: LINE_HEIGHT * fontScale, justifyContent: "center" }}>
        <SymbolView
          name={isChosen ? chosenSymbol : shape}
          size={22 * Math.min(fontScale, 1.5)}
          tintColor={isChosen ? colors.link : colors.mutedText}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: 17, lineHeight: LINE_HEIGHT }}>{label}</Text>
        {isRecommended || description ? (
          <Text style={{ color: colors.mutedText, fontSize: 15, lineHeight: 20 }}>
            {isRecommended ? (
              <Text style={{ color: colors.link, fontWeight: "600" }}>Recommended</Text>
            ) : null}
            {isRecommended && description ? (fontScale > 1.3 ? "\n" : " · ") : null}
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
