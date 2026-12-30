import { useId } from "react";

import { describeAnswers, useQuestionForm } from "@clanki/client/questions";
import {
  canAnswer,
  type Question,
  type QuestionAnswer,
  type QuestionPart,
} from "@clanki/contracts/chats/questions";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type QuestionCardProps = { chatId: string; part: QuestionPart };

export function QuestionCard({ chatId, part }: QuestionCardProps) {
  return canAnswer(part) ? (
    <OpenQuestion chatId={chatId} part={part} />
  ) : (
    <ClosedQuestion part={part} />
  );
}

function OpenQuestion({ chatId, part }: QuestionCardProps) {
  const form = useQuestionForm(chatId, part);

  return (
    <Card className="my-0.75 w-full gap-3 rounded-2xl [--card-spacing:--spacing(4)]">
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault();
          if (form.canSend) {
            form.send();
          }
        }}
      >
        <CardContent className="flex flex-col gap-5">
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
          <ErrorAlert title="Could not send your answer" error={form.error} />
        </CardContent>
        <CardFooter className="gap-2">
          <Button type="submit" size="sm" disabled={!form.canSend}>
            Answer
          </Button>
          <Button size="sm" variant="outline" disabled={form.isSending} onClick={form.skip}>
            Skip
          </Button>
        </CardFooter>
      </form>
    </Card>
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
  const name = useId();

  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0" disabled={isDisabled}>
      <legend className="mb-2 p-0 text-sm font-medium wrap-anywhere">{question.question}</legend>
      {question.options.map(({ label, description, isRecommended }) => (
        <label
          key={label}
          className="flex cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 text-sm transition-colors hover:bg-muted has-checked:bg-secondary pointer-coarse:py-3"
        >
          <input
            type={question.multiSelect ? "checkbox" : "radio"}
            name={name}
            className="mt-0.5 size-4 shrink-0 accent-primary dark:accent-link"
            checked={answer?.choices.includes(label) ?? false}
            onChange={() => onToggle(label)}
          />
          <span className="min-w-0 wrap-anywhere">
            {label}
            {isRecommended ? (
              <Badge variant="outline" className="ml-2">
                Recommended
              </Badge>
            ) : null}
            {description ? (
              <span className="block text-muted-foreground">{description}</span>
            ) : null}
          </span>
        </label>
      ))}
      <Input
        className="mt-1"
        aria-label={`Your own answer to: ${question.question}`}
        placeholder="Something else…"
        value={answer?.text ?? ""}
        onChange={(event) => onWrite(event.target.value)}
      />
    </fieldset>
  );
}

function ClosedQuestion({ part }: { part: QuestionPart }) {
  const { answers, message } = describeAnswers(part);

  return (
    <dl className="m-0 flex w-full flex-col gap-2 px-1 text-sm md:max-w-[90%] md:px-4">
      {answers.map(({ question, answer }) => (
        <div key={question} className="wrap-anywhere">
          <dt className="text-muted-foreground">{question}</dt>
          {message === null ? (
            <dd className="m-0">
              {answer ?? (
                <span className="text-muted-foreground italic">
                  {part.state === "answered" ? "Skipped" : "Not answered"}
                </span>
              )}
            </dd>
          ) : null}
        </div>
      ))}
      {message === null ? null : (
        <dd className="m-0 whitespace-pre-wrap wrap-anywhere">{message}</dd>
      )}
    </dl>
  );
}
